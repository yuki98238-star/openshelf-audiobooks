# OpenShelf validation

## OpenShelf 0.3.0 · 20 December 2026

These are the local checks for 0.3.0. The [published 0.2.0 packages](#published-020-packages) have a separate test record below.

### Fedora 45 KDE Plasma

The release executable ran under WebKitGTK with disposable XDG directories and a private session bus. The driver exercised the real desktop window, Rust commands and HTML audio element. Control activation and key events were scripted.

- **Catalog and offline playback.** A fresh profile found *The Art of War*, streamed audio and downloaded only the first chapter. The offline player advanced using that local MP3. [Comparing recordings](images/desktop-editions.png) for *Pride and Prejudice* returned six matching editions, including solo, collaborative and dramatic readings.
- **Audio and desktop controls.** A temporary PulseAudio sink isolated the test app. Its monitor showed silence while muted and a nonzero signal after unmuting, including after a long pause and enabling voice clarity, leveling and silence shortening. MPRIS exposed the title, author and artwork reference and accepted a pause command. These were signal and transport checks. Sound quality, exact transition gaps and lock-screen presentation still need human evaluation.
- **Listening and organization.** Tested resuming a version 1 profile, seeking across chapters, stopping at the chapter boundary, adding and removing a queued book, creating a shelf, marking a book finished and resetting progress. A bookmark made with **B** kept its tags and timestamp, displayed HTML-like note text literally and jumped back to the passage. Closing the window saved the paused position in schema 2 and exited the process.
- **Layout and navigation.** Checked the three themes, compact and expanded layouts at 1040 × 700 and 1440 × 920, navigation history and the chapter panel. A separate stress profile with 501 library entries and 300 chapters reached the last entry in grid, list and chapter views. Scrolling preserved focus on a book button. Only 30 book cards and 13 chapter rows were mounted in the initial sample. Frame rate was not benchmarked.

### Appearance

The [native theme test](../tests/native_appearance.py) opens the customization section from the title bar during muted offline playback, confirms the clock advances on the same source, changes each theme’s accent, checks invalid input, resets and undoes changes, then closes and reopens the application. The largest font passed layout checks at 1040 × 700. The color tests exercise 216 points on an RGB grid and six preset colors against six surfaces in all three themes at both contrast levels. The picker test sends input and change events to the native webview. It does not operate each system’s color dialog.

### Automated checks and limits

Rustfmt, Linux Cargo check, Clippy with warnings denied, 24 Rust tests, Prettier, 14 JavaScript tests and the Vite and Linux release builds passed. The tests cover two-second search spacing, HTTP 429 recovery, protected range requests, partial transfer restart, repeated upgrades from distinct version 1 snapshots, backup validation, Markdown and JSON note exports, listening rules and text contrast across themes. Contrast token checks alone cannot establish WCAG conformance. Screen readers, global shortcut registration, tray behavior, notifications and native backup dialogs still need interactive checks.

The Rust code passed a cross-target Cargo check for Windows x64 MSVC. The Fedora host did not link or launch a Windows or macOS build. Live audio was tested only on Fedora.

The optional `tests/native_ui.py` regression check requires the Linux release binary, a separate session bus and a Tauri driver on port 4446. Give both the driver and the test the same isolated XDG directories. Set `XDG_DATA_HOME` to a disposable directory under `test-results`, such as `test-results/qa/data`, using its absolute path. Populate `org.folio.audiobooks` there with a paused book, a completed download and cached recommendations with local artwork paths in the test profile. The test changes preferences, progress and notes. Never point it at an active library.

## Published 0.2.0 packages

These checks ran on 15 December 2026. The [download page](https://github.com/yuki98238-star/openshelf-audiobooks/releases/latest) includes SHA-256 digests for the distributed packages. Linux audio tests used muted playback and checked the media clock. They do not establish audible output or screen reader compatibility.

### Linux

- **Fedora 44 and Debian 13**. The [installation checks](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/49565926098) verified the downloaded RPM and DEB digests before using DNF and APT in clean containers. Both package managers resolved the dependencies. The checks validated the installed desktop entry, dynamic linkage, MP3 decoder, player, audio conversion and automatic audio output plugins.
- **Fedora 45 KDE Plasma**. The executable from the RPM opened the test library and restored the paused book without preloading the audio. Downloading the test book completed all seven tracks. Using the executable from the DEB on the same machine in offline mode, the player advanced through a local chapter, sought to a later position and closed. The README screenshots show this isolated library.
- **Flatpak**. The single-file bundle exported and imported successfully, then installed in a temporary user installation. Under GNOME Platform 50, the app opened, fetched the catalog and covers, streamed a chapter, sought to a later timestamp and closed. The installed binary digest matched the packaged binary.
- **AppImage**. A Fedora host build succeeded after addressing the multilib and GStreamer layouts. The public build starts from the [Ubuntu 24.04 package](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/49563681998) and uses the [host Wayland libraries](../scripts/finish-appimage.sh). It opened on Fedora, loaded catalog records and artwork, streamed MP3 audio, sought and closed. The test used extraction mode because FUSE mounting was unavailable in the test environment.
- **Interaction**. Additional native WebKitGTK checks covered navigation, chapter selection, a 1040 × 700 layout, a 1440 × 920 layout, seeking, bookmarking, playback speed, changing the sleep timer, saved books, and playback restoration after closing. The full sleep interval was not measured. The driver used DOM activation for controls.

### Windows

The [x64 NSIS installer](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/49563168066/job/152608173542) was checked with 7-Zip. Its payload is an AMD64 GUI executable. A [fresh Windows runner](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/49566894761) installed it, opened a responsive OpenShelf Audiobooks window, requested close and confirmed a successful exit. Installer and installed executable hashes matched the separately inspected files. Playback was not tested on Windows.

### macOS

The [Mac build](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/49569641378) produced a universal DMG. The disk image passed `hdiutil verify`. The app passed strict ad hoc signature verification. Both Apple’s `lipo` and a separate inspection with LLVM found x86-64 and arm64 code. The app’s property list reports OpenShelf Audiobooks 0.2.0, with macOS 12.0 as the minimum system version.

A [fresh Intel Mac runner](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/49572678266) verified the DMG digest, copied the application out of the mounted disk image, and confirmed through AppKit that OpenShelf finished launching. The application was not tested on Apple silicon hardware. Mac playback and the Gatekeeper experience after a browser download were not tested.

### Source checks

All 11 Rust tests and five JavaScript tests passed. Rustfmt, Clippy with warnings denied, Prettier and the production Vite build passed. See [contributing](../CONTRIBUTING.md) for commands.
