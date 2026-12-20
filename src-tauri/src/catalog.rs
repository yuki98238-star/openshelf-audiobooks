use crate::{
    archive,
    error::{AppError, Result},
    http_client::HttpClient,
    librivox,
    models::*,
    storage::{atomic_write, key, Storage},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::Arc;
use tokio::sync::{Mutex, Semaphore};
use url::Url;

pub const PAGE_SIZE: usize = 24;
#[derive(Serialize, Deserialize)]
struct CachedPage {
    fetched: u64,
    page: SearchPage,
}
pub struct Catalog {
    pub http: Arc<HttpClient>,
    pub storage: Arc<Storage>,
    cover_slots: Semaphore,
    detail_lock: Mutex<()>,
}
impl Catalog {
    pub fn new(http: Arc<HttpClient>, storage: Arc<Storage>) -> Self {
        Self {
            http,
            storage,
            cover_slots: Semaphore::new(3),
            detail_lock: Mutex::new(()),
        }
    }
    pub async fn search(
        &self,
        query: SearchQuery,
        cancel: tokio_util::sync::CancellationToken,
    ) -> Result<SearchPage> {
        for value in [
            &query.title,
            &query.author,
            &query.genre,
            &query.keyword,
            &query.language,
            &query.narrator,
        ] {
            if value.len() > 300 {
                return Err(AppError::invalid(
                    "Please shorten the search to 300 characters per field.",
                ));
            }
        }
        if query.page > 200 {
            return Err(AppError::invalid(
                "Please narrow your search to see more results.",
            ));
        }
        let cache_key = format!("search:{}", serde_json::to_string(&query)?);
        let offline = self.storage.library.lock().await.preferences.offline;
        let cached = self.storage.read_cache::<CachedPage>(&cache_key).await;
        if let Some(cache) = &cached {
            if offline || timestamp().saturating_sub(cache.fetched) < 3600 {
                let mut page = cache.page.clone();
                page.cached = true;
                page.books.retain(playable);
                page.books = self.storage.remember(page.books).await?;
                return Ok(page);
            }
        }
        if offline {
            return Err(AppError::new("offline", "This search is not cached. Your saved books and downloads are available in My library."));
        }
        let filtered = !query.title.trim().is_empty()
            || !query.author.trim().is_empty()
            || !query.genre.trim().is_empty();
        // Cancel network work only. Dropping the storage commit between
        // rename and updating memory would leave the in-memory snapshot stale.
        let fetch = async {
            if query.keyword.trim().is_empty()
                && query.language.is_empty()
                && query.narrator.is_empty()
                && filtered
            {
                match self.search_librivox(&query).await {
                    Ok(page) if !page.books.is_empty() => Ok(page),
                    _ => self.search_archive(&query).await,
                }
            } else {
                self.search_archive(&query).await
            }
        };
        let operation = tokio::select! {
            biased;
            _ = cancel.cancelled() => return Err(AppError::cancelled()),
            result = fetch => result
        };
        let mut page = match operation {
            Ok(page) => page,
            Err(error) => {
                if let Some(mut cache) = cached {
                    cache.page.cached = true;
                    cache.page.books.retain(playable);
                    cache.page.books = self.storage.remember(cache.page.books).await?;
                    return Ok(cache.page);
                }
                return Err(error);
            }
        };
        page.books = self.storage.remember(page.books).await?;
        self.storage
            .write_cache(
                &cache_key,
                CachedPage {
                    fetched: timestamp(),
                    page: page.clone(),
                },
            )
            .await?;
        Ok(page)
    }
    async fn search_librivox(&self, query: &SearchQuery) -> Result<SearchPage> {
        let mut url = Url::parse("https://librivox.org/api/feed/audiobooks/")
            .map_err(|_| AppError::invalid("Invalid catalog address."))?;
        {
            let mut params = url.query_pairs_mut();
            params
                .append_pair("format", "json")
                .append_pair("extended", "1")
                .append_pair("coverart", "1")
                .append_pair("limit", &PAGE_SIZE.to_string())
                .append_pair("offset", &(query.page * PAGE_SIZE).to_string());
            for (name, value) in [
                ("title", &query.title),
                ("author", &query.author),
                ("genre", &query.genre),
            ] {
                if !value.trim().is_empty() {
                    params.append_pair(name, value.trim());
                }
            }
        }
        let data = self.http.json(url.as_str(), true).await?;
        crate::storage::background(move || {
            let has_more = data["books"]
                .as_array()
                .is_some_and(|items| items.len() == PAGE_SIZE);
            let books: Vec<_> = data["books"]
                .as_array()
                .map(|items| {
                    items
                        .iter()
                        .filter_map(|v| librivox::parse_book(v).ok())
                        .filter(playable)
                        .collect()
                })
                .unwrap_or_default();
            Ok(SearchPage {
                has_more,
                books,
                cached: false,
                source: "LibriVox catalog".into(),
            })
        })
        .await
    }
    async fn search_archive(&self, query: &SearchQuery) -> Result<SearchPage> {
        let mut clauses = vec![
            "collection:librivoxaudio".to_string(),
            "mediatype:audio".to_string(),
        ];
        for (name, value) in [
            ("title", &query.title),
            ("creator", &query.author),
            ("subject", &query.genre),
        ] {
            if !value.trim().is_empty() {
                clauses.push(format!("{name}:{}", quoted(value)));
            }
        }
        if !query.language.trim().is_empty() {
            let code = match query.language.trim().to_lowercase().as_str() {
                "english" => "eng",
                "spanish" => "spa",
                "french" => "fre",
                "german" => "ger",
                "italian" => "ita",
                "russian" => "rus",
                "portuguese" => "por",
                "dutch" => "dut",
                "chinese" => "chi",
                _ => "",
            };
            let language = quoted(&query.language);
            clauses.push(if code.is_empty() {
                format!("language:{language}")
            } else {
                format!("language:({code} OR {language})")
            });
        }
        if !query.narrator.trim().is_empty() {
            let reader = quoted(&query.narrator);
            clauses.push(format!("(description:{reader} OR contributor:{reader})"));
        }
        if !query.keyword.trim().is_empty() {
            let term = quoted(&query.keyword);
            clauses.push(format!(
                "(title:{term} OR creator:{term} OR description:{term} OR subject:{term})"
            ));
        } else if query.title.is_empty()
            && query.author.is_empty()
            && query.genre.is_empty()
            && query.language.is_empty()
            && query.narrator.is_empty()
        {
            clauses.push("language:(eng OR English)".into());
        }
        let sort = match query.sort.as_str() {
            "newest" => "publicdate desc",
            "title" => "titleSorter asc",
            _ => "downloads desc",
        };
        let mut url = Url::parse("https://archive.org/advancedsearch.php")
            .map_err(|_| AppError::invalid("Invalid catalog address."))?;
        url.query_pairs_mut()
            .append_pair("q", &clauses.join(" AND "))
            .append_pair("output", "json")
            .append_pair("rows", &PAGE_SIZE.to_string())
            .append_pair("page", &(query.page + 1).to_string())
            .append_pair("sort[]", sort)
            .append_pair(
                "fl[]",
                "identifier,title,creator,description,language,subject,runtime,publicdate",
            );
        let data = self.http.json(url.as_str(), true).await?;
        if data.get("error").is_some() {
            return Err(AppError::new(
                "service",
                "The catalog could not complete this search.",
            ));
        }
        let page = query.page;
        crate::storage::background(move || {
            let books = data["response"]["docs"]
                .as_array()
                .map(|items| {
                    items
                        .iter()
                        .filter_map(|v| archive::summary(v).ok())
                        .collect()
                })
                .unwrap_or_default();
            Ok(SearchPage {
                books,
                has_more: data["response"]["numFound"].as_u64().unwrap_or(0)
                    > ((page + 1) * PAGE_SIZE) as u64,
                cached: false,
                source: "LibriVox · Internet Archive".into(),
            })
        })
        .await
    }
    async fn record(&self, id: &str) -> Result<Value> {
        if !librivox::valid_identifier(id) {
            return Err(AppError::invalid("Invalid recording identifier."));
        }
        let cache_key = format!("item:{id}");
        if let Some(value) = self.storage.read_cache::<Value>(&cache_key).await {
            return Ok(value);
        }
        if self.storage.library.lock().await.preferences.offline {
            return Err(AppError::new(
                "offline",
                "Connect once to load this recording's chapters.",
            ));
        }
        let data = self
            .http
            .json(&format!("https://archive.org/metadata/{id}"), false)
            .await?;
        if !data["files"].is_array() {
            return Err(AppError::new(
                "unavailable",
                "This recording is currently unavailable from Internet Archive.",
            ));
        }
        self.storage.write_cache(&cache_key, data.clone()).await?;
        Ok(data)
    }
    pub async fn detail(&self, id: &str) -> Result<Book> {
        let _guard = self.detail_lock.lock().await;
        let mut book = self.storage.book(id).await?;
        if book.detailed {
            if book.released.is_empty() {
                if let Some(id) = &book.archive_id {
                    if let Some(record) = self
                        .storage
                        .read_cache::<Value>(&format!("item:{id}"))
                        .await
                    {
                        book.released = text(&record["metadata"]["publicdate"]);
                    }
                }
            }
            return Ok(book);
        }
        if let Some(archive_id) = book.archive_id.clone() {
            let record = self.record(&archive_id).await?;
            if book.librivox_id.is_none() && !self.storage.library.lock().await.preferences.offline
            {
                let candidate = text(&record["metadata"]["call_number"]);
                if !candidate.is_empty() && candidate.bytes().all(|b| b.is_ascii_digit()) {
                    let url = format!("https://librivox.org/api/feed/audiobooks/?id={candidate}&format=json&extended=1&coverart=1");
                    if let Ok(data) = self.http.json(&url, false).await {
                        let matched = crate::storage::background(move || {
                            librivox::parse_book(&data["books"][0])
                        })
                        .await;
                        if let Ok(lv) = matched {
                            if lv.archive_id.as_deref() == Some(&archive_id) {
                                book = lv;
                            }
                        }
                    }
                }
            }
            if book.tracks.is_empty() {
                if let Some(lv_id) = &book.librivox_id {
                    if lv_id.bytes().all(|b| b.is_ascii_digit())
                        && !self.storage.library.lock().await.preferences.offline
                    {
                        if let Ok(bytes) = self
                            .http
                            .bytes(
                                &format!("https://librivox.org/rss/{lv_id}"),
                                false,
                                4 * 1024 * 1024,
                            )
                            .await
                        {
                            let recording = archive_id.clone();
                            if let Ok(tracks) = crate::storage::background(move || {
                                librivox::parse_rss(&bytes, &recording)
                            })
                            .await
                            {
                                book.tracks = tracks;
                            }
                        }
                    }
                }
            }
            book = crate::storage::background(move || archive::enrich(book, &record)).await?;
        } else if book.tracks.is_empty() {
            return Err(AppError::new(
                "unavailable",
                "This recording does not currently list playable chapters.",
            ));
        } else {
            book.detailed = true;
        }
        self.storage
            .remember(vec![book])
            .await?
            .pop()
            .ok_or_else(|| AppError::new("metadata", "The book could not be saved."))
    }
    pub async fn editions(&self, id: &str) -> Result<Vec<Book>> {
        let original = self.storage.book(id).await?;
        let title = work_title(&original.source_title);
        if title.is_empty() {
            return Ok(vec![]);
        }
        let offline = self.storage.library.lock().await.preferences.offline;
        let result = if offline {
            Ok(())
        } else {
            self.search(
                SearchQuery {
                    title: format!("^{title}"),
                    ..Default::default()
                },
                Default::default(),
            )
            .await
            .map(|_| ())
        };
        let library = self.storage.library.lock().await;
        let author = author_key(&original.source_author);
        let mut matches: Vec<_> = library
            .books
            .values()
            .filter(|b| {
                b.id != id
                    && playable(b)
                    && !author.is_empty()
                    && author != "author listed not"
                    && author_key(&b.source_author) == author
                    && work_title(&b.source_title) == title
            })
            .cloned()
            .collect();
        matches.sort_by(|a, b| a.source_title.cmp(&b.source_title));
        if matches.is_empty() {
            result?;
        }
        Ok(matches)
    }
    pub async fn cover(&self, id: &str) -> Result<Cover> {
        let _permit = self
            .cover_slots
            .acquire()
            .await
            .map_err(|_| AppError::cancelled())?;
        let mut book = self.storage.book(id).await?;
        if let Some(path) = &book.cover_path {
            if tokio::fs::metadata(path).await.is_ok() {
                return Ok(Cover {
                    path: Some(path.clone()),
                    source: book.cover_source,
                });
            }
        }
        if self.storage.library.lock().await.preferences.offline {
            return Ok(Cover {
                path: None,
                source: "Designed cover".into(),
            });
        }
        if book.cover_url.is_none() {
            if let Some(archive_id) = &book.archive_id {
                let record = self.record(archive_id).await?;
                if let Some(files) = record["files"].as_array() {
                    book.cover_url = archive::find_cover(archive_id, files);
                    if book.cover_url.is_some() {
                        book.cover_source = "Internet Archive cover".into();
                    }
                }
            }
        }
        let Some(url) = &book.cover_url else {
            return Ok(Cover {
                path: None,
                source: "Designed cover".into(),
            });
        };
        let bytes = self.http.bytes(url, false, 12 * 1024 * 1024).await?;
        let extension = image_extension(&bytes)?;
        let path = self
            .storage
            .root
            .join("covers")
            .join(format!("{}.{}", key(id), extension));
        atomic_write(&path, &bytes).await?;
        book.cover_path = Some(path.to_string_lossy().into());
        // Merge only artwork so a concurrent chapter lookup cannot be overwritten by a summary.
        let cover = self
            .storage
            .transaction(|library| {
                let current = library
                    .books
                    .get_mut(id)
                    .ok_or_else(|| AppError::new("not_found", "Book not found."))?;
                if library
                    .overrides
                    .get(id)
                    .is_none_or(|o| o.cover_path.is_none())
                {
                    current.cover_path = book.cover_path.clone();
                    current.cover_url = book.cover_url.clone();
                    current.cover_source = book.cover_source.clone();
                }
                Ok(Cover {
                    path: current.cover_path.clone(),
                    source: current.cover_source.clone(),
                })
            })
            .await?;
        Ok(cover)
    }
}
pub fn image_extension(bytes: &[u8]) -> Result<&'static str> {
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Ok("jpg")
    } else if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Ok("png")
    } else if bytes.len() > 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Ok("webp")
    } else {
        Err(AppError::new(
            "artwork",
            "Choose a JPEG, PNG or WebP cover image.",
        ))
    }
}
fn quoted(value: &str) -> String {
    format!(
        "\"{}\"",
        value.trim().replace('\\', "\\\\").replace('"', "\\\"")
    )
}

