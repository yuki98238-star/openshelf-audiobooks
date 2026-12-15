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
