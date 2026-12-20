use crate::{
    error::{AppError, Result},
    http_client::canonical_url,
    librivox::valid_identifier,
    models::*,
};
use serde_json::Value;
use std::collections::BTreeMap;
use url::Url;

pub fn item_url(id: &str, file: &str) -> Result<String> {
    if !valid_identifier(id)
        || file.is_empty()
        || file.starts_with('/')
        || file.split('/').any(|p| p == "." || p == "..")
        || file.contains('\\')
    {
        return Err(AppError::invalid(
            "The recording has an invalid file identifier.",
        ));
    }
    let mut url = Url::parse("https://archive.org/download/")
        .map_err(|_| AppError::invalid("Invalid provider."))?;
    url.path_segments_mut()
        .map_err(|_| AppError::invalid("Invalid provider."))?
        .pop_if_empty()
        .push(id)
        .extend(file.split('/'));
    Ok(url.into())
}
pub fn summary(value: &Value) -> Result<Book> {
    let id = text(&value["identifier"]);
    let title = clean_text(&text(&value["title"]));
    if !valid_identifier(&id) || title.is_empty() {
        return Err(AppError::new(
            "metadata",
            "This catalog entry is incomplete.",
        ));
    }
    Ok(Book {
        id: format!("ia:{id}"),
        archive_id: Some(id.clone()),
        title: title.clone(),
        source_title: title,
        author: {
            let a = clean_text(&text(&value["creator"]));
            if a.is_empty() {
                "Author not listed".into()
            } else {
                a
            }
        },
        description: clean_text(&text(&value["description"])),
        language: match text(&value["language"]).as_str() {
            "eng" => "English".into(),
            other => other.into(),
        },
        genres: strings(&value["subject"])
            .into_iter()
            .filter(|s| {
                !["librivox", "audiobook", "audio book", "literature"]
                    .contains(&s.to_ascii_lowercase().as_str())
            })
            .take(8)
            .collect(),
        released: text(&value["publicdate"]),
        duration: catalog_duration(&value["runtime"]),
        source_url: format!("https://archive.org/details/{id}"),
        cover_source: "Designed cover".into(),
        ..Book::default()
    })
}
fn catalog_duration(runtime: &Value) -> f64 {
    let value = text(runtime);
    // Legacy Archive entries may use H:MM.SS. This is ambiguous with M:SS.ss;
    // wait for chapter durations instead of displaying a misleading estimate.
    if value.matches(':').count() == 1 && value.contains('.') {
        return 0.0;
    }
    seconds(runtime)
}
pub fn enrich(mut book: Book, record: &Value) -> Result<Book> {
    if record.get("error").is_some() || !record["files"].is_array() {
        return Err(AppError::new(
            "unavailable",
            "This recording is temporarily unavailable from Internet Archive.",
        ));
    }
    let id = book
        .archive_id
        .as_ref()
        .ok_or_else(|| AppError::invalid("No archive identifier."))?
        .clone();
    let metadata = &record["metadata"];
    if text(&metadata["identifier"]) != id {
        return Err(AppError::new(
            "metadata",
            "The archive returned a different recording.",
        ));
    }
    if book.released.is_empty() {
        book.released = text(&metadata["publicdate"]);
    }
    // Some LibriVox catalog titles omit an initial article for sorting. Restore
    // it only when the exact Archive recording supplies the otherwise identical
    // published title; never guess or discard a recording-version qualifier.
    let archive_title = clean_text(&text(&metadata["title"]));
    let article_match = ["The ", "A ", "An "].iter().any(|article| {
        archive_title
            .strip_prefix(article)
            .is_some_and(|rest| rest.eq_ignore_ascii_case(&book.source_title))
    });
    if article_match {
        book.title = archive_title.clone();
        book.source_title = archive_title;
        book.source_url = format!("https://archive.org/details/{id}");
    }
    let files = record["files"]
        .as_array()
        .ok_or_else(|| AppError::new("metadata", "No recording files were listed."))?;
    if book.tracks.is_empty() {
        // Prefer the original MP3 for each chapter, without adding its bitrate derivatives twice.
        let mut candidates: BTreeMap<String, (i32, &Value)> = BTreeMap::new();
        for file in files {
            let name = text(&file["name"]);
            if !name.to_lowercase().ends_with(".mp3")
                || file["private"] == "true"
                || file["private"] == true
            {
                continue;
            }
            let original = text(&file["original"]);
            let key = if [".mp3", ".flac", ".wav", ".aiff", ".ogg"]
                .iter()
                .any(|suffix| original.to_lowercase().ends_with(suffix))
            {
                original
            } else {
                name.clone()
            };
            let score = if text(&file["source"]) == "original" {
                1000
            } else {
                text(&file["bitrate"]).parse::<i32>().unwrap_or(0)
            };
            if candidates.get(&key).is_none_or(|(old, _)| score > *old) {
                candidates.insert(key, (score, file));
            }
        }
        let mut ordered: Vec<_> = candidates.into_iter().collect();
        ordered.sort_by(|(ka, (_, a)), (kb, (_, b))| {
            track_order(a)
                .cmp(&track_order(b))
                .then_with(|| natural_cmp(ka, kb))
        });
        for (index, (_, (_, file))) in ordered.into_iter().enumerate() {
            let name = text(&file["name"]);
            let title = clean_text(&text(&file["title"]));
            book.tracks.push(Track {
                id: name.clone(),
                number: index + 1,
                title: if title.is_empty() || title == book.title {
                    format!("Chapter {}", index + 1)
                } else {
                    title
                },
                url: item_url(&id, &name)?,
                duration: seconds(&file["length"]),
                size: text(&file["size"]).parse().unwrap_or(0),
                readers: narrators(file),
            });
        }
    } else {
        let by_path: BTreeMap<_, _> = files
            .iter()
            .filter_map(|file| {
                let name = text(&file["name"]);
                if !name.to_ascii_lowercase().ends_with(".mp3")
                    || file["private"] == true
                    || file["private"] == "true"
                {
                    return None;
                }
                let url = Url::parse(&item_url(&id, &name).ok()?).ok()?;
                Some((url.path().to_owned(), file))
            })
            .collect();
        for track in &mut book.tracks {
            let parsed = canonical_url(&track.url)?;
            if let Some(file) = by_path.get(parsed.path()) {
                if track.readers.is_empty() {
                    track.readers = narrators(file);
                }
                track.size = text(&file["size"]).parse().unwrap_or(0);
                track.url = item_url(&id, &text(&file["name"]))?;
                if track.duration == 0.0 {
                    track.duration = seconds(&file["length"]);
                }
            } else {
                return Err(AppError::new(
                    "metadata",
                    "A chapter could not be matched to this recording. Please retry later.",
                ));
            }
        }
    }
    if book.tracks.is_empty() {
        return Err(AppError::new(
            "unavailable",
            "This recording does not currently offer MP3 chapters.",
        ));
    }
    if book.cover_url.is_none() {
        book.cover_url = find_cover(&id, files);
        if book.cover_url.is_some() {
            book.cover_source = "Internet Archive cover".into();
        }
    }
    if book.description.is_empty() {
        book.description = clean_text(&text(&metadata["description"]));
    }
    if book.duration == 0.0 || book.tracks.iter().all(|track| track.duration > 0.0) {
        book.duration = book.tracks.iter().map(|t| t.duration).sum();
    }
    if book.readers.is_empty() {
        book.readers = book
            .tracks
            .iter()
            .flat_map(|t| t.readers.iter().cloned())
            .collect();
        book.readers.sort();
        book.readers.dedup();
    }
    book.section_count = book.tracks.len();
    book.detailed = true;
    Ok(book)
}
fn narrators(file: &Value) -> Vec<String> {
    let explicit = strings(&file["reader"]);
    if !explicit.is_empty() {
        return explicit;
    }
    // Archive artist is often the author. Only use an explicit recording credit.
    let comment = clean_text(&text(&file["comment"]));
    if let Some(credit) = comment
        .strip_prefix("Read by ")
        .or_else(|| comment.strip_prefix("Narrated by "))
    {
        let name = credit
            .split([',', ';', '\n'])
            .next()
            .unwrap_or_default()
            .trim();
        if !name.is_empty() && name.len() <= 100 {
            return vec![name.to_string()];
        }
    }
    vec![]
}
pub fn find_cover(id: &str, files: &[Value]) -> Option<String> {
    files
        .iter()
        .filter_map(|file| {
            let name = text(&file["name"]);
            let lower = name.to_ascii_lowercase();
            let original = text(&file["original"]).to_ascii_lowercase();
            if !(lower.ends_with(".jpg") || lower.ends_with(".jpeg") || lower.ends_with(".png"))
                || lower.contains("spectrogram")
                || lower.contains("waveform")
                || [".mp3", ".ogg", ".flac", ".wav"]
                    .iter()
                    .any(|extension| original.ends_with(extension))
            {
                return None;
            }
            let score = if lower.contains("cover") || lower.contains("front") {
                100
            } else if lower == "__ia_thumb.jpg" {
                1
            } else if lower.contains("thumb") {
                5
            } else {
                20
            };
            item_url(id, &name).ok().map(|url| (score, url))
        })
        .max_by_key(|(score, _)| *score)
        .map(|(_, url)| url)
}
fn track_order(file: &Value) -> u32 {
    text(&file["track"])
        .split('/')
        .next()
        .unwrap_or("")
        .parse()
        .unwrap_or(u32::MAX)
}
fn natural_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    let tokenize = |s: &str| {
        let mut result = String::new();
        let mut number = String::new();
        for c in s.chars().chain(std::iter::once('\0')) {
            if c.is_ascii_digit() {
                number.push(c);
            } else {
                if !number.is_empty() {
                    result.push_str(&format!("{:0>20}", number));
                    number.clear();
                }
                result.push(c);
            }
        }
        result
    };
    tokenize(a).cmp(&tokenize(b))
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn preserves_published_title_and_deduplicates_chapter_derivatives() {
        let book = summary(&json!({"identifier":"example", "title":"Sense &amp; Sensibility (version 2)", "creator":"Jane Austen"})).unwrap();
        let record = json!({"metadata":{"identifier":"example"},"files":[
            {"name":"chapter10.mp3","title":"Part Ten","source":"original"},
            {"name":"chapter2.mp3","title":"Part Two","source":"original"},
            {"name":"chapter2_64kb.mp3","original":"chapter2.mp3","source":"derivative"},
            {"name":"book_cover.jpg"}, {"name":"__ia_thumb.jpg"}
        ]});
        let book = enrich(book, &record).unwrap();
        assert_eq!(book.title, "Sense & Sensibility (version 2)");
        assert_eq!(book.tracks.len(), 2);
        assert_eq!(book.tracks[0].title, "Part Two");
        assert!(book.cover_url.unwrap().ends_with("book_cover.jpg"));
        assert!(item_url("book", "../secret.mp3").is_err());
        assert!(item_url("book", "a b.mp3").unwrap().ends_with("a%20b.mp3"));
    }
    #[test]
    fn restores_source_article_and_groups_lossless_derivatives() {
        assert_eq!(catalog_duration(&json!("16:31.09")), 0.0);
        let mut book = summary(&json!({"identifier":"raven", "title":"Raven"})).unwrap();
        book.duration = 1.0;
        let record = json!({"metadata":{"identifier":"raven","title":"The Raven"},"files":[
            {"name":"raven_64.mp3","original":"raven.flac","bitrate":"64","length":"570","source":"derivative"},
            {"name":"raven_128.mp3","original":"raven.flac","bitrate":"128","length":"570","source":"derivative"}
        ]});
        let book = enrich(book, &record).unwrap();
        assert_eq!(book.title, "The Raven");
        assert_eq!(book.source_title, "The Raven");
        assert_eq!(book.duration, 570.0);
        assert_eq!(book.tracks.len(), 1);
        assert_eq!(book.tracks[0].id, "raven_128.mp3");
    }
}
