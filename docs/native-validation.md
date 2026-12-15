# OpenShelf 0.2.0 validation

These checks ran on 15 December 2026. The [download page](https://github.com/yuki98238-star/openshelf-audiobooks/releases/latest) includes SHA-256 digests for the distributed packages. Linux audio tests used muted playback and checked the media clock. They do not establish audible output or screen reader compatibility.

## Linux

- **Fedora 44 and Debian 13**. The [installation checks](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/49565926098) verified the downloaded RPM and DEB digests before using DNF and APT in clean containers. Both package managers resolved the dependencies. The checks validated the installed desktop entry, dynamic linkage, MP3 decoder, player, audio conversion and automatic audio output plugins.
- **Fedora 45 KDE Plasma**. The executable from the RPM opened the test library and restored the paused book without preloading the audio. Downloading the test book completed all seven tracks. Using the executable from the DEB on the same machine in offline mode, the player advanced through a local chapter, sought to a later position and closed. The README screenshots show this isolated library.
- **Flatpak**. The single-file bundle exported and imported successfully, then installed in a temporary user installation. Under GNOME Platform 50, the app opened, fetched the catalog and covers, streamed a chapter, sought to a later timestamp and closed. The installed binary digest matched the packaged binary.
- **AppImage**. A Fedora host build succeeded after addressing the multilib and GStreamer layouts. The public build starts from the [Ubuntu 24.04 package](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/49563681998) and uses the [host Wayland libraries](../scripts/finish-appimage.sh). It opened on Fedora, loaded catalog records and artwork, streamed MP3 audio, sought and closed. The test used extraction mode because FUSE mounting was unavailable in the test environment.
- **Interaction**. Additional native WebKitGTK checks covered navigation, chapter selection, a 1040 × 700 layout, a 1440 × 920 layout, seeking, bookmarking, playback speed, changing the sleep timer, saved books, and playback restoration after closing. The full sleep interval was not measured. The driver used DOM activation for controls.

## Windows

The [x64 NSIS installer](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/49563168066/job/152608173542) was checked with 7-Zip. Its payload is an AMD64 GUI executable. A [fresh Windows runner](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/49566894761) installed it, opened a responsive OpenShelf Audiobooks window, requested close and confirmed a successful exit. Installer and installed executable hashes matched the separately inspected files. Playback was not tested on Windows.

## macOS

The [Mac build](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/49569641378) produced a universal DMG. The disk image passed `hdiutil verify`. The app passed strict ad hoc signature verification. Both Apple’s `lipo` and a separate inspection with LLVM found x86-64 and arm64 code. The app’s property list reports OpenShelf Audiobooks 0.2.0, with macOS 12.0 as the minimum system version.

A [fresh Intel Mac runner](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/49572678266) verified the DMG digest, copied the application out of the mounted disk image, and confirmed through AppKit that OpenShelf finished launching. The application was not tested on Apple silicon hardware. Mac playback and the Gatekeeper experience after a browser download were not tested.

## Source checks

All 11 Rust tests and five JavaScript tests passed. Rustfmt, Clippy with warnings denied, Prettier and the production Vite build passed. See [contributing](../CONTRIBUTING.md) for commands.

The optional `tests/native_ui.py` test needs the Linux release binary, a separate session bus, a Tauri driver on port 4446 and isolated XDG directories. It expects a disposable library under `test-results/qa/data/org.folio.audiobooks` containing a book in progress, a completed download and local artwork paths for the test profile. It changes preferences and progress. Never point it at an active library.
