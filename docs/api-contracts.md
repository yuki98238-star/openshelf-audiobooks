# Source and metadata contracts

Official references consulted for this implementation:
- https://librivox.org/api/info — audiobook title/author/genre filters, format=json, extended=1, coverart=1, pagination, sections, url_iarchive and coverart fields.
- https://archive.org/advancedsearch.php — fielded search and JSON results.
- https://archive.org/developers/md-read.html — item metadata and exact file listing.
- https://archive.org/developers/items.html — item identity and canonical download URLs.
- https://docs.rs/governor/0.10.4/governor/struct.Quota.html — replenishment period and burst capacity.
- https://docs.rs/governor/0.10.4/governor/struct.RateLimiter.html — asynchronous admission.
- https://docs.rs/tokio/latest/tokio/sync/struct.Mutex.html — async locks and owned shared state.
- https://httpwg.org/specs/rfc9110.html#field.retry-after — Retry-After seconds and HTTP-date semantics.
- https://www.rfc-editor.org/rfc/rfc6585 — status 429.
- https://v2.tauri.app/security/capabilities/ — explicit application command permissions.
- https://v2.tauri.app/security/asset-protocol/ — scoped local files.
- https://docs.rs/axum/latest/axum/body/struct.Body.html — streamed media bodies.

## Normalization

LibriVox IDs and Archive item IDs are not interchangeable. Extract the Archive ID from the provider's url_iarchive. A numeric Archive call_number is only accepted as a LibriVox hint when fetching it returns the identical Archive item ID. A title match alone never establishes recording identity.

The displayed title preserves the source's edition qualifiers, Unicode and punctuation. HTML entities are decoded and tags removed, but title case is not rewritten. User overrides remain separate from source values. Missing chapter names receive numbered chapter labels, not filenames.

LibriVox sections establish chapter order. Each listen_url must match the exact item file listing. RSS fallback enclosures must identify the same Archive item. Archive-only records select one MP3 per original track, prefer original MP3s, and sort by track metadata or natural numeric filename order.

## Artwork

Artwork is never sourced through a broad image search. Use a designated LibriVox cover, otherwise an image belonging to the same Archive item. Prefer cover/front filenames and original artwork; exclude spectrograms and images derived from audio. Original cover proportions are retained. A typographic fallback clearly identifies itself in book details. Cover availability cannot be guaranteed for every upstream recording.

## Service behavior

Metadata and artwork reads have byte limits and timeouts. Media bodies have connection/read timeouts without an inappropriate short total timeout for long recordings. The shared outbound governor permits one start per 400 ms, burst one. A separate serialized search schedule enforces two seconds between external search dispatches, including redirects and retries. 429/503 set a shared cooldown; retry delay is the maximum of Retry-After and exponential delay plus jitter. Four attempts maximum. Long cooldowns return a user-facing retry time without sending early requests.

Only HTTPS LibriVox/Archive provider URLs and Archive subdomains are accepted. Redirect targets are checked before following. Images are cached locally; no external frontend fetches are used.

## Comparing recordings

The [LibriVox API](https://librivox.org/api/info) supports a leading caret for prefix searches. Comparing editions requests the normalized title as a prefix so titles with version suffixes can match. Results combine the first page and locally known entries. Matching uses the source title and author, keeps volume numbers, and discards catalog stubs without a recording or chapter URLs. Every recording retains its own download, progress and bookmark identifiers.

Narrator and language queries use [Internet Archive advanced search](https://archive.org/advancedsearch.php). Narrator matching checks contributor and description text. It can miss uncredited readers or return a recording that mentions someone else. Chapter credits come from LibriVox sections or explicit reader credits in Archive file metadata. Generic artist fields can refer to the author.

## Playback and desktop integration

The [Web Audio API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API) supplies the optional processing graph. Playback stays on the HTML media element. Shortening quiet passages changes the rate temporarily. The chapter timer uses playback time divided by the current rate, while timed presets use the system clock.

On Linux, Voice Clarity on its own uses the protected playback URL with `?voice`. The proxy validates the session, recording, offline setting and byte range as it does for the MP3. It reads the downloaded file first or fetches the compressed chapter through the shared HTTP client. [Symphonia](https://docs.rs/symphonia/0.6.1/symphonia/) decodes on demand with pre-roll for seeks. Two filters from the [W3C Audio EQ Cookbook](https://www.w3.org/TR/audio-eq-cookbook/) reduce low-frequency noise and emphasize speech. The media element plays seekable PCM through its ordinary output. This avoids a second WebKitGTK output that can be silent even while the playback clock advances.

Indexing the compressed chapter in memory can delay the first play of a stream. The cache retains one recording and never overwrites the source file. If the recording is unsupported, exceeds the 48 MiB input limit or fails to decode, the player retries once with the original MP3 and displays a notice. Combinations with leveling or silence shortening still use Web Audio.

[Souvlaki](https://docs.rs/souvlaki/0.9.3/souvlaki/) connects to platform media controls. [Tauri shortcuts](https://v2.tauri.app/plugin/global-shortcut/) and the Wayland GlobalShortcuts portal handle opt-in desktop key bindings. [Tauri tray menus](https://v2.tauri.app/learn/system-tray/) expose Show, Play / Pause and Quit. The Linux build checks for an indicator library and a tray host before hiding its window.

## OpenShelf 0.3.0 commands

The main window has 11 additional commands. [Rust registration](../src-tauri/src/lib.rs), the [build manifest](../src-tauri/build.rs) and [window permissions](../src-tauri/capabilities/main.json) list the same 27 commands in total. The frontend sends book IDs and chapter indexes to Rust. Native pickers handle user-selected locations.

| Module | New commands | Behavior |
| --- | --- | --- |
| [Catalog and transfers](../src-tauri/src/commands.rs) | `get_editions`, `pause_download` | Compare recordings or stop a transfer while retaining partial files. Use `start_download` to resume. |
| [Library](../src-tauri/src/collections.rs) | `set_collections`, `reset_progress` | Save shelves, Up Next and per-book speeds in one transaction, or clear a book’s progress. |
| [Storage](../src-tauri/src/collections.rs) | `storage_info`, `choose_directory` | Measure cover, cache and audio usage. Select a base directory for future transfers or return to the app folder. |
| [Portability](../src-tauri/src/collections.rs) | `export_data`, `import_backup` | Export notes or a portable library and restore a validated JSON backup. See [data and recovery](desktop-upgrade.md). |
| [Desktop](../src-tauri/src/desktop.rs) | `media_status`, `configure_keys`, `minimize_to_tray` | Update system media controls, apply saved shortcuts and manage the tray menu. The `media-action` event carries transport commands to the player. |
