use crate::{
    error::{AppError, Result},
    models::*,
};
use serde::{de::DeserializeOwned, Serialize};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tokio::{fs, io::AsyncWriteExt, sync::Mutex};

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
            Ok(data) => serde_json::from_slice::<Library>(&data).map_err(|_| AppError::new("storage", "Your library file could not be read. It has been preserved; restore library.json from a backup before continuing."))?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Library { version: 1, ..Library::default() },
            Err(error) => return Err(error.into()),
        };
        if library.version > 1 {
            return Err(AppError::new(
                "storage",
                "This library was created by a newer version of OpenShelf.",
            ));
        }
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
        atomic_json(&self.root.join("library.json"), &next).await?;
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
    pub fn audio_path(&self, book: &str, track: &str) -> PathBuf {
        self.root
            .join("audio")
            .join(key(book))
            .join(format!("{}.mp3", key(track)))
    }
    pub async fn local_track(&self, book: &str, track: &Track) -> Option<PathBuf> {
        let path = self.audio_path(book, &track.id);
        let metadata = fs::symlink_metadata(&path).await.ok()?;
        if !metadata.is_file()
            || metadata.file_type().is_symlink()
            || metadata.len() == 0
            || (track.size > 0 && metadata.len() != track.size)
        {
            return None;
        }
        let canonical = fs::canonicalize(&path).await.ok()?;
        let root = fs::canonicalize(self.root.join("audio")).await.ok()?;
        canonical.starts_with(root).then_some(canonical)
    }
    pub async fn read_cache<T: DeserializeOwned>(&self, name: &str) -> Option<T> {
        let bytes = fs::read(self.root.join("cache").join(format!("{}.json", key(name))))
            .await
            .ok()?;
        serde_json::from_slice(&bytes).ok()
    }
    pub async fn write_cache<T: Serialize>(&self, name: &str, data: &T) -> Result<()> {
        atomic_json(
            &self.root.join("cache").join(format!("{}.json", key(name))),
            data,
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
        let path = store.audio_path("../book", &track.id);
        assert!(path.starts_with(dir.path().join("audio")));
        fs::create_dir_all(path.parent().unwrap()).await.unwrap();
        fs::write(&path, b"bad").await.unwrap();
        assert!(store.local_track("../book", &track).await.is_none());
        fs::write(&path, b"0123456789").await.unwrap();
        assert!(store.local_track("../book", &track).await.is_some());
    }
}
