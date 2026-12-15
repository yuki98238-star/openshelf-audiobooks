#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
fn main() {
    #[cfg(target_os = "linux")]
    configure_linux_graphics();
    openshelf_audiobooks_lib::run();
}

#[cfg(target_os = "linux")]
fn configure_linux_graphics() {
    // Apply the documented NVIDIA/Wayland explicit-sync fix before any threads
    // or GTK objects exist. Respect explicit driver overrides.
    // https://v2.tauri.app/develop/debug/linux-graphics/
    let wayland = std::env::var_os("WAYLAND_DISPLAY").is_some();
    let nvidia = std::fs::read_dir("/sys/class/drm")
        .ok()
        .is_some_and(|entries| {
            entries.filter_map(std::result::Result::ok).any(|entry| {
                entry.file_name().to_string_lossy().starts_with("card")
                    && std::fs::read_to_string(entry.path().join("device/vendor"))
                        .is_ok_and(|vendor| vendor.trim() == "0x10de")
            })
        });
    // The WebKit renderer can still exhaust sync_file descriptors with the
    // NVIDIA Wayland driver. Mirror the per-app launcher on Fedora systems
    // that have the complete Mesa software path installed.
    let mesa = "/usr/share/glvnd/egl_vendor.d/50_mesa.json";
    if wayland
        && nvidia
        && std::env::var_os("__EGL_VENDOR_LIBRARY_FILENAMES").is_none()
        && [
            mesa,
            "/usr/lib64/libEGL_mesa.so.0",
            "/usr/lib64/dri/swrast_dri.so",
        ]
        .iter()
        .all(|path| std::path::Path::new(path).is_file())
    {
        std::env::set_var("__EGL_VENDOR_LIBRARY_FILENAMES", mesa);
        if std::env::var_os("LIBGL_ALWAYS_SOFTWARE").is_none() {
            std::env::set_var("LIBGL_ALWAYS_SOFTWARE", "1");
        }
    }
    if wayland && nvidia && std::env::var_os("__NV_DISABLE_EXPLICIT_SYNC").is_none() {
        std::env::set_var("__NV_DISABLE_EXPLICIT_SYNC", "1");
    }
}
