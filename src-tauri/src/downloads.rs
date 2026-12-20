use crate::{
    error::{AppError, Result},
    http_client::HttpClient,
    models::*,
    storage::{atomic_json, Storage},
};
use std::{collections::BTreeMap, sync::Arc, time::Duration};
use tokio::{
    fs,
    io::AsyncWriteExt,
    sync::{Mutex, Semaphore},
};
use tokio_util::sync::CancellationToken;

pub struct DownloadManager {
    http: Arc<HttpClient>,
    storage: Arc<Storage>,
    pub jobs: Mutex<BTreeMap<String, Download>>,
    tokens: Mutex<BTreeMap<String, CancellationToken>>,
    slots: Semaphore,
    pub operations: Mutex<()>,
}
impl DownloadManager {
    pub async fn new(http: Arc<HttpClient>, storage: Arc<Storage>) -> Result<Self> {
        let index = storage.root.join("downloads.json");
        let mut jobs: BTreeMap<String, Download> = match fs::read(index).await {
            Ok(data) => crate::storage::background(move || {
                serde_json::from_slice(&data).map_err(|_| AppError::new(
                    "storage",
                    "The download index could not be read. Your recordings and index have been preserved."
                ))
            }).await?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => BTreeMap::new(),
            Err(e) => return Err(e.into()),
        };
        for job in jobs.values_mut() {
            if job.status == "queued" || job.status == "downloading" {
                job.status = "paused".into();
            }
            if let Ok(book) = storage.book(&job.book_id).await {
                if job.selected.is_empty() {
                    job.selected = (0..book.tracks.len()).collect();
                }
                job.selected.retain(|i| *i < book.tracks.len());
                Self::scan(&storage, &book, job).await;
                if job.finished_tracks == job.total_tracks && job.total_tracks > 0 {
                    job.status = "complete".into();
                } else if job.status == "complete" {
                    job.status = "paused".into();
                }
            } else {
                job.status = "paused".into();
            }
        }
        Ok(Self {
            http,
            storage,
            jobs: Mutex::new(jobs),
            tokens: Mutex::new(BTreeMap::new()),
            slots: Semaphore::new(2),
            operations: Mutex::new(()),
        })
    }
    async fn scan(storage: &Storage, book: &Book, job: &mut Download) {
        job.chapters.clear();
        job.total_tracks = book.tracks.len();
        job.total = 0;
        job.received = 0;
        job.finished_tracks = 0;
        for (index, track) in book.tracks.iter().enumerate() {
            let path = storage.local_track(&book.id, track).await;
            let complete = path.is_some();
            let file = match path {
                Some(p) => p,
                None => storage
                    .audio_path(&book.id, &track.id)
                    .await
                    .with_extension("part"),
            };
            let received = fs::symlink_metadata(file)
                .await
                .ok()
                .filter(|m| m.is_file())
                .map_or(0, |m| m.len());
            if complete {
                job.finished_tracks += 1;
            }
            if job.selected.contains(&index) || complete || received > 0 {
                let total = if complete { received } else { track.size };
                job.chapters.insert(
                    index,
                    ChapterDownload {
                        received,
                        total,
                        complete,
                    },
                );
                job.received = job.received.saturating_add(received);
                job.total = job.total.saturating_add(total);
            }
        }
    }
    pub async fn busy(&self) -> bool {
        !self.tokens.lock().await.is_empty()
    }
    async fn persist(&self) -> Result<()> {
        let jobs = self.jobs.lock().await;
        atomic_json(&self.storage.root.join("downloads.json"), &*jobs).await
    }
    pub async fn list(&self) -> Vec<Download> {
        self.jobs.lock().await.values().cloned().collect()
    }
    pub async fn start(
        self: &Arc<Self>,
        book: Book,
        selection: Option<Vec<usize>>,
        app: Option<tauri::AppHandle>,
    ) -> Result<()> {
        let _operation = self.operations.lock().await;
        let mut selected = selection.unwrap_or_else(|| (0..book.tracks.len()).collect());
        selected.sort_unstable();
        selected.dedup();
        if selected.is_empty() || selected.iter().any(|i| *i >= book.tracks.len()) {
            return Err(AppError::invalid("Choose chapters from this book."));
        }
        if self.tokens.lock().await.contains_key(&book.id) {
            return Err(AppError::new(
                "download",
                "Pause the active job before changing its chapters.",
            ));
        }
        let existing = self.jobs.lock().await.contains_key(&book.id);
        self.storage
            .transaction(|l| {
                if l.preferences.offline {
                    return Err(AppError::new(
                        "offline",
                        "Downloads are paused in offline mode.",
                    ));
                }
                if !l.saved.contains(&book.id) {
                    l.saved.push(book.id.clone());
                    l.added_at.insert(book.id.clone(), timestamp());
                }
                if !existing {
                    if let Some(dir) = &l.download_directory {
                        l.book_directories.insert(book.id.clone(), dir.clone());
                    }
                }
                Ok(())
            })
            .await?;
        let mut job = Download {
            book_id: book.id.clone(),
            title: book.title.clone(),
            status: "queued".into(),
            selected: selected.clone(),
            ..Download::default()
        };
        Self::scan(&self.storage, &book, &mut job).await;
        let previous = self.jobs.lock().await.insert(book.id.clone(), job);
        if let Err(error) = self.persist().await {
            let mut jobs = self.jobs.lock().await;
            jobs.remove(&book.id);
            if let Some(old) = previous {
                jobs.insert(book.id.clone(), old);
            }
            return Err(error);
        }
        let token = CancellationToken::new();
        self.tokens
            .lock()
            .await
            .insert(book.id.clone(), token.clone());
        let manager = self.clone();
        tauri::async_runtime::spawn(async move {
            let result = tokio::select! {
                biased;
                _ = token.cancelled() => Err(AppError::cancelled()),
                result = manager.run(&book, &selected, &token) => result,
            };
            let mut job = manager.jobs.lock().await[&book.id].clone();
            Self::scan(&manager.storage, &book, &mut job).await;
            job.error = None;
            job.status = match result {
                Ok(()) if job.finished_tracks == job.total_tracks => "complete",
                Ok(()) => "partial",
                Err(e) if e.code == "cancelled" => "paused",
                Err(e) => {
                    job.error = Some(e.message);
                    "error"
                }
            }
            .into();
            let done = matches!(job.status.as_str(), "partial" | "complete");
            manager.jobs.lock().await.insert(book.id.clone(), job);
            if let Err(e) = manager.persist().await {
                if let Some(job) = manager.jobs.lock().await.get_mut(&book.id) {
                    job.status = "error".into();
                    job.error = Some(e.message);
                }
            }
            manager.tokens.lock().await.remove(&book.id);
            if done
                && manager
                    .storage
                    .library
                    .lock()
                    .await
                    .preferences
                    .notifications
            {
                if let Some(app) = app {
                    crate::desktop::notify(app, book.title);
                }
            }
        });
        Ok(())
    }
    async fn run(&self, book: &Book, selected: &[usize], token: &CancellationToken) -> Result<()> {
        let _permit = self
            .slots
            .acquire()
            .await
            .map_err(|_| AppError::cancelled())?;
        for &index in selected {
            let track = &book.tracks[index];
            if self.storage.local_track(&book.id, track).await.is_some() {
                continue;
            }
            let mut retries = 0;
            let size = loop {
                match self.download_track(book, track, index, token).await {
                    Ok(n) => break n,
                    Err(e)
                        if retries < 3
                            && matches!(
                                e.code.as_str(),
                                "network" | "timeout" | "interrupted" | "transient"
                            ) =>
                    {
                        retries += 1;
                        if let Some(job) = self.jobs.lock().await.get_mut(&book.id) {
                            job.error = Some(format!(
                                "Retrying chapter {} ({} of 3)…",
                                index + 1,
                                retries
                            ));
                        }
                        tokio::time::sleep(Duration::from_secs(1 << retries)).await;
                    }
                    Err(e) => return Err(e),
                }
            };
            self.update(&book.id, index, size, size, true).await;
            self.persist().await?;
        }
        Ok(())
    }
    async fn update(&self, id: &str, index: usize, received: u64, total: u64, complete: bool) {
        if let Some(job) = self.jobs.lock().await.get_mut(id) {
            job.error = None;
            job.status = "downloading".into();
            let old = job
                .chapters
                .insert(
                    index,
                    ChapterDownload {
                        received,
                        total,
                        complete,
                    },
                )
                .unwrap_or_default();
            job.received = job
                .received
                .saturating_sub(old.received)
                .saturating_add(received);
            job.total = job.total.saturating_sub(old.total).saturating_add(total);
            if complete && !old.complete {
                job.finished_tracks += 1;
            }
        }
    }
    async fn download_track(
        &self,
        book: &Book,
        track: &Track,
        index: usize,
        token: &CancellationToken,
    ) -> Result<u64> {
        self.storage.checked_folder(&book.id, true).await?;
        let path = self.storage.audio_path(&book.id, &track.id).await;
        let partial = path.with_extension("part");
        if fs::symlink_metadata(&partial)
            .await
            .is_ok_and(|m| m.file_type().is_symlink())
        {
            return Err(AppError::invalid(
                "The download file cannot be a symbolic link.",
            ));
        }
        let mut offset = fs::metadata(&partial).await.map(|m| m.len()).unwrap_or(0);
        if track.size > 0 && offset >= track.size {
            offset = 0;
        }
        let range = (offset > 0).then(|| format!("bytes={offset}-"));
        let mut response = self
            .http
            .request(&track.url, false, range.as_deref(), false)
            .await?;
        if response.status() == 416 {
            return Err(AppError::new(
                "download",
                "This recording changed on the server. Remove this download and try again.",
            ));
        }
        let total = if response.status() == 206 {
            let header = response
                .headers()
                .get(reqwest::header::CONTENT_RANGE)
                .and_then(|h| h.to_str().ok())
                .unwrap_or("");
            let total = header
                .strip_prefix("bytes ")
                .and_then(|s| s.split_once('/'))
                .and_then(|(range, total)| {
                    let (first, last) = range.split_once('-')?;
                    let size = total.parse::<u64>().ok()?;
                    (first.parse::<u64>().ok()? == offset
                        && last.parse::<u64>().ok()?.checked_add(1)? == size
                        && size > offset
                        && (track.size == 0 || track.size == size)
                        && response.content_length().is_none_or(|n| n == size - offset))
                    .then_some(size)
                });
            if total.is_none() {
                return Err(AppError::new(
                    "download",
                    "The server returned the wrong part of this chapter.",
                ));
            }
            total
        } else {
            offset = 0;
            None
        };
        let expected = response
            .content_length()
            .and_then(|size| size.checked_add(offset))
            .or(total)
            .unwrap_or(track.size);
        if track.size > 0 && expected > 0 && expected != track.size {
            return Err(AppError::new(
                "download",
                "This recording changed on the server. Refresh its metadata before downloading.",
            ));
        }
        self.update(&book.id, index, offset, expected, false).await;
        let mut options = fs::OpenOptions::new();
        options.write(true).create(true);
        if offset == 0 {
            options.truncate(true);
        } else {
            options.append(true);
        }
        let mut file = options.open(&partial).await?;
        let mut bytes = offset;
        let mut last_update = tokio::time::Instant::now();
        while let Some(chunk) = tokio::select! { chunk = response.chunk() => chunk?, _ = token.cancelled() => return Err(AppError::cancelled()) }
        {
            file.write_all(&chunk).await?;
            bytes += chunk.len() as u64;
            if expected > 0 && bytes > expected {
                return Err(AppError::new(
                    "download",
                    "The chapter size did not match its metadata.",
                ));
            }
            if last_update.elapsed() >= Duration::from_millis(200) {
                self.update(&book.id, index, bytes, expected, false).await;
                last_update = tokio::time::Instant::now();
            }
        }
        if bytes == 0 || (expected > 0 && bytes != expected) {
            return Err(AppError::new(
                "interrupted",
                "This chapter was interrupted. Resume to finish downloading it.",
            ));
        }
        file.sync_all().await?;
        drop(file);
        fs::rename(&partial, &path).await?;
        Ok(bytes)
    }
    pub async fn pause(&self, id: &str) -> Result<()> {
        let _operation = self.operations.lock().await;
        if let Some(token) = self.tokens.lock().await.get(id) {
            token.cancel();
        }
        self.wait_idle(id).await
    }
    async fn wait_idle(&self, id: &str) -> Result<()> {
        tokio::time::timeout(Duration::from_secs(15), async {
            while self.tokens.lock().await.contains_key(id) {
                tokio::time::sleep(Duration::from_millis(30)).await;
            }
        })
        .await
        .map_err(|_| AppError::new("download", "Still closing the recording. Please try again."))
    }
    pub async fn remove(&self, id: &str, delete_complete: bool) -> Result<()> {
        let _operation = self.operations.lock().await;
        if let Some(token) = self.tokens.lock().await.get(id) {
            token.cancel();
        }
        self.wait_idle(id).await?;
        let book = self.storage.book(id).await?;
        if !self.jobs.lock().await.contains_key(id) {
            return Ok(());
        }
        let folder = self
            .storage
            .audio_root(id)
            .await
            .join(crate::storage::key(id));
        if fs::try_exists(&folder).await? {
            self.storage.checked_folder(id, false).await?;
            for track in &book.tracks {
                let path = self.storage.audio_path(id, &track.id).await;
                for file in [
                    Some(path.with_extension("part")),
                    delete_complete.then_some(path),
                ]
                .into_iter()
                .flatten()
                {
                    match fs::remove_file(file).await {
                        Ok(()) => (),
                        Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
                        Err(e) => return Err(e.into()),
                    }
                }
            }
        }
        let mut remaining = Download {
            book_id: id.into(),
            title: book.title.clone(),
            ..Download::default()
        };
        Self::scan(&self.storage, &book, &mut remaining).await;
        if remaining.finished_tracks > 0 {
            remaining.status = if remaining.finished_tracks == remaining.total_tracks {
                "complete"
            } else {
                "partial"
            }
            .into();
            remaining.selected = remaining.chapters.keys().copied().collect();
            self.jobs.lock().await.insert(id.into(), remaining);
        } else {
            self.jobs.lock().await.remove(id);
            self.storage
                .transaction(|l| {
                    l.book_directories.remove(id);
                    Ok(())
                })
                .await?;
        }
        self.persist().await
    }
    pub async fn stop(&self) {
        for token in self.tokens.lock().await.values() {
            token.cancel();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use wiremock::{
        matchers::{header, method},
        Mock, MockServer, ResponseTemplate,
    };
    #[tokio::test]
    async fn resume_appends_exact_range_and_only_then_promotes_file() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .and(header("Range", "bytes=4-"))
            .respond_with(
                ResponseTemplate::new(206)
                    .insert_header("Content-Range", "bytes 4-9/10")
                    .set_body_bytes(b"456789".to_vec()),
            )
            .expect(1)
            .mount(&server)
            .await;
        let dir = tempfile::tempdir().unwrap();
        let storage = Arc::new(Storage::open(dir.path().into()).await.unwrap());
        let http = Arc::new(HttpClient::for_tests());
        let manager = DownloadManager::new(http, storage.clone()).await.unwrap();
        let track = Track {
            id: "chapter".into(),
            url: server.uri(),
            size: 10,
            ..Track::default()
        };
        let book = Book {
            id: "ia:book".into(),
            tracks: vec![track.clone()],
            ..Book::default()
        };
        let path = storage.audio_path(&book.id, &track.id).await;
        fs::create_dir_all(path.parent().unwrap()).await.unwrap();
        fs::write(path.with_extension("part"), b"0123")
            .await
            .unwrap();
        assert_eq!(
            manager
                .download_track(&book, &track, 0, &CancellationToken::new())
                .await
                .unwrap(),
            10
        );
        assert_eq!(fs::read(&path).await.unwrap(), b"0123456789");
        assert!(!path.with_extension("part").exists());
    }
    #[tokio::test]
    async fn wrong_range_preserves_partial_without_completing() {
        let server = MockServer::start().await;
        Mock::given(method("GET"))
            .respond_with(
                ResponseTemplate::new(206)
                    .insert_header("Content-Range", "bytes 3-9/10")
                    .set_body_bytes(b"3456789".to_vec()),
            )
            .mount(&server)
            .await;
        let dir = tempfile::tempdir().unwrap();
        let storage = Arc::new(Storage::open(dir.path().into()).await.unwrap());
        let manager = DownloadManager::new(Arc::new(HttpClient::for_tests()), storage.clone())
            .await
            .unwrap();
        let track = Track {
            id: "chapter".into(),
            url: server.uri(),
            size: 10,
            ..Track::default()
        };
        let book = Book {
            id: "ia:book".into(),
            tracks: vec![track.clone()],
            ..Book::default()
        };
        let path = storage.audio_path(&book.id, &track.id).await;
        fs::create_dir_all(path.parent().unwrap()).await.unwrap();
        fs::write(path.with_extension("part"), b"0123")
            .await
            .unwrap();
        assert!(manager
            .download_track(&book, &track, 0, &CancellationToken::new())
            .await
            .is_err());
        assert!(!path.exists());
        assert_eq!(
            fs::read(path.with_extension("part")).await.unwrap(),
            b"0123"
        );
    }

    #[tokio::test]
    async fn selected_chapters_retry_pause_restart_cancel_and_preserve_history() {
        use wiremock::matchers::path;
        let server = MockServer::start().await;
        Mock::given(path("/1"))
            .respond_with(ResponseTemplate::new(500))
            .up_to_n_times(1)
            .with_priority(1)
            .mount(&server)
            .await;
        Mock::given(path("/1"))
            .respond_with(ResponseTemplate::new(200).set_body_bytes(b"audio".to_vec()))
            .with_priority(2)
            .expect(1)
            .mount(&server)
            .await;
        Mock::given(path("/0"))
            .respond_with(ResponseTemplate::new(200).set_delay(Duration::from_secs(20)))
            .mount(&server)
            .await;
        let dir = tempfile::tempdir().unwrap();
        let storage = Arc::new(Storage::open(dir.path().into()).await.unwrap());
        let http = Arc::new(HttpClient::for_tests());
        let id = "ia:recording";
        let book = Book {
            id: id.into(),
            title: "Recording".into(),
            detailed: true,
            tracks: (0..2)
                .map(|i| Track {
                    id: i.to_string(),
                    url: format!("{}/{i}", server.uri()),
                    size: 5,
                    ..Default::default()
                })
                .collect(),
            ..Default::default()
        };
        storage.remember(vec![book.clone()]).await.unwrap();
        storage
            .transaction(|l| {
                l.progress.insert(
                    id.into(),
                    Progress {
                        position: 4.25,
                        ..Default::default()
                    },
                );
                Ok(())
            })
            .await
            .unwrap();
        let manager = Arc::new(
            DownloadManager::new(http.clone(), storage.clone())
                .await
                .unwrap(),
        );
        manager
            .start(book.clone(), Some(vec![1]), None)
            .await
            .unwrap();
        manager.wait_idle(id).await.unwrap();
        assert_eq!(server.received_requests().await.unwrap().len(), 2);
        assert_eq!(manager.list().await[0].status, "partial");
        assert!(storage.local_track(id, &book.tracks[1]).await.is_some());
        let part = storage.audio_path(id, "0").await.with_extension("part");
        fs::write(&part, b"au").await.unwrap();
        manager.start(book.clone(), None, None).await.unwrap();
        manager.pause(id).await.unwrap();
        drop(manager);
        let manager = Arc::new(DownloadManager::new(http, storage.clone()).await.unwrap());
        let job = manager.list().await.pop().unwrap();
        assert_eq!(job.status, "paused");
        assert_eq!(job.chapters[&0].received, 2);
        assert!(job.chapters[&1].complete);
        manager.remove(id, false).await.unwrap();
        assert!(!part.exists());
        assert!(storage.local_track(id, &book.tracks[1]).await.is_some());
        manager.remove(id, true).await.unwrap();
        assert!(manager.list().await.is_empty());
        assert!(storage.local_track(id, &book.tracks[1]).await.is_none());
        assert_eq!(storage.library.lock().await.progress[id].position, 4.25);
        fs::write(dir.path().join("downloads.json"), b"{")
            .await
            .unwrap();
        assert!(
            DownloadManager::new(Arc::new(HttpClient::for_tests()), storage)
                .await
                .is_err()
        );
        assert_eq!(
            fs::read(dir.path().join("downloads.json")).await.unwrap(),
            b"{"
        );
    }
}
