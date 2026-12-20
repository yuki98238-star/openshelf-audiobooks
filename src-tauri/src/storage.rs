use crate::{
    error::{AppError, Result},
    models::*,
};
use serde::{de::DeserializeOwned, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tokio::{fs, io::AsyncWriteExt, sync::Mutex};

pub const SCHEMA: u32 = 2;

pub fn migrate(library: &mut Library) -> Result<()> {
    if library.version > SCHEMA {
        return Err(AppError::new(
            "storage",
            "This library was created by a newer version of OpenShelf.",
        ));
    }
    if library.version < 2 {
        // v1 recorded insertion order, but no actual save or bookmark dates.
        for (index, id) in library.saved.iter().enumerate() {
            library.added_at.entry(id.clone()).or_insert(index as u64);
        }
        library.version = 2;
    }
    Ok(())
}

pub async fn background<T: Send + 'static>(
    work: impl FnOnce() -> Result<T> + Send + 'static,
) -> Result<T> {
    tokio::task::spawn_blocking(work)
        .await
        .map_err(|_| AppError::new("storage", "The background operation could not finish."))?
}

async fn serialize_library(library: Library) -> Result<(Library, Vec<u8>)> {
    background(move || {
        let bytes = serde_json::to_vec(&library)?;
        Ok((library, bytes))
    })
    .await
}