fn playable(book: &Book) -> bool {
    book.archive_id.is_some() || !book.tracks.is_empty()
}
fn author_key(author: &str) -> String {
    let lower = author.to_lowercase();
    let mut words = lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| s.chars().any(char::is_alphabetic))
        .collect::<Vec<_>>();
    words.sort_unstable();
    words.join(" ")
}
fn work_title(title: &str) -> String {
    let lower = title.trim().to_lowercase();
    let mut base = lower.as_str();
    while let Some((head, tail)) = base.rsplit_once('(') {
        if !tail.ends_with(')') {
            break;
        }
        let suffix = tail.trim_end_matches(')').trim();
        if !(suffix.starts_with("version ")
            || matches!(
                suffix,
                "dramatic reading" | "solo" | "collaborative" | "solo reading" | "dramatic version"
            ))
        {
            break;
        }
        base = head.trim();
    }
    ["the ", "a ", "an "]
        .iter()
        .find_map(|a| base.strip_prefix(a))
        .unwrap_or(base)
        .to_owned()
}
#[cfg(test)]
mod tests {
    #[test]
    fn exclude_catalog_stubs_from_edition_comparisons() {
        use super::*;
        let mut book = Book {
            section_count: 61,
            ..Default::default()
        };
        assert!(!playable(&book));
        book.archive_id = Some("published".into());
        assert!(playable(&book));
    }
    #[test]
    fn editions_preserve_volume_and_author() {
        use super::*;
        assert_eq!(
            work_title("The Odyssey (version 2)"),
            work_title("Odyssey (Dramatic Reading)")
        );
        assert_ne!(work_title("Book (Volume 1)"), work_title("Book (Volume 2)"));
        assert_eq!(author_key("Austen, Jane"), author_key("Jane Austen"));
    }
}
