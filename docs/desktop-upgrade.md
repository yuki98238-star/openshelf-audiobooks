# Data and recovery for OpenShelf 0.3.1

OpenShelf uses the same application identifier and local data folder as version 0.2.0. Flatpak has its own sandbox. Close all versions before making a full directory copy. If you chose a separate audio directory, copy that folder too.

## First launch

OpenShelf 0.3.1 reads the version 1 library, keeps the original bytes as `library.pre-v2.json`, and writes `library.json` with schema version 2. If you switch back to version 1 and later upgrade a changed library, OpenShelf keeps the first snapshot and adds a separate `library.pre-v2-<id>.json` copy. Each replacement is written to a unique temporary file in the same directory, synced, then renamed. Unreadable libraries and newer schemas stop startup to protect the existing file.

Libraries already using schema version 2 receive default appearance settings without another migration. Portable backups include each theme’s accent, text size, title font and accessibility preferences.

Version 0.3.1 stores additional color choices by theme in `preferences.appearance.colors`. Older libraries and backups start with no overrides. Backups retain the six-digit colors you selected, including shades temporarily adjusted for contrast. Restoring an individual default removes only that override.

The migration keeps saved titles, metadata corrections, local artwork, chapter numbers, fractional positions, bookmarks and settings. The old format recorded the order of saved books. OpenShelf preserves that order for sorting by date added. Older bookmarks with no recorded date show no date. OpenShelf 0.3.1 does not move the audio files.

The separate `downloads.json` transfer index still accepts older jobs. The player checks the files on disk at startup and treats interrupted jobs as paused. **Resume** requests the missing bytes when the server supports ranges. **Cancel** removes incomplete files. **Delete audio** removes the book’s downloads and leaves the library and notes intact. Changing the download directory applies to new jobs, so previously downloaded books can stay where they are.

## Moving to another computer

1. Choose **Settings → Local backup → Export backup**. Keep the plain-text JSON file private.
2. On the destination, pause active downloads. Choose **Import backup** and confirm replacement. Only import a file you trust. Its preferences can enable online access, desktop notifications and system shortcuts.
3. The importer checks the format, book references, playback positions, provider addresses and chapter order for existing downloads. It preserves device-local paths and writes a separate `library.pre-restore-<id>.json` recovery snapshot before replacing the library. The app reloads after success.
4. Download the audio you want to keep offline on the new computer. Local cover images and recordings are excluded from the portable file. The separate Markdown and JSON exports in **Bookmarks & Notes** are for reading or processing your notes.

## Recovery

Quit OpenShelf and copy its entire data directory to a safe place. Keep the current `library.json` file under a different name. Copy the appropriate snapshot to `library.json` in the original directory, then launch the matching app.

- **Returning to 0.2.0.** Choose the version 1 snapshot from just before the upgrade. Version 0.2.0 refuses to open schema 2. Progress and notes created after the snapshot remain in the 0.3.x library.
- **Undoing an import in 0.3.x.** Pick the `library.pre-restore-<id>.json` snapshot created just before the import.

Recovery snapshots cannot restore deleted audio.
