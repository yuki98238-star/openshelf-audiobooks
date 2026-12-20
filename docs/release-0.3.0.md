# OpenShelf Audiobooks 0.3.0

**Make OpenShelf easier to see and control.** Open **Settings → Theme customization** to adjust text size, switch between serif and sans serif headings, increase contrast, simplify backgrounds or reduce motion. Choose a different accent for each theme with a swatch, a color picker or a six-digit hex value. Changes appear immediately and stay on your device.

## What changed for listeners

- **Find the reading you prefer.** Compare available solo, multi-reader and dramatic versions of the same work, with running times and reader credits when available.
- **Pick up where you left off.** Smart rewind, adjustable skips, a whole-book timeline, per-book speeds and an end-of-chapter sleep timer make it easier to return to a passage.
- **Keep a personal library.** Build shelves, queue books, search your notes and export bookmarked passages to Markdown or JSON.
- **Take only the chapters you need.** Pause and resume downloads, check disk usage and remove audio without losing your notes or progress.
- **Control playback from your desktop.** Customize shortcuts, use media controls and opt into tray mode or download notifications where supported.

## Before upgrading

Close OpenShelf and keep a copy of the data directory shown in Settings. Use the same package type as before. Flatpak uses its own library. On the first upgrade from 0.2.0, OpenShelf saves the original library as `library.pre-v2.json` and upgrades in place. Downloaded recordings stay where they are. The older app requires the version 1 library to reopen. Portable JSON backups include reading data and appearance preferences. Copy audio separately.

[See the screenshots](https://github.com/yuki98238-star/openshelf-audiobooks#screenshots) · [Data and recovery](https://github.com/yuki98238-star/openshelf-audiobooks/blob/main/docs/desktop-upgrade.md) · [Verify a download](https://github.com/yuki98238-star/openshelf-audiobooks/blob/main/docs/packaging.md#verify-a-download)

**Testing and distribution.** Live testing was limited to Fedora Linux. I don’t have a Windows PC or a Mac. Audio playback on Windows and macOS is untested and unverified. Linux and Windows packages are unsigned. The universal Mac app is ad hoc signed and has not been notarized.

OpenShelf is free and open source. LibriVox volunteers record the audiobooks, and the Internet Archive hosts the recordings. Availability and reader credits depend on the catalog.
