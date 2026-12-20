fn main() {
    let mut attributes = tauri_build::Attributes::new();
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows")
        && std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc")
    {
        // Tauri links its manifest to binaries only. The library test executable
        // also imports TaskDialogIndirect through the native dialog plugin.
        // Embed the same dependency once in every MSVC executable (tauri#11028).
        attributes = attributes
            .windows_attributes(tauri_build::WindowsAttributes::new_without_app_manifest());
        println!("cargo:rustc-link-arg=/MANIFEST:EMBED");
        println!("cargo:rustc-link-arg=/MANIFESTDEPENDENCY:type='win32' name='Microsoft.Windows.Common-Controls' version='6.0.0.0' processorArchitecture='*' publicKeyToken='6595b64144ccf1df' language='*'");
    }
    tauri_build::try_build(
        attributes.app_manifest(tauri_build::AppManifest::new().commands(&[
            "get_editions",
            "pause_download",
            "set_collections",
            "reset_progress",
            "storage_info",
            "choose_directory",
            "export_data",
            "import_backup",
            "media_status",
            "configure_keys",
            "minimize_to_tray",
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
        ])),
    )
    .expect("Tauri configuration is invalid");
}
