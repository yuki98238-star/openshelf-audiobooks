# OpenShelf validation

## OpenShelf 0.3.1 · 20 December 2026

### Fedora audio and theme tests

With Voice Clarity enabled alone, the previous Linux playback path could report progress while producing digital silence on the selected output. On the same Fedora installation, we measured the app’s output before and after the fix using the same streamed passage and audio device. The new path delivered a nonzero signal on first play and again after a pause. This measures output at the audio server. It does not establish what a listener heard.

The 0.3.1 release executable streamed a chapter of *Dracula* (version 2, dramatic reading) from the Internet Archive in a disposable profile with no downloaded MP3s. A dedicated virtual output produced a signal at the saved position, silence while paused and a signal after resuming and seeking. The roughly 17 MB chapter took about 40 seconds to start in this run. Network conditions affect this time.

The executable also passed the offline chapter transition check below. The test verified that Voice Clarity was still active after automatic advance, measured the signal, checked mute and unmute, and verified the saved position on close. A real 22.05 kHz mono MP3 decoded through the final packet and passed the seek checks. The new Linux path covers Voice Clarity on its own. Combinations with loudness leveling or silence shortening still use the Web Audio graph.

The native theme test exercised all six new color controls on an isolated library, including a light page with a dark sidebar, individual resets, invalid input, Escape, Enter, reset and undo, and a restart. Changing colors kept the same playing chapter. The largest text size passed the compact window layout check at 1040 × 700. The picker check uses events in the webview. System color dialogs and screen readers still need manual testing. All 23 JavaScript and 29 Rust library tests passed locally, including the optional recording test. Windows and Mac playback remain unverified.

### Release packages

