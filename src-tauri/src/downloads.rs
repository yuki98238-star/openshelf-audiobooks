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
}
impl DownloadManager {
    pub async fn new(http: Arc<HttpClient>, storage: Arc<Storage>) -> Self {
        let mut jobs: BTreeMap<String, Download> = fs::read(storage.root.join("downloads.json"))
            .await
            .ok()
            .and_then(|bytes| serde_json::from_slice(&bytes).ok())
            .unwrap_or_default();
        for job in jobs.values_mut() {
            if ["queued", "downloading"].contains(&job.status.as_str()) {
                job.status = "paused".into();
            }
            if job.status == "complete" {
                if let Ok(book) = storage.book(&job.book_id).await {
                    let mut valid = true;
                    for track in &book.tracks {
                        if storage.local_track(&book.id, track).await.is_none() {
                            valid = false;
                            break;
                        }
                    }
                    if !valid {
                        job.status = "paused".into();
                    }
                } else {
                    job.status = "paused".into();
                }
            }
        }
        Self {
            http,
            storage,
            jobs: Mutex::new(jobs),
            tokens: Mutex::new(BTreeMap::new()),
            slots: Semaphore::new(2),
        }
    }
    async fn persist(&self) -> Result<()> {
        let jobs = self.jobs.lock().await;
        atomic_json(&self.storage.root.join("downloads.json"), &*jobs).await
    }
    pub async fn list(&self) -> Vec<Download> {
        self.jobs.lock().await.values().cloned().collect()
    }
    pub async fn start(self: &Arc<Self>, book: Book) -> Result<()> {
        let mut tokens = self.tokens.lock().await;
        if tokens.contains_key(&book.id) {
            return Ok(());
        }
        let token = CancellationToken::new();
        tokens.insert(book.id.clone(), token.clone());
        drop(tokens);
        self.jobs.lock().await.insert(
            book.id.clone(),
            Download {
                book_id: book.id.clone(),
                title: book.title.clone(),
                status: "queued".into(),
                total_tracks: book.tracks.len(),
                total: book.tracks.iter().map(|t| t.size).sum(),
                ..Download::default()
            },
        );
        if let Err(error) = self.persist().await {
            self.tokens.lock().await.remove(&book.id);
            return Err(error);
        }
        let manager = self.clone();
        tauri::async_runtime::spawn(async move {
            let result = tokio::select! { result = manager.run(&book, &token) => result, _ = token.cancelled() => Err(AppError::cancelled()) };
            {
                let mut jobs = manager.jobs.lock().await;
                if let Some(job) = jobs.get_mut(&book.id) {
                    match result {
                        Ok(()) => {
                            job.status = "complete".into();
                            job.error = None;
                        }
                        Err(error) if error.code == "cancelled" => {
                            job.status = "paused".into();
                            job.error = None;
                        }
                        Err(error) => {
                            job.status = "error".into();
                            job.error = Some(error.message);
                        }
                    }
                }
            }
            if let Err(error) = manager.persist().await {
                if let Some(job) = manager.jobs.lock().await.get_mut(&book.id) {
                    job.status = "error".into();
                    job.error = Some(error.message);
                }
            }
            manager.tokens.lock().await.remove(&book.id);
        });
        Ok(())
    }
    async fn run(&self, book: &Book, token: &CancellationToken) -> Result<()> {
        let _permit = self
            .slots
            .acquire()
            .await
            .map_err(|_| AppError::cancelled())?;
        let mut received = 0u64;
        for (index, track) in book.tracks.iter().enumerate() {
            if token.is_cancelled() {
                return Err(AppError::cancelled());
            }
            if self.storage.local_track(&book.id, track).await.is_some() {
                received += track.size;
            } else {
                received += self.download_track(book, track, received, token).await?;
            }
            if let Some(job) = self.jobs.lock().await.get_mut(&book.id) {
                job.finished_tracks = index + 1;
                job.received = received;
            }
            self.persist().await?;
        }
        Ok(())
    }
    async fn download_track(
        &self,
        book: &Book,
        track: &Track,
        completed_bytes: u64,
        token: &CancellationToken,
    ) -> Result<u64> {
        let path = self.storage.audio_path(&book.id, &track.id);
        let parent = path
            .parent()
            .ok_or_else(|| AppError::invalid("Invalid download location."))?;
        fs::create_dir_all(parent).await?;
        let canonical = fs::canonicalize(parent).await?;
        if !canonical.starts_with(fs::canonicalize(self.storage.root.join("audio")).await?) {
            return Err(AppError::invalid(
                "The download folder is outside your library.",
            ));
        }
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
        if response.status() == 206 {
            let header = response
                .headers()
                .get(reqwest::header::CONTENT_RANGE)
                .and_then(|h| h.to_str().ok())
                .unwrap_or("");
            if !header.starts_with(&format!("bytes {offset}-")) {
                return Err(AppError::new(
                    "download",
                    "The server returned the wrong part of this chapter.",
                ));
            }
        } else {
            offset = 0;
        }
        let expected = response
            .content_length()
            .and_then(|size| size.checked_add(offset))
            .unwrap_or(track.size);
        if track.size > 0 && expected > 0 && expected != track.size {
            return Err(AppError::new(
                "download",
                "This recording changed on the server. Refresh its metadata before downloading.",
            ));
        }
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
                if let Some(job) = self.jobs.lock().await.get_mut(&book.id) {
                    job.status = "downloading".into();
                    job.received = completed_bytes + bytes;
                }
                last_update = tokio::time::Instant::now();
            }
        }
        if bytes == 0 || (expected > 0 && bytes != expected) {
            return Err(AppError::new(
                "download",
                "This chapter was interrupted. Resume to finish downloading it.",
            ));
        }
        file.sync_all().await?;
        drop(file);
        fs::rename(&partial, &path).await?;
        Ok(bytes)
    }
    pub async fn cancel(&self, id: &str) -> Result<()> {
        if let Some(token) = self.tokens.lock().await.get(id) {
            token.cancel();
        }
        Ok(())
    }
    pub async fn delete(&self, id: &str) -> Result<()> {
        if self.tokens.lock().await.contains_key(id) {
            return Err(AppError::new(
                "download",
                "Pause the download before removing its files.",
            ));
        }
        let book = self.storage.book(id).await?;
        for track in book.tracks {
            let path = self.storage.audio_path(id, &track.id);
            for file in [path.clone(), path.with_extension("part")] {
                match fs::remove_file(file).await {
                    Ok(()) => (),
                    Err(e) if e.kind() == std::io::ErrorKind::NotFound => (),
                    Err(e) => return Err(e.into()),
                }
            }
        }
        self.jobs.lock().await.remove(id);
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
        let manager = DownloadManager::new(http, storage.clone()).await;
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
        let path = storage.audio_path(&book.id, &track.id);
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
        let manager =
            DownloadManager::new(Arc::new(HttpClient::for_tests()), storage.clone()).await;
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
        let path = storage.audio_path(&book.id, &track.id);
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
}
