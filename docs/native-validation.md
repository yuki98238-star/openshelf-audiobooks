# OpenShelf Audiobooks 0.2.0

Validated on Fedora KDE Wayland with a native WebKitGTK window on 15 December 2026. The startup path retains the per-app Mesa software-rendering workaround when using NVIDIA on this machine.

## Native behavior

- The release opened a private copy of an existing library. The main screen displayed its current chapter and saved time with the audio element unloaded. The chapter panel highlighted the matching track. Navigation, the compact layout at 1040 × 700 and the standard 1440 × 920 layout were exercised with WebKitWebDriver.
- With offline mode enabled, a downloaded chapter advanced while muted. Closing via the title bar terminated the process and saved the observed playback position to within 0.15 seconds.
- Additional development-window checks covered first launch, online catalog search, remote MP3 playback, a backward seek, bookmarking, playback speed, the sleep timer control, saved book changes and restoring playback state after closing. These tests used native IPC and DOM activation. They did not measure acoustic output or the full timer interval.
- The user-local Linux installation was updated in place, preserving its existing launcher. Its running executable matched the release digest. Saved titles, cover files, bookmarks, playback positions, settings and completed download records were checked after launch. Windows, macOS and system-wide RPM installation were not tested.

## Checks

All 11 Rust tests and five JavaScript tests passed. Rustfmt, Clippy with warnings denied, Prettier and the production Vite build passed.

The optional `tests/native_ui.py` smoke test needs the Linux release binary, a separate session bus, a Tauri driver on port 4446 and isolated XDG directories. It expects a populated copy under `test-results/qa/data/org.folio.audiobooks` with artwork paths adjusted to that copy. It changes preferences and progress in the copy. Avoid running it against a live profile.