pub struct Storage {
    pub root: PathBuf,
    pub library: Mutex<Library>,
}
impl Storage {
    pub async fn open(root: PathBuf) -> Result<Self> {
        for child in ["audio", "covers", "cache"] {
            fs::create_dir_all(root.join(child)).await?;
        }
        let path = root.join("library.json");
        let library = match fs::read(&path).await {
            Ok(data) => {
                let (mut library, original) = background(move || {
                    let library = serde_json::from_slice::<Library>(&data).map_err(|_| {
                        AppError::new(
                            "storage",
                            "Your library file could not be read. The original has been preserved.",
                        )
                    })?;
                    Ok((library, data))
                })
                .await?;
                if library.version != SCHEMA {
                    migrate(&mut library)?;
                    let backup = root.join("library.pre-v2.json");
                    // A user may have restored v1 and continued listening there.
                    // Keep both snapshots, but don't duplicate one after a retry.
                    match fs::read(&backup).await {
                        Ok(bytes) if bytes == original => (),
                        Ok(_) => {
                            let name = format!("library.pre-v2-{}.json", uuid::Uuid::new_v4());
                            atomic_write(&root.join(name), &original).await?;
                        }
                        Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                            atomic_write(&backup, &original).await?;
                        }
                        Err(e) => return Err(e.into()),
                    }
                    let (updated, bytes) = serialize_library(library).await?;
                    atomic_write(&path, &bytes).await?;
                    library = updated;
                }
                library
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Library {
                version: SCHEMA,
                ..Library::default()
            },
            Err(error) => return Err(error.into()),
        };
        Ok(Self {
            root,
            library: Mutex::new(library),
        })
    }
    pub async fn transaction<T>(
        &self,
        update: impl FnOnce(&mut Library) -> Result<T>,
    ) -> Result<T> {
        let mut current = self.library.lock().await;
        let mut next = current.clone();
        let result = update(&mut next)?;
        let (next, bytes) = serialize_library(next).await?;
        atomic_write(&self.root.join("library.json"), &bytes).await?;
        *current = next;
        Ok(result)
    }
    pub async fn remember(&self, mut books: Vec<Book>) -> Result<Vec<Book>> {
        self.transaction(move |library| {
            for book in &mut books {
                if book.source_author.is_empty() {
                    book.source_author = book.author.clone();
                }
                if let Some(old) = library.books.get(&book.id) {
                    if old.detailed && !book.detailed {
                        *book = old.clone();
                    } else if book.cover_path.is_none() {
                        book.cover_path = old.cover_path.clone();
                        if old.cover_path.is_some() {
                            book.cover_source = old.cover_source.clone();
                        }
                    }
                }
                if let Some(overrides) = library.overrides.get(&book.id) {
                    apply_override(book, overrides);
                }
                library.books.insert(book.id.clone(), book.clone());
            }
            Ok(books)
        })
        .await
    }
    pub async fn book(&self, id: &str) -> Result<Book> {
        self.library
            .lock()
            .await
            .books
            .get(id)
            .cloned()
            .ok_or_else(|| {
                AppError::new(
                    "not_found",
                    "This book is no longer in the catalog. Search for it again.",
                )
            })
    }
    pub async fn audio_root(&self, book: &str) -> PathBuf {
        self.library
            .lock()
            .await
            .book_directories
            .get(book)
            .cloned()
            .unwrap_or_else(|| self.root.join("audio"))
    }
    pub async fn audio_path(&self, book: &str, track: &str) -> PathBuf {
        self.audio_root(book)
            .await
            .join(key(book))
            .join(format!("{}.mp3", key(track)))
    }
    pub async fn checked_folder(&self, book: &str, create: bool) -> Result<PathBuf> {
        let root = self.audio_root(book).await;
        let folder = root.join(key(book));
        if create {
            fs::create_dir_all(&folder).await?;
        }
        if fs::symlink_metadata(&folder)
            .await?
            .file_type()
            .is_symlink()
            || fs::canonicalize(&folder).await?.parent()
                != Some(fs::canonicalize(&root).await?.as_path())
        {
            return Err(AppError::invalid(
                "The book folder is outside your download directory.",
            ));
        }
        Ok(folder)
    }
    pub async fn local_track(&self, book: &str, track: &Track) -> Option<PathBuf> {
        let path = self.audio_path(book, &track.id).await;
        let metadata = fs::symlink_metadata(&path).await.ok()?;
        if !metadata.is_file()
            || metadata.file_type().is_symlink()
            || metadata.len() == 0
            || (track.size > 0 && metadata.len() != track.size)
        {
            return None;
        }
        let canonical = fs::canonicalize(&path).await.ok()?;
        let root = fs::canonicalize(self.audio_root(book).await)
            .await
            .ok()?
            .join(key(book));
        canonical.starts_with(root).then_some(canonical)
    }
    pub async fn read_cache<T: DeserializeOwned + Send + 'static>(&self, name: &str) -> Option<T> {
        let bytes = fs::read(self.root.join("cache").join(format!("{}.json", key(name))))
            .await
            .ok()?;
        background(move || Ok(serde_json::from_slice(&bytes)?))
            .await
            .ok()
    }
    pub async fn write_cache<T: Serialize + Send + 'static>(
        &self,
        name: &str,
        data: T,
    ) -> Result<()> {
        let bytes = background(move || Ok(serde_json::to_vec(&data)?)).await?;
        atomic_write(
            &self.root.join("cache").join(format!("{}.json", key(name))),
            &bytes,
        )
        .await
    }
}
pub fn apply_override(book: &mut Book, data: &MetadataOverride) {
    if let Some(title) = &data.title {
        book.title = title.clone();
    }
    if let Some(author) = &data.author {
        book.author = author.clone();
    }
    if let Some(path) = &data.cover_path {
        book.cover_path = Some(path.clone());
        book.cover_source = "Your artwork".into();
    }
}
pub fn key(value: &str) -> String {
    // Persistent file names must remain stable across Rust releases and platforms.
    format!("{:x}", Sha256::digest(value.as_bytes()))
}
pub async fn atomic_json<T: Serialize>(path: &Path, data: &T) -> Result<()> {
    let bytes = serde_json::to_vec(data)?;
    atomic_write(path, &bytes).await
}
pub async fn atomic_write(path: &Path, bytes: &[u8]) -> Result<()> {
    let parent = path
        .parent()
        .ok_or_else(|| AppError::invalid("Invalid library location."))?;
    fs::create_dir_all(parent).await?;
    let temp = parent.join(format!(".{}.tmp", uuid::Uuid::new_v4()));
    let operation = async {
        let mut file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .await?;
        file.write_all(bytes).await?;
        file.sync_all().await?;
        drop(file);
        fs::rename(&temp, path).await?;
        #[cfg(unix)]
        if let Ok(directory) = fs::File::open(parent).await {
            // The rename is committed even on filesystems without directory fsync.
            let _ = directory.sync_all().await;
        }
        Ok::<(), AppError>(())
    }
    .await;
    if operation.is_err() {
        let _ = fs::remove_file(&temp).await;
    }
    operation
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn persistence_survives_restart_and_failure_does_not_mutate_memory() {
        let dir = tempfile::tempdir().unwrap();
        let store = Storage::open(dir.path().into()).await.unwrap();
        store
            .transaction(|l| {
                l.saved.push("ia:book".into());
                Ok(())
            })
            .await
            .unwrap();
        assert_eq!(
            Storage::open(dir.path().into())
                .await
                .unwrap()
                .library
                .lock()
                .await
                .saved
                .len(),
            1
        );
        fs::remove_file(dir.path().join("library.json"))
            .await
            .unwrap();
        fs::create_dir(dir.path().join("library.json"))
            .await
            .unwrap();
        assert!(store
            .transaction(|l| {
                l.saved.clear();
                Ok(())
            })
            .await
            .is_err());
        assert_eq!(store.library.lock().await.saved.len(), 1);
    }
    #[tokio::test]
    async fn incomplete_or_partial_files_are_never_playable() {
        let dir = tempfile::tempdir().unwrap();
        let store = Storage::open(dir.path().into()).await.unwrap();
        let track = Track {
            id: "../../escape".into(),
            size: 10,
            ..Track::default()
        };
        let path = store.audio_path("../book", &track.id).await;
        assert!(path.starts_with(dir.path().join("audio")));
        fs::create_dir_all(path.parent().unwrap()).await.unwrap();
        fs::write(&path, b"bad").await.unwrap();
        assert!(store.local_track("../book", &track).await.is_none());
        fs::write(&path, b"0123456789").await.unwrap();
        assert!(store.local_track("../book", &track).await.is_some());
    }

    #[tokio::test]
    async fn migration_preserves_original_and_reopens_idempotently() {
        let dir = tempfile::tempdir().unwrap();
        let original=br#"{"version":1,"saved":["ia:a"],"preferences":{"volume":0.45,"offline":true},"lastBook":"ia:a","progress":{"ia:a":{"track":1,"position":23.125}},"bookmarks":[{"id":"one","bookId":"ia:a","track":1,"position":6.2,"label":"Passage"}]}"#;
        let path = dir.path().join("library.json");
        fs::write(&path, original).await.unwrap();
        for _ in 0..2 {
            let store = Storage::open(dir.path().into()).await.unwrap();
            let l = store.library.lock().await;
            assert_eq!(l.version, 2);
            assert!(l.preferences.offline);
            assert_eq!(l.preferences.volume, 0.45);
            assert_eq!(l.preferences.rewind, 15);
            assert_eq!(l.progress["ia:a"].position, 23.125);
            assert_eq!(l.bookmarks[0].label, "Passage");
            assert_eq!(l.bookmarks[0].created_at, 0);
            assert_eq!(
                fs::read(dir.path().join("library.pre-v2.json"))
                    .await
                    .unwrap(),
                original
            );
        }
        for bad in [b"bad".as_slice(), br#"{"version":99}"#] {
            fs::write(&path, bad).await.unwrap();
            assert!(Storage::open(dir.path().into()).await.is_err());
            assert_eq!(fs::read(&path).await.unwrap(), bad);
        }
    }

    #[tokio::test]
    async fn upgrading_again_preserves_both_distinct_v1_snapshots() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("library.json");
        let first = br#"{"version":1,"saved":["ia:first"]}"#;
        let second = br#"{"version":1,"saved":["ia:first","ia:second"]}"#;
        for data in [first.as_slice(), second] {
            fs::write(&path, data).await.unwrap();
            Storage::open(dir.path().into()).await.unwrap();
        }
        assert_eq!(
            fs::read(dir.path().join("library.pre-v2.json"))
                .await
                .unwrap(),
            first
        );
        let mut files = fs::read_dir(dir.path()).await.unwrap();
        let mut copies = 0;
        while let Some(entry) = files.next_entry().await.unwrap() {
            if entry
                .file_name()
                .to_string_lossy()
                .starts_with("library.pre-v2-")
            {
                assert_eq!(fs::read(entry.path()).await.unwrap(), second);
                copies += 1;
            }
        }
        assert_eq!(copies, 1);
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn symlinked_recordings_and_book_folders_are_not_playable() {
        let dir = tempfile::tempdir().unwrap();
        let store = Storage::open(dir.path().into()).await.unwrap();
        let outside = tempfile::tempdir().unwrap();
        let track = Track {
            id: "chapter".into(),
            ..Default::default()
        };
        let path = store.audio_path("book", &track.id).await;
        let original = outside.path().join(path.file_name().unwrap());
        fs::write(&original, b"audio").await.unwrap();
        let folder = store.checked_folder("book", true).await.unwrap();
        fs::symlink(&original, &path).await.unwrap();
        assert!(store.local_track("book", &track).await.is_none());
        fs::remove_file(&path).await.unwrap();
        fs::remove_dir(&folder).await.unwrap();
        fs::symlink(outside.path(), folder).await.unwrap();
        assert!(store.local_track("book", &track).await.is_none());
        assert!(store.checked_folder("book", true).await.is_err());
    }
}
