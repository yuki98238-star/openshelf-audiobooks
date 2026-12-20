use crate::{
    commands::services,
    error::{AppError, Result},
    models::*,
    storage::{atomic_json, atomic_write, background, migrate},
    AppState,
};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::{Path, PathBuf},
};
use tauri::{AppHandle, State};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tokio::fs;

#[derive(Serialize, Deserialize)]
pub struct Collections {
    shelves: Vec<Shelf>,
    queue: Vec<String>,
    rates: BTreeMap<String, f64>,
}
pub fn validate_preferences(p: &Preferences) -> Result<()> {
    if !(0.5..=3.0).contains(&p.rate)
        || !(0.0..=1.0).contains(&p.volume)
        || ![10, 15, 30, 60].contains(&p.rewind)
        || ![10, 15, 30, 60].contains(&p.forward)
    {
        return Err(AppError::invalid("Invalid player preferences."));
    }
    let valid_theme = |theme: &str| matches!(theme, "obsidian" | "light" | "sepia");
    let valid_color = |color: &str| {
        color.len() == 7
            && color.starts_with('#')
            && color.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit)
    };
    if p.appearance
        .accents
        .iter()
        .any(|(theme, color)| !valid_theme(theme) || !valid_color(color))
        || p.appearance.colors.iter().any(|(theme, colors)| {
            !valid_theme(theme) || colors.values().any(|color| !valid_color(color))
        })
    {
        return Err(AppError::invalid("Choose a valid six-digit theme color."));
    }
    crate::desktop::bindings(p)?;
    Ok(())
}
fn valid_books(l: &Library, ids: &[String]) -> bool {
    let mut seen = BTreeSet::new();
    ids.iter()
        .all(|id| l.books.contains_key(id) && seen.insert(id))
}
fn validate_collections(l: &Library) -> Result<()> {
    let mut ids = BTreeSet::new();
    let mut names = BTreeSet::new();
    if !valid_books(l, &l.queue)
        || !valid_books(l, &l.saved)
        || l.shelves.iter().any(|s| {
            s.id.is_empty()
                || !ids.insert(&s.id)
                || !names.insert(s.name.trim().to_lowercase())
                || s.name.trim().is_empty()
                || s.name.chars().count() > 80
                || !valid_books(l, &s.books)
        })
        || l.rates
            .iter()
            .any(|(id, rate)| !l.books.contains_key(id) || !(0.5..=3.).contains(rate))
    {
        return Err(AppError::invalid(
            "Check shelf names, duplicate entries and playback rates.",
        ));
    }
    Ok(())
}
#[tauri::command]
pub async fn set_collections(state: State<'_, AppState>, collections: Collections) -> Result<()> {
    services(&state)
        .await?
        .storage
        .transaction(move |l| {
            l.shelves = collections.shelves;
            l.queue = collections.queue;
            l.rates = collections.rates;
            validate_collections(l)?;
            for id in l.shelves.iter().flat_map(|s| &s.books) {
                if !l.saved.contains(id) {
                    l.saved.push(id.clone());
                    l.added_at.insert(id.clone(), timestamp());
                }
            }
            Ok(())
        })
        .await
}
#[tauri::command]
pub async fn reset_progress(state: State<'_, AppState>, id: String) -> Result<()> {
    services(&state)
        .await?
        .storage
        .transaction(|l| {
            l.progress.remove(&id);
            if l.last_book.as_ref() == Some(&id) {
                l.last_book = None;
            }
            Ok(())
        })
        .await
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorageInfo {
    directory: String,
    cache: u64,
    covers: u64,
    books: BTreeMap<String, u64>,
}
async fn disk_usage(folder: &Path) -> Result<u64> {
    let mut size = 0;
    let mut files = fs::read_dir(folder).await?;
    while let Some(entry) = files.next_entry().await? {
        if entry.file_type().await?.is_file() {
            size += entry.metadata().await?.len();
        }
    }
    Ok(size)
}
#[tauri::command]
pub async fn storage_info(state: State<'_, AppState>) -> Result<StorageInfo> {
    let s = services(&state).await?;
    let root = &s.storage.root;
    let directory = s
        .storage
        .library
        .lock()
        .await
        .download_directory
        .clone()
        .unwrap_or_else(|| root.join("audio"));
    let mut books = BTreeMap::new();
    for job in s.downloads.list().await {
        let id = job.book_id;
        let bytes = match s.storage.checked_folder(&id, false).await {
            Ok(path) => disk_usage(&path).await?,
            Err(_) => 0,
        };
        books.insert(id, bytes);
    }
    Ok(StorageInfo {
        directory: directory.to_string_lossy().into(),
        cache: disk_usage(&root.join("cache")).await?,
        covers: disk_usage(&root.join("covers")).await?,
        books,
    })
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ExportKind {
    Backup,
    Notes,
    Markdown,
}
async fn dialog(
    app: &AppHandle,
    kind: Option<&ExportKind>,
    folder: bool,
) -> Result<Option<PathBuf>> {
    let (tx, rx) = tokio::sync::oneshot::channel();
    let send = move |file: Option<FilePath>| {
        let _ = tx.send(file);
    };
    let picker = app.dialog().file();
    if folder {
        picker.pick_folder(send);
    } else if let Some(kind) = kind {
        let (name, ext) = match kind {
            ExportKind::Backup => ("OpenShelf-backup", "json"),
            ExportKind::Notes => ("OpenShelf-notes", "json"),
            ExportKind::Markdown => ("OpenShelf-notes", "md"),
        };
        picker
            .add_filter("OpenShelf", &[ext])
            .set_file_name(format!("{name}.{ext}"))
            .save_file(send);
    } else {
        picker
            .add_filter("OpenShelf backup", &["json"])
            .pick_file(send);
    }
    rx.await
        .map_err(|_| AppError::cancelled())?
        .map(|file| {
            file.into_path()
                .map_err(|_| AppError::invalid("Choose a local folder or file."))
        })
        .transpose()
}
#[tauri::command]
pub async fn choose_directory(
    state: State<'_, AppState>,
    app: AppHandle,
    reset: bool,
) -> Result<bool> {
    let s = services(&state).await?;
    let location = if reset {
        None
    } else {
        let Some(parent) = dialog(&app, None, true).await? else {
            return Ok(false);
        };
        let dir = parent.join("OpenShelf Audio");
        fs::create_dir_all(&dir).await?;
        if fs::symlink_metadata(&dir).await?.file_type().is_symlink() {
            return Err(AppError::invalid("Choose a real folder."));
        }
        let probe = dir.join(uuid::Uuid::new_v4().to_string());
        fs::File::create_new(&probe).await?;
        fs::remove_file(probe).await?;
        Some(fs::canonicalize(dir).await?)
    };
    s.storage
        .transaction(|l| {
            l.download_directory = location;
            Ok(true)
        })
        .await
}
#[derive(Serialize, Deserialize)]
struct Backup {
    format: String,
    library: Library,
}
fn portable(l: &mut Library) {
    l.download_directory = None;
    l.book_directories.clear();
    for b in l.books.values_mut() {
        b.cover_path = None;
    }
    for o in l.overrides.values_mut() {
        o.cover_path = None;
    }
}
fn md(value: &str) -> String {
    value
        .chars()
        .flat_map(|c| {
            if c.is_ascii_punctuation() {
                vec!['\\', c]
            } else {
                vec![c]
            }
        })
        .collect()
}
fn export(mut l: Library, kind: ExportKind) -> Result<Vec<u8>> {
    portable(&mut l);
    match kind {
        ExportKind::Backup => Ok(serde_json::to_vec(&Backup {
            format: "OpenShelf".into(),
            library: l,
        })?),
        ExportKind::Notes => {
            let notes = l
                .bookmarks
                .iter()
                .map(|mark| {
                    let book = l.books.get(&mark.book_id);
                    serde_json::json!({
                        "bookmark":mark,
                        "book":book.map(|b|&b.title),
                        "author":book.map(|b|&b.author),
                    })
                })
                .collect::<Vec<_>>();
            Ok(serde_json::to_vec_pretty(&notes)?)
        }
        ExportKind::Markdown => {
            let mut text = String::from("# OpenShelf · Bookmarks & Notes\n\n");
            for mark in &l.bookmarks {
                if let Some(book) = l.books.get(&mark.book_id) {
                    let date = match mark.created_at {
                        1..=253402300799 => httpdate::fmt_http_date(
                            std::time::UNIX_EPOCH + std::time::Duration::from_secs(mark.created_at),
                        ),
                        _ => "Unknown".into(),
                    };
                    text += &format!(
                        "## {} · {}\n\n{} · Chapter {} · {:.3} s · {}\n\n{}\n\n{}\n\n",
                        md(&book.title),
                        md(&book.author),
                        md(&mark.label),
                        mark.track + 1,
                        mark.position,
                        date,
                        md(&mark.note),
                        md(&mark.tags.join(", "))
                    );
                }
            }
            Ok(text.into_bytes())
        }
    }
}
#[tauri::command]
pub async fn export_data(
    app: AppHandle,
    state: State<'_, AppState>,
    kind: ExportKind,
) -> Result<bool> {
    let s = services(&state).await?;
    let Some(path) = dialog(&app, Some(&kind), false).await? else {
        return Ok(false);
    };
    let md = matches!(kind, ExportKind::Markdown);
    if path.extension().and_then(|s| s.to_str()) != Some(if md { "md" } else { "json" })
        || path.starts_with(&s.storage.root)
    {
        return Err(AppError::invalid(
            "Keep the suggested extension and save outside OpenShelf’s data directory.",
        ));
    }
    let l = s.storage.library.lock().await.clone();
    let data = background(move || export(l, kind)).await?;
    atomic_write(&path, &data).await?;
    Ok(true)
}
fn parse(data: &[u8]) -> Result<Library> {
    let envelope: serde_json::Value = serde_json::from_slice(data)
        .map_err(|_| AppError::invalid("Choose an OpenShelf JSON backup."))?;
    let library = &envelope["library"];
    let missing = |key: &&str| library.get(*key).is_none();
    if [
        "version",
        "books",
        "saved",
        "progress",
        "bookmarks",
        "preferences",
    ]
    .iter()
    .any(missing)
        || (library["version"] == 2
            && [
                "shelves",
                "queue",
                "rates",
                "addedAt",
                "lastBook",
                "overrides",
            ]
            .iter()
            .any(missing))
    {
        return Err(AppError::invalid("This backup is incomplete."));
    }
    let backup: Backup = serde_json::from_value(envelope)
        .map_err(|_| AppError::invalid("Choose an OpenShelf JSON backup."))?;
    let mut l = backup.library;
    if backup.format != "OpenShelf" || l.version == 0 {
        return Err(AppError::invalid("Unknown backup format."));
    }
    migrate(&mut l)?;
    portable(&mut l);
    validate_preferences(&l.preferences)?;
    validate_collections(&l)?;
    for (id, b) in &l.books {
        if *id != b.id
            || !id.split_once(':').is_some_and(|(source, key)| {
                matches!(source, "lv" | "ia") && crate::librivox::valid_identifier(key)
            })
            || b.title.is_empty()
            || b.duration < 0.
            || b.duration > 1e10
            || b.detailed && b.tracks.is_empty()
        {
            return Err(AppError::invalid("Invalid book in backup."));
        }
        for url in b.cover_url.iter().chain(b.tracks.iter().map(|t| &t.url)) {
            let parsed = url::Url::parse(url)
                .map_err(|_| AppError::invalid("Invalid provider in backup."))?;
            crate::http_client::validate_provider_url(&parsed)?;
        }
        if b.tracks
            .iter()
            .any(|t| t.duration < 0. || t.duration > 1e8 || t.size > 1_000_000_000_000)
        {
            return Err(AppError::invalid("Invalid chapter in backup."));
        }
    }
    let valid = |id: &str, i: usize, time: f64| {
        l.books.get(id).is_some_and(|b| i < b.tracks.len()) && (0.0..=1e8).contains(&time)
    };
    if l.progress
        .iter()
        .any(|(id, p)| !valid(id, p.track, p.position))
        || l.bookmarks
            .iter()
            .any(|m| !valid(&m.book_id, m.track, m.position) || m.created_at > 253402300799)
        || l.last_book
            .as_ref()
            .is_some_and(|id| !l.books.contains_key(id))
    {
        return Err(AppError::invalid(
            "A position in the backup points to a missing chapter.",
        ));
    }
    Ok(l)
}
#[tauri::command]
pub async fn import_backup(app: AppHandle, state: State<'_, AppState>) -> Result<bool> {
    let s = services(&state).await?;
    let Some(file) = dialog(&app, None, false).await? else {
        return Ok(false);
    };
    if fs::metadata(&file).await?.len() > 256 * 1024 * 1024 {
        return Err(AppError::invalid("The backup exceeds 256 MB."));
    }
    let bytes = fs::read(file).await?;
    let mut restored = background(move || parse(&bytes)).await?;
    let _operation = s.downloads.operations.lock().await;
    if s.downloads.busy().await {
        return Err(AppError::invalid("Pause downloads before restoring."));
    }
    s.search_cancel.lock().await.cancel();
    let downloads = s.downloads.list().await;
    let mut current = s.storage.library.lock().await;
    restored.download_directory = current.download_directory.clone();
    restored.book_directories = current.book_directories.clone();
    for d in downloads {
        if let Some(b) = current.books.get(&d.book_id) {
            if let Some(other) = restored.books.get(&d.book_id) {
                if other.detailed
                    && !other
                        .tracks
                        .iter()
                        .map(|t| &t.id)
                        .eq(b.tracks.iter().map(|t| &t.id))
                {
                    return Err(AppError::invalid("The backup has a different chapter order for a downloaded book. No changes were made."));
                }
            }
            let local = restored
                .books
                .entry(b.id.clone())
                .or_insert_with(|| b.clone());
            local.tracks = b.tracks.clone();
            local.detailed = b.detailed;
            local.section_count = b.section_count;
        }
    }
    for (id, b) in &mut restored.books {
        if let Some(old) = current.books.get(id) {
            b.cover_path = old.cover_path.clone();
            b.cover_source = old.cover_source.clone();
        }
        if let Some(path) = current.overrides.get(id).and_then(|o| o.cover_path.clone()) {
            restored.overrides.entry(id.clone()).or_default().cover_path = Some(path);
        }
    }
    atomic_json(
        &s.storage
            .root
            .join(format!("library.pre-restore-{}.json", uuid::Uuid::new_v4())),
        &*current,
    )
    .await?;
    atomic_json(&s.storage.root.join("library.json"), &restored).await?;
    s.http.set_offline(restored.preferences.offline);
    if !restored.preferences.tray {
        app.remove_tray_by_id("openshelf");
    }
    *current = restored;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn backup_is_portable_and_rejects_untrusted_streams() {
        let mut l = Library {
            version: 2,
            download_directory: Some("/private".into()),
            ..Default::default()
        };
        let id = "ia:book".to_string();
        let book = Book {
            id: id.clone(),
            title: "A book".into(),
            cover_path: Some("/private/cover.jpg".into()),
            tracks: vec![Track {
                url: "https://archive.org/download/book/a.mp3".into(),
                ..Default::default()
            }],
            ..Default::default()
        };
        l.books.insert(id.clone(), book);
        l.rates.insert(id.clone(), 1.15);
        l.queue.push(id.clone());
        let data = export(l.clone(), ExportKind::Backup).unwrap();
        assert!(!String::from_utf8_lossy(&data).contains("/private"));
        let restored = parse(&data).unwrap();
        assert_eq!(restored.rates[&id], 1.15);
        assert_eq!(restored.queue, l.queue);
        l.books.get_mut(&id).unwrap().tracks[0].url = "http://127.0.0.1/a.mp3".into();
        assert!(parse(&export(l, ExportKind::Backup).unwrap()).is_err());
    }

    #[test]
    fn notes_keep_exact_positions_and_escape_markup() {
        let mut l = Library {
            version: 2,
            ..Default::default()
        };
        let id = String::from("ia:book");
        l.books.insert(
            id.clone(),
            Book {
                id: id.clone(),
                title: "Title <tag>".into(),
                author: "Author".into(),
                tracks: vec![Track {
                    url: "https://archive.org/download/book/one.mp3".into(),
                    ..Default::default()
                }],
                ..Default::default()
            },
        );
        l.bookmarks.push(Bookmark {
            id: "bookmark".into(),
            book_id: id,
            track: 0,
            position: 12.345678,
            label: "An excerpt".into(),
            note: "<b>hello</b> [quote](url)".into(),
            tags: vec!["poetry".into()],
            created_at: 1700000000,
        });
        let backup = export(l.clone(), ExportKind::Backup).unwrap();
        let restored = parse(&backup).unwrap();
        assert_eq!(restored.bookmarks[0].note, l.bookmarks[0].note);
        let notes = export(restored, ExportKind::Notes).unwrap();
        let json: serde_json::Value = serde_json::from_slice(&notes).unwrap();
        assert_eq!(json[0]["bookmark"]["position"], 12.345678);
        assert_eq!(json[0]["bookmark"]["tags"][0], "poetry");
        let md = String::from_utf8(export(l, ExportKind::Markdown).unwrap()).unwrap();
        assert!(md.contains(r"Title \<tag\>"));
        assert!(md.contains(r"\[quote\]\(url\)"));
        assert!(md.contains("Chapter 1 · 12.346 s"));
        assert!(md.contains("14 Nov 2023"));
    }

    #[test]
    fn appearance_defaults_and_portable_backup_validation() {
        let mut l = Library {
            version: 2,
            ..Default::default()
        };
        l.preferences = serde_json::from_str(r#"{"theme":"sepia","volume":0.4}"#).unwrap();
        assert!(l.preferences.appearance.accents.is_empty());
        assert!(l.preferences.appearance.colors.is_empty());
        assert!(matches!(
            l.preferences.appearance.text_size,
            TextSize::Standard
        ));
        l.preferences.appearance.high_contrast = true;
        l.preferences.appearance.text_size = TextSize::Larger;
        l.preferences
            .appearance
            .accents
            .insert("sepia".into(), "#875Fb1".into());
        l.preferences.appearance.colors.insert(
            "obsidian".into(),
            BTreeMap::from([
                (ColorRole::Background, "#0a001B".into()),
                (ColorRole::Panels, "#120C20".into()),
                (ColorRole::Sidebar, "#111222".into()),
                (ColorRole::Player, "#223344".into()),
                (ColorRole::Text, "#FFFBDD".into()),
                (ColorRole::Secondary, "#CCCFFF".into()),
            ]),
        );
        let restored = parse(&export(l.clone(), ExportKind::Backup).unwrap()).unwrap();
        let p = restored.preferences;
        assert_eq!(p.volume, 0.4);
        assert!(p.appearance.high_contrast);
        assert!(matches!(p.appearance.text_size, TextSize::Larger));
        assert_eq!(p.appearance.accents["sepia"], "#875Fb1");
        assert_eq!(p.appearance.colors, l.preferences.appearance.colors);
        let legacy: Appearance =
            serde_json::from_str(r##"{"accents":{"light":"#235678"}}"##).unwrap();
        assert!(legacy.colors.is_empty());
        assert_eq!(legacy.accents["light"], "#235678");
        assert!(serde_json::from_str::<Appearance>(
            r##"{"colors":{"light":{"unknown":"#123456"}}}"##
        )
        .is_err());
        for (theme, color) in [
            ("light", "red"),
            ("sepia", "#333333;"),
            ("obsidian", "#abczzx"),
            ("unknown", "#467892"),
        ] {
            l.preferences
                .appearance
                .accents
                .insert(theme.to_owned(), color.to_owned());
            assert!(validate_preferences(&l.preferences).is_err());
            assert!(parse(&export(l.clone(), ExportKind::Backup).unwrap()).is_err());
            l.preferences.appearance.accents.remove(theme);
            let mut invalid = l.clone();
            invalid
                .preferences
                .appearance
                .colors
                .entry(theme.into())
                .or_default()
                .insert(ColorRole::Text, color.into());
            assert!(validate_preferences(&invalid.preferences).is_err());
            assert!(parse(&export(invalid, ExportKind::Backup).unwrap()).is_err());
        }
    }

    #[test]
    fn incomplete_backup_cannot_silently_replace_a_library() {
        let library = Library {
            version: 2,
            ..Default::default()
        };
        let mut backup: serde_json::Value =
            serde_json::from_slice(&export(library, ExportKind::Backup).unwrap()).unwrap();
        backup["library"].as_object_mut().unwrap().remove("shelves");
        assert!(parse(&serde_json::to_vec(&backup).unwrap()).is_err());
        assert!(parse(br#"{"format":"OpenShelf","library":{"version":2}}"#).is_err());
    }
}
