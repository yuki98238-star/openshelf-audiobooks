use crate::{
    catalog::image_extension,
    error::{AppError, Result},
    media_proxy,
    models::*,
    storage::{apply_override, atomic_write, key},
    AppState, Services,
};
use serde::Serialize;
use std::sync::Arc;
use tauri::State;

fn services(state: &State<'_, AppState>) -> Result<Arc<Services>> {
    state.services.clone()
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bootstrap {
    library: Library,
    downloads: Vec<Download>,
    storage_path: String,
}
#[tauri::command]
pub async fn bootstrap(state: State<'_, AppState>) -> Result<Bootstrap> {
    let services = services(&state)?;
    let library = services.storage.library.lock().await.clone();
    let downloads = services.downloads.list().await;
    Ok(Bootstrap {
        library,
        downloads,
        storage_path: services.storage.root.to_string_lossy().into(),
    })
}
#[tauri::command]
pub async fn search_catalog(state: State<'_, AppState>, query: SearchQuery) -> Result<SearchPage> {
    let services = services(&state)?;
    let token = {
        let mut current = services.search_cancel.lock().await;
        current.cancel();
        *current = tokio_util::sync::CancellationToken::new();
        current.clone()
    };
    tokio::select! { result = services.catalog.search(query) => result, _ = token.cancelled() => Err(AppError::cancelled()) }
}
#[tauri::command]
pub async fn get_book(state: State<'_, AppState>, id: String) -> Result<Book> {
    services(&state)?.catalog.detail(&id).await
}
#[tauri::command]
pub async fn get_cover(state: State<'_, AppState>, id: String) -> Result<Cover> {
    services(&state)?.catalog.cover(&id).await
}
#[tauri::command]
pub async fn save_book(state: State<'_, AppState>, id: String, saved: bool) -> Result<()> {
    let services = services(&state)?;
    services.storage.book(&id).await?;
    services
        .storage
        .transaction(|library| {
            library.saved.retain(|item| item != &id);
            if saved {
                library.saved.push(id);
            }
            Ok(())
        })
        .await
}
#[tauri::command]
pub async fn update_progress(
    state: State<'_, AppState>,
    id: String,
    mut progress: Progress,
) -> Result<()> {
    let services = services(&state)?;
    let book = services.storage.book(&id).await?;
    if !progress.position.is_finite()
        || progress.position < 0.0
        || progress.track >= book.tracks.len()
    {
        return Err(AppError::invalid("Invalid playback position."));
    }
    progress.updated_at = timestamp();
    services
        .storage
        .transaction(|library| {
            library.last_book = Some(id.clone());
            library.progress.insert(id, progress);
            Ok(())
        })
        .await
}
#[tauri::command]
pub async fn set_preferences(state: State<'_, AppState>, preferences: Preferences) -> Result<()> {
    let services = services(&state)?;
    if !preferences.rate.is_finite()
        || !(0.5..=3.0).contains(&preferences.rate)
        || !preferences.volume.is_finite()
        || !(0.0..=1.0).contains(&preferences.volume)
    {
        return Err(AppError::invalid("Invalid player preferences."));
    }
    let offline = preferences.offline;
    services
        .storage
        .transaction(|library| {
            library.preferences = preferences;
            Ok(())
        })
        .await?;
    if offline {
        services.search_cancel.lock().await.cancel();
        services.downloads.stop().await;
    }
    Ok(())
}
#[tauri::command]
pub async fn start_download(state: State<'_, AppState>, id: String) -> Result<()> {
    let services = services(&state)?;
    if services.storage.library.lock().await.preferences.offline {
        return Err(AppError::new(
            "offline",
            "Turn off offline mode to download a recording.",
        ));
    }
    let book = services.catalog.detail(&id).await?;
    services
        .storage
        .transaction(|library| {
            if !library.saved.contains(&id) {
                library.saved.push(id.clone());
            }
            Ok(())
        })
        .await?;
    let _ = services.catalog.cover(&id).await;
    services.downloads.start(book).await
}
#[tauri::command]
pub async fn cancel_download(state: State<'_, AppState>, id: String) -> Result<()> {
    services(&state)?.downloads.cancel(&id).await
}
#[tauri::command]
pub async fn delete_download(state: State<'_, AppState>, id: String) -> Result<()> {
    services(&state)?.downloads.delete(&id).await
}
#[tauri::command]
pub async fn get_downloads(state: State<'_, AppState>) -> Result<Vec<Download>> {
    Ok(services(&state)?.downloads.list().await)
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Playback {
    kind: String,
    src: String,
}
#[tauri::command]
pub async fn prepare_track(
    state: State<'_, AppState>,
    id: String,
    track: usize,
) -> Result<Playback> {
    let services = services(&state)?;
    let book = services.catalog.detail(&id).await?;
    let chapter = book
        .tracks
        .get(track)
        .ok_or_else(|| AppError::invalid("This chapter does not exist."))?;
    if let Some(path) = services.storage.local_track(&id, chapter).await {
        // WebKitGTK's media loader rejects custom URI schemes. Its local HTTP
        // fallback reads the same validated file without buffering the chapter.
        if cfg!(target_os = "linux") {
            let origin = services.media_origin.read().await.clone();
            return Ok(Playback {
                kind: "local".into(),
                src: media_proxy::playback_url(&origin, &services.media_token, &id, track)?,
            });
        }
        return Ok(Playback {
            kind: "file".into(),
            src: path.to_string_lossy().into(),
        });
    }
    if services.storage.library.lock().await.preferences.offline {
        return Err(AppError::new(
            "offline",
            "This chapter has not been downloaded yet.",
        ));
    }
    let origin = services.media_origin.read().await.clone();
    Ok(Playback {
        kind: "stream".into(),
        src: media_proxy::playback_url(&origin, &services.media_token, &id, track)?,
    })
}
#[tauri::command]
pub async fn edit_book(
    state: State<'_, AppState>,
    id: String,
    title: String,
    author: String,
    reset: bool,
) -> Result<Book> {
    let services = services(&state)?;
    if !reset && (title.trim().is_empty() || title.len() > 500 || author.len() > 500) {
        return Err(AppError::invalid(
            "Enter a title and keep each field under 500 characters.",
        ));
    }
    services
        .storage
        .transaction(|library| {
            let book = library
                .books
                .get_mut(&id)
                .ok_or_else(|| AppError::new("not_found", "Book not found."))?;
            if reset {
                library.overrides.remove(&id);
                book.title = book.source_title.clone();
                book.author = book.source_author.clone();
                book.detailed = false;
                book.cover_path = None;
                book.cover_source = if book.cover_url.is_some() {
                    "Source artwork".into()
                } else {
                    "Designed cover".into()
                };
            } else {
                let entry = library.overrides.entry(id).or_default();
                entry.title = Some(title.trim().into());
                entry.author = Some(author.trim().into());
                apply_override(book, entry);
            }
            Ok(book.clone())
        })
        .await
}
#[tauri::command]
pub async fn set_cover(state: State<'_, AppState>, id: String, bytes: Vec<u8>) -> Result<Book> {
    let services = services(&state)?;
    services.storage.book(&id).await?;
    if bytes.len() > 12 * 1024 * 1024 {
        return Err(AppError::invalid("Choose a cover smaller than 12 MB."));
    }
    let extension = image_extension(&bytes)?;
    let path = services.storage.root.join("covers").join(format!(
        "{}-custom-{}.{}",
        key(&id),
        uuid::Uuid::new_v4(),
        extension
    ));
    atomic_write(&path, &bytes).await?;
    services
        .storage
        .transaction(|library| {
            let entry = library.overrides.entry(id.clone()).or_default();
            entry.cover_path = Some(path.to_string_lossy().into());
            let book = library
                .books
                .get_mut(&id)
                .ok_or_else(|| AppError::new("not_found", "Book not found."))?;
            apply_override(book, entry);
            Ok(book.clone())
        })
        .await
}
#[tauri::command]
pub async fn set_bookmark(state: State<'_, AppState>, mut bookmark: Bookmark) -> Result<Bookmark> {
    let services = services(&state)?;
    let book = services.storage.book(&bookmark.book_id).await?;
    if bookmark.track >= book.tracks.len()
        || !bookmark.position.is_finite()
        || bookmark.position < 0.0
        || bookmark.label.len() > 200
    {
        return Err(AppError::invalid("Invalid bookmark."));
    }
    bookmark.id = uuid::Uuid::new_v4().to_string();
    services
        .storage
        .transaction(|library| {
            library.bookmarks.push(bookmark.clone());
            Ok(bookmark)
        })
        .await
}
#[tauri::command]
pub async fn remove_bookmark(state: State<'_, AppState>, id: String) -> Result<()> {
    services(&state)?
        .storage
        .transaction(|library| {
            library.bookmarks.retain(|b| b.id != id);
            Ok(())
        })
        .await
}
