#![forbid(unsafe_code)]
pub mod archive;
pub mod catalog;
pub mod commands;
pub mod downloads;
pub mod error;
pub mod http_client;
pub mod librivox;
pub mod media_proxy;
pub mod models;
pub mod storage;
use std::sync::Arc;
use tauri::Manager;
use tokio::sync::{Mutex, RwLock};

pub struct Services {
    pub http: Arc<http_client::HttpClient>,
    pub storage: Arc<storage::Storage>,
    pub catalog: catalog::Catalog,
    pub downloads: Arc<downloads::DownloadManager>,
    pub search_cancel: Mutex<tokio_util::sync::CancellationToken>,
    pub media_token: String,
    pub media_origin: RwLock<String>,
}
impl Services {
    pub async fn open(root: std::path::PathBuf) -> error::Result<Arc<Self>> {
        let http = Arc::new(http_client::HttpClient::new()?);
        let storage = Arc::new(storage::Storage::open(root).await?);
        let downloads =
            Arc::new(downloads::DownloadManager::new(http.clone(), storage.clone()).await);
        let services = Arc::new(Self {
            catalog: catalog::Catalog::new(http.clone(), storage.clone()),
            http,
            storage,
            downloads,
            search_cancel: Mutex::new(tokio_util::sync::CancellationToken::new()),
            media_token: uuid::Uuid::new_v4().to_string(),
            media_origin: RwLock::new(String::new()),
        });
        *services.media_origin.write().await = media_proxy::start(services.clone()).await?;
        Ok(services)
    }
}
pub struct AppState {
    services: error::Result<Arc<Services>>,
}
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(any(target_os = "macos", windows, target_os = "linux"))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _, _| {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.show();
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }));
    builder
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let services = match app.path().app_local_data_dir() {
                Ok(root) => tauri::async_runtime::block_on(Services::open(root)),
                Err(_) => Err(error::AppError::new(
                    "storage",
                    "OpenShelf could not locate your application data folder.",
                )),
            };
            app.manage(AppState { services });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::bootstrap,
            commands::search_catalog,
            commands::get_book,
            commands::get_cover,
            commands::save_book,
            commands::update_progress,
            commands::set_preferences,
            commands::start_download,
            commands::cancel_download,
            commands::delete_download,
            commands::get_downloads,
            commands::prepare_track,
            commands::edit_book,
            commands::set_cover,
            commands::set_bookmark,
            commands::remove_bookmark
        ])
        .run(tauri::generate_context!())
        .expect("OpenShelf could not start its native window");
}
