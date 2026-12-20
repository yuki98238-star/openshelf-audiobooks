use crate::{
    commands::services,
    error::{AppError, Result},
    models::Preferences,
    AppState,
};
use souvlaki::{
    MediaControlEvent as Event, MediaControls, MediaMetadata, MediaPlayback, MediaPosition,
    PlatformConfig, SeekDirection,
};
use std::{cell::RefCell, collections::BTreeSet, time::Duration};
use tauri::{menu::MenuBuilder, tray::TrayIconBuilder, AppHandle, Emitter, Manager, State};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutState};
use tauri_plugin_notification::NotificationExt;

// Keep non-Send Cocoa/COM objects on the window's main thread.
thread_local! {
    static SESSION:RefCell<Option<MediaControls>>=const {RefCell::new(None)};
}
fn desktop_error(_: impl std::fmt::Debug) -> AppError {
    AppError::new(
        "desktop",
        "This desktop feature is unavailable. Check system permissions and shortcut conflicts.",
    )
}
fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}
fn emit(app: &AppHandle, name: &str, value: Option<f64>) {
    let _ = app.emit_to("main", "media-action", (name, value));
}
fn handle(app: &AppHandle, event: Event) {
    match event {
        Event::Play => emit(app, "play", None),
        Event::Pause | Event::Stop => emit(app, "pause", None),
        Event::Next => emit(app, "next", None),
        Event::Previous => emit(app, "previous", None),
        Event::Toggle => emit(app, "toggle", None),
        Event::Raise => show(app),
        Event::Quit => {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.close();
            }
        }
        Event::Seek(direction) => emit(
            app,
            if direction == SeekDirection::Backward {
                "back"
            } else {
                "forward"
            },
            None,
        ),
        Event::SeekBy(direction, time) => emit(
            app,
            "seek",
            Some(
                time.as_secs_f64()
                    * if direction == SeekDirection::Backward {
                        -1.
                    } else {
                        1.
                    },
            ),
        ),
        Event::SetPosition(pos) => emit(app, "position", Some(pos.0.as_secs_f64())),
        Event::SetVolume(v) if v.is_finite() => emit(app, "volume", Some(v.clamp(0., 1.))),
        _ => (),
    }
}
fn attach(app: AppHandle) -> Result<MediaControls> {
    #[cfg(windows)]
    let hwnd = Some(
        app.get_webview_window("main")
            .ok_or_else(|| desktop_error(()))?
            .hwnd()
            .map_err(desktop_error)?
            .0
            .cast(),
    );
    #[cfg(not(windows))]
    let hwnd = None;
    let mut controls = MediaControls::new(PlatformConfig {
        dbus_name: "OpenShelf",
        display_name: "OpenShelf Audiobooks",
        hwnd,
    })
    .map_err(desktop_error)?;
    controls
        .attach(move |event| handle(&app, event))
        .map_err(desktop_error)?;
    Ok(controls)
}
#[tauri::command]
pub async fn media_status(
    app: AppHandle,
    state: State<'_, AppState>,
    id: String,
    track: usize,
    position: f64,
    playing: bool,
    volume: f64,
) -> Result<()> {
    let s = services(&state).await?;
    let book = s.storage.book(&id).await?;
    let chapter = book
        .tracks
        .get(track)
        .ok_or_else(|| AppError::invalid("Invalid chapter."))?;
    let title = chapter.title.clone();
    let duration = Duration::try_from_secs_f64(chapter.duration.clamp(0., 1e8)).ok();
    let cover = if let Some(path) = book.cover_path.as_ref() {
        match (
            tokio::fs::canonicalize(path).await,
            tokio::fs::canonicalize(s.storage.root.join("covers")).await,
        ) {
            (Ok(path), Ok(root)) if path.parent() == Some(root.as_path()) => {
                #[cfg(windows)]
                {
                    Some(format!(
                        "file://{}",
                        path.to_string_lossy().trim_start_matches(r"\\?\")
                    ))
                }
                #[cfg(not(windows))]
                {
                    url::Url::from_file_path(path).ok().map(String::from)
                }
            }
            _ => None,
        }
    } else {
        None
    };
    let progress = Some(MediaPosition(
        Duration::try_from_secs_f64(position.clamp(0., 1e8)).map_err(desktop_error)?,
    ));
    let handle = app.clone();
    let (tx, rx) = tokio::sync::oneshot::channel();
    app.run_on_main_thread(move || {
        let result = SESSION.with(|cell| -> Result<()> {
            let mut session = cell.borrow_mut();
            if session.is_none() {
                *session = Some(attach(handle)?);
            }
            let controls = session.as_mut().ok_or_else(|| desktop_error(()))?;
            let mut metadata = MediaMetadata {
                title: Some(&title),
                album: Some(&book.title),
                artist: Some(&book.author),
                cover_url: cover.as_deref(),
                duration,
            };
            if controls.set_metadata(metadata.clone()).is_err() {
                metadata.cover_url = None;
                controls.set_metadata(metadata).map_err(desktop_error)?;
            }
            #[cfg(target_os = "linux")]
            controls
                .set_volume(volume.clamp(0., 1.))
                .map_err(desktop_error)?;
            #[cfg(not(target_os = "linux"))]
            let _ = volume;
            controls
                .set_playback(if playing {
                    MediaPlayback::Playing { progress }
                } else {
                    MediaPlayback::Paused { progress }
                })
                .map_err(desktop_error)
        });
        let _ = tx.send(result);
    })
    .map_err(desktop_error)?;
    rx.await.map_err(desktop_error)?
}
pub fn bindings(p: &Preferences) -> Result<Vec<(&'static str, Shortcut)>> {
    const ACTIONS: [(&str, &str); 8] = [
        ("toggle", "Space"),
        ("back", "ArrowLeft"),
        ("forward", "ArrowRight"),
        ("previous", "Shift+ArrowLeft"),
        ("next", "Shift+ArrowRight"),
        ("up", "ArrowUp"),
        ("down", "ArrowDown"),
        ("bookmark", "KeyB"),
    ];
    if p.shortcuts
        .keys()
        .any(|key| !ACTIONS.iter().any(|(name, _)| name == key))
    {
        return Err(AppError::invalid("Unknown shortcut action."));
    }
    let mut seen = BTreeSet::new();
    let mut result = vec![];
    for (action, default) in ACTIONS {
        let key = p
            .shortcuts
            .get(action)
            .map(String::as_str)
            .unwrap_or(default);
        let code = key.strip_prefix("Shift+").unwrap_or(key);
        if !(matches!(
            code,
            "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Space"
        ) || code.len() == 4
            && code.starts_with("Key")
            && code.as_bytes()[3].is_ascii_uppercase())
        {
            return Err(AppError::invalid("Choose a letter, Space or an arrow key."));
        }
        let shortcut = format!("Ctrl+Alt+{key}")
            .parse::<Shortcut>()
            .map_err(desktop_error)?;
        if !seen.insert(shortcut.id()) {
            return Err(AppError::invalid(
                "Choose a different shortcut for each action.",
            ));
        }
        result.push((action, shortcut));
    }
    Ok(result)
}
#[tauri::command]
pub async fn configure_keys(app: AppHandle, state: State<'_, AppState>) -> Result<()> {
    let prefs = services(&state)
        .await?
        .storage
        .library
        .lock()
        .await
        .preferences
        .clone();
    #[cfg(target_os = "linux")]
    if std::env::var_os("WAYLAND_DISPLAY").is_some() {
        return portal_keys(app, prefs).await;
    }
    let keys = app.global_shortcut();
    keys.unregister_all().map_err(desktop_error)?;
    if prefs.global_keys {
        for (action, shortcut) in bindings(&prefs)? {
            if let Err(e) = keys.on_shortcut(shortcut, move |app, _, event| {
                if event.state == ShortcutState::Pressed {
                    emit(app, action, None)
                }
            }) {
                let _ = keys.unregister_all();
                return Err(desktop_error(e));
            }
        }
    }
    Ok(())
}
#[cfg(target_os = "linux")]
async fn check_tray() -> Result<()> {
    // libappindicator loads at runtime. Some minimal desktops and sandbox
    // runtimes have neither an indicator library nor a visible tray host.
    let unavailable = || {
        AppError::new(
            "desktop",
            "No system tray is available. Minimizing to the taskbar.",
        )
    };
    let session = ashpd::zbus::Connection::session()
        .await
        .map_err(|_| unavailable())?;
    let watcher = ashpd::zbus::Proxy::new(
        &session,
        "org.kde.StatusNotifierWatcher",
        "/StatusNotifierWatcher",
        "org.kde.StatusNotifierWatcher",
    )
    .await
    .map_err(|_| unavailable())?;
    let available = tokio::time::timeout(
        Duration::from_secs(2),
        watcher.get_property::<bool>("IsStatusNotifierHostRegistered"),
    )
    .await;
    if !matches!(available, Ok(Ok(true))) {
        return Err(unavailable());
    }
    let mut dirs: Vec<std::path::PathBuf> = vec![
        "/usr/lib64".into(),
        "/usr/lib".into(),
        "/usr/lib/x86_64-linux-gnu".into(),
        "/usr/lib/aarch64-linux-gnu".into(),
        "/app/lib".into(),
    ];
    if let Some(paths) = std::env::var_os("LD_LIBRARY_PATH") {
        dirs.extend(std::env::split_paths(&paths));
    }
    for dir in dirs {
        for name in ["libayatana-appindicator3.so.1", "libappindicator3.so.1"] {
            if tokio::fs::try_exists(dir.join(name)).await.unwrap_or(false) {
                return Ok(());
            }
        }
    }
    Err(unavailable())
}
#[tauri::command]
pub async fn minimize_to_tray(app: AppHandle) -> Result<()> {
    #[cfg(target_os = "linux")]
    check_tray().await?;
    if app.tray_by_id("openshelf").is_none() {
        let menu = MenuBuilder::new(&app)
            .text("show", "Show OpenShelf")
            .text("toggle", "Play / Pause")
            .separator()
            .text("exit", "Quit OpenShelf")
            .build()
            .map_err(desktop_error)?;
        let icon = app
            .default_window_icon()
            .ok_or_else(|| desktop_error(()))?
            .clone();
        TrayIconBuilder::with_id("openshelf")
            .icon(icon)
            .tooltip("OpenShelf Audiobooks")
            .menu(&menu)
            .on_menu_event(|app, event| match event.id().as_ref() {
                "show" => show(app),
                "toggle" => emit(app, "toggle", None),
                "exit" => {
                    if let Some(w) = app.get_webview_window("main") {
                        let _ = w.close();
                    }
                }
                _ => (),
            })
            .build(&app)
            .map_err(desktop_error)?;
    }
    app.get_webview_window("main")
        .ok_or_else(|| desktop_error(()))?
        .hide()
        .map_err(desktop_error)
}
pub fn notify(app: AppHandle, title: String) {
    tauri::async_runtime::spawn_blocking(move || {
        if app
            .notification()
            .builder()
            .title("Download complete")
            .body(title)
            .show()
            .is_err()
        {
            emit(&app, "notificationError", None);
        }
    });
}

#[cfg(target_os = "linux")]
async fn portal_keys(app: AppHandle, prefs: Preferences) -> Result<()> {
    use ashpd::desktop::global_shortcuts::{GlobalShortcuts, NewShortcut};
    use futures_util::StreamExt;
    use tauri_plugin_global_shortcut::Modifiers;
    use tokio::sync::Mutex;
    use tokio_util::sync::CancellationToken;
    static ACTIVE: Mutex<Option<CancellationToken>> = Mutex::const_new(None);
    let mut active = ACTIVE.lock().await;
    if let Some(token) = active.take() {
        token.cancel();
    }
    if !prefs.global_keys {
        return Ok(());
    }
    let shortcuts = bindings(&prefs)?
        .into_iter()
        .map(|(action, shortcut)| {
            let name = shortcut.key.to_string();
            let key = if name == "Space" {
                "space"
            } else {
                name.trim_start_matches("Key").trim_start_matches("Arrow")
            };
            let shift = if shortcut.mods.contains(Modifiers::SHIFT) {
                "SHIFT+"
            } else {
                ""
            };
            let trigger = format!("CTRL+ALT+{shift}{key}");
            NewShortcut::new(action, format!("OpenShelf · {action}"))
                .preferred_trigger(trigger.as_str())
        })
        .collect::<Vec<_>>();
    let portal = GlobalShortcuts::new().await.map_err(desktop_error)?;
    let session = portal.create_session().await.map_err(desktop_error)?;
    let path = serde_json::to_value(&session)?;
    let binding = async {
        let result = portal
            .bind_shortcuts(&session, &shortcuts, None)
            .await
            .map_err(desktop_error)?
            .response()
            .map_err(desktop_error)?;
        if result.shortcuts().is_empty() {
            return Err(desktop_error(()));
        }
        portal.receive_activated().await.map_err(desktop_error)
    }
    .await;
    let mut stream = match binding {
        Ok(stream) => stream,
        Err(error) => {
            let _ = session.close().await;
            return Err(error);
        }
    };
    let token = CancellationToken::new();
    *active = Some(token.clone());
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::select! {
                _=token.cancelled()=>break,
                event=stream.next()=>match event{
                    Some(e) if path==e.session_handle().as_str()=>emit(&app,e.shortcut_id(),None),
                    Some(_)=>continue, None=>break,
                }
            }
        }
        let _ = session.close().await;
    });
    Ok(())
}
