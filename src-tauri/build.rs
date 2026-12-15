fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "bootstrap",
            "search_catalog",
            "get_book",
            "get_cover",
            "save_book",
            "update_progress",
            "set_preferences",
            "start_download",
            "cancel_download",
            "delete_download",
            "get_downloads",
            "prepare_track",
            "edit_book",
            "set_cover",
            "set_bookmark",
            "remove_bookmark",
        ]),
    ))
    .expect("Tauri configuration is invalid");
}