The [desktop builds](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/50612467762) and the local Flatpak used [the same source revision](https://github.com/yuki98238-star/openshelf-audiobooks/commit/18fc48df3f24cffa3341c5b1f00f75877625563f). The [release check](../scripts/check-release.py) matched all six installers, the notices archive and `SHA256SUMS` against GitHub’s file names, sizes, upload states and SHA-256 digests.

- **RPM and DEB.** The [Fedora 44 and Debian 13 checks](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/50613527210) verified the package hashes and installed each package in a clean container. Both passed desktop entry, dependency and GStreamer checks.
- **Linux playback and appearance.** On Fedora 45, the executables extracted from the RPM, DEB and AppImage each passed the offline Voice Clarity test, automatic chapter advance, mute, unmute and saved position checks. Each also passed the theme test, including restart and compact layouts. The DEB theme test passed on rerun after a WebDriver connection reset. The AppImage ran under XWayland in extraction mode and included the MP3 decoder and WAV parser.
- **Flatpak.** Installed the bundle in a temporary user repository with GNOME Platform 50. The app saved a custom background and delivered a nonzero audio signal from a downloaded chapter with Voice Clarity enabled.
- **Windows x64.** A [Windows runner](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/50613650510) installed the NSIS package, verified that the OpenShelf window responded and closed it cleanly. The installer and installed executable matched the SHA-256 digests from local inspection.
- **macOS.** An [Intel Mac runner](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/50613591029) verified the DMG and the app’s ad hoc signature. AppKit confirmed the application finished launching. The disk image matched the local SHA-256 digest. Apple’s `lipo` and LLVM both found Intel and Apple silicon code. The bundle reports version 0.3.1 and a macOS 12 minimum. Apple silicon launch and Gatekeeper behavior after a browser download remain untested.

### Reproducing the Voice Clarity checks

The opt-in [Linux audio check](../tests/native_audio.py) needs the release executable, a separate session bus and a Tauri driver on port 4446. Give the driver and test identical disposable XDG directories under `test-results`. Use a test library in offline mode with autoplay on, volume above zero, leveling and silence shortening off, and a paused book with two consecutive downloaded chapters. Choose a second chapter that starts with speech. The test changes progress and preferences.

Create a temporary PulseAudio or PipeWire null sink with a unique name starting with `openshelf_qa_`. Set `PULSE_SINK` to that name **before** starting the driver. Run `python3 tests/native_audio.py` in the same environment, then unload the temporary sink. The test uses `pactl` and `parec` to check the monitor of that sink. It verifies audio after automatic chapter advance, silence during mute, sound after unmute and the saved position on close. It cannot verify the sound at a physical speaker or headset.

The Rust suite includes a 22.05 kHz mono MPEG-2 seek test. To test a real MP3, set `OPENSHELF_TEST_MP3` to its absolute path and run `cargo test --manifest-path src-tauri/Cargo.toml --lib voice::tests::speech_survives_a_seek_into_a_recording -- --ignored`. Choose speech with a signal in each of the two-second windows starting at 0, 22 and 43 seconds.

For the installed Linux app, test a streamed chapter with Voice Clarity enabled by itself. Start from a saved position after a normal launch. Confirm the selected physical output, listen for narration, pause, seek, and resume. Check the app's own output stream separately from any other applications. A moving counter, a signal inside the filter, or a passing test on a virtual device alone cannot verify what the listener hears.

## OpenShelf 0.3.0 · 20 December 2026

These checks cover [OpenShelf 0.3.0](https://github.com/yuki98238-star/openshelf-audiobooks/releases/tag/v0.3.0). The [published 0.2.0 packages](#published-020-packages) have a separate test record below.

### Fedora 45 KDE Plasma

The release executable ran under WebKitGTK with disposable XDG directories and a private session bus. The driver exercised the real desktop window, Rust commands and HTML audio element. Control activation and key events were scripted.

- **Catalog and offline playback.** A fresh profile found *The Art of War*, streamed audio and downloaded only the first chapter. The offline player advanced using that local MP3. [Comparing recordings](images/desktop-editions.png) for *Pride and Prejudice* returned six matching editions, including solo, collaborative and dramatic readings.
- **Audio and desktop controls.** A temporary PulseAudio sink isolated the test app. Its monitor showed silence while muted and a nonzero signal after unmuting, including after a long pause and enabling voice clarity, leveling and silence shortening. MPRIS exposed the title, author and artwork reference and accepted a pause command. These were signal and transport checks. Sound quality, exact transition gaps and lock-screen presentation still need human evaluation.
- **Listening and organization.** Tested resuming a version 1 profile, seeking across chapters, stopping at the chapter boundary, adding and removing a queued book, creating a shelf, marking a book finished and resetting progress. A bookmark made with **B** kept its tags and timestamp, displayed HTML-like note text literally and jumped back to the passage. Closing the window saved the paused position in schema 2 and exited the process.
- **Layout and navigation.** Checked the three themes, compact and expanded layouts at 1040 × 700 and 1440 × 920, navigation history and the chapter panel. A separate stress profile with 501 library entries and 300 chapters reached the last entry in grid, list and chapter views. Scrolling preserved focus on a book button. Only 30 book cards and 13 chapter rows were mounted in the initial sample. Frame rate was not benchmarked.

### Appearance

The [native theme test](../tests/native_appearance.py) opens the customization section from the title bar during muted offline playback, confirms the clock advances on the same source, changes each theme’s accent, checks invalid input, resets and undoes changes, then closes and reopens the application. The largest font passed layout checks at 1040 × 700. The color tests exercise 216 points on an RGB grid and six preset colors against six surfaces in all three themes at both contrast levels. The picker test sends input and change events to the native webview. It does not operate each system’s color dialog.

A separate test sent 21 consecutive changes across all three themes. A restart preserved the final colors, size and contrast. Comparing the library before and after showed no changes to saved books, progress, bookmarks, shelves, queue or listening preferences.

### Automated checks and limits

Rustfmt, Linux Cargo check, Clippy with warnings denied, 24 Rust tests, Prettier, 14 JavaScript tests and the Vite and Linux release builds passed. The tests cover two-second search spacing, HTTP 429 recovery, protected range requests, partial transfer restart, repeated upgrades from distinct version 1 snapshots, backup validation, Markdown and JSON note exports, listening rules and text contrast across themes. Contrast token checks alone cannot establish WCAG conformance. Screen readers, global shortcut registration, tray behavior, notifications and native backup dialogs still need interactive checks.

Live audio testing was limited to Fedora. The Windows and macOS checks run on hosted machines and do not verify playback.

The optional `tests/native_ui.py` regression check requires the Linux release binary, a separate session bus and a Tauri driver on port 4446. Give both the driver and the test the same isolated XDG directories. Set `XDG_DATA_HOME` to a disposable directory under `test-results`, such as `test-results/qa/data`, using its absolute path. Populate `org.folio.audiobooks` there with a paused book, a completed download and cached recommendations with local artwork paths in the test profile. The test changes preferences, progress and notes. Never point it at an active library.

### Fedora packaging and display scaling

- **Fedora AppImage.** A local Fedora build ran in extraction mode under XWayland. At 145% display scaling the smallest 1040 × 700 window exposed only 717 × 482 CSS pixels. The revised layout kept Close, Settings and Play reachable at the largest text size. The theme test checked every sidebar page and Now Playing for horizontal overflow. WebDriver keyboard actions verified Escape to cancel a color preview, Enter to save, Tab for visible focus and Space to change size and contrast without starting playback.
- **Flatpak.** Installed the bundle in a temporary user repository, checked its shared libraries and launched it under GNOME Platform 50 with a disposable data directory. Saved the Lagoon accent, streamed *The Art of War*, measured nonzero audio on a temporary sink and downloaded one 4,055,167-byte chapter. Reopening in offline mode restored the color and played the downloaded chapter.

### Release packages

Before and after publication, [the release check](../scripts/check-release.py) compared all six installers, the notices archive and `SHA256SUMS` with GitHub’s reported file names, upload states, sizes and SHA-256 digests. All eight matched.

The [desktop build](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/50596768889) and the Fedora Flatpak use [the same revision](https://github.com/yuki98238-star/openshelf-audiobooks/commit/80aa3fa25849907124365d4fa9d8e0bebc6303f3). All three builds passed 14 JavaScript tests. Linux and macOS each passed 24 Rust tests. Windows passed 23, with one Unix-only symlink test excluded.

- **Linux.** The [Fedora 44 and Debian 13 checks](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/50597613699) verified each draft package against its expected SHA-256 digest. DNF and APT installed them in clean containers. Desktop entries, shared libraries, MP3 decoding, playback, audio conversion and automatic sink plugins passed inspection. The executables extracted from the RPM, DEB and Ubuntu-built AppImage each passed the native appearance test on Fedora 45, including offline playback and a restart. The public AppImage was tested in extraction mode.
- **Windows x64.** A [fresh Windows runner](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/50597531292) installed the NSIS package, opened a responsive OpenShelf window and confirmed a clean exit. The installer and installed executable matched the hashes from local inspection.
- **macOS.** A [fresh Intel Mac runner](https://github.com/yuki98238-star/openshelf-audiobooks/actions/runs/50597781920) verified the disk image, copied out the application, checked its ad hoc signature and confirmed through AppKit that it finished launching. The DMG hash matched the release copy. Apple’s `lipo` and LLVM both found Intel and Apple silicon code. The app reports version 0.3.0 and macOS 12.0 as the minimum. Apple silicon launch and Gatekeeper behavior after downloading in a browser remain untested.

## Published 0.2.0 packages

These checks ran on 15 December 2026. The [0.2.0 download page](https://github.com/yuki98238-star/openshelf-audiobooks/releases/tag/v0.2.0) includes SHA-256 digests for the distributed packages. Linux audio tests used muted playback and checked the media clock. They do not establish audible output or screen reader compatibility.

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
