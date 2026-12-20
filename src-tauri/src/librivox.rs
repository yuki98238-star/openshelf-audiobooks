use crate::{
    error::{AppError, Result},
    http_client::canonical_url,
    models::*,
};
use serde_json::Value;

pub fn parse_book(value: &Value) -> Result<Book> {
    let lv_id = text(&value["id"]);
    if !valid_identifier(&lv_id) {
        return Err(AppError::new(
            "metadata",
            "The catalog entry has no recording identifier.",
        ));
    }
    let title = clean_text(&text(&value["title"]));
    if title.is_empty() {
        return Err(AppError::new("metadata", "The catalog entry has no title."));
    }
    let archive_id = archive_identifier(&text(&value["url_iarchive"]));
    let authors = value["authors"]
        .as_array()
        .map(|a| {
            a.iter()
                .map(|v| {
                    clean_text(&format!(
                        "{} {}",
                        text(&v["first_name"]),
                        text(&v["last_name"])
                    ))
                })
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(", ")
        })
        .unwrap_or_default();
    let genres = value["genres"]
        .as_array()
        .map(|a| {
            a.iter()
                .map(|v| clean_text(&text(&v["name"])))
                .filter(|v| !v.is_empty())
                .collect()
        })
        .unwrap_or_default();
    let mut tracks = vec![];
    if let Some(sections) = value["sections"].as_array() {
        for (index, section) in sections.iter().enumerate() {
            let Ok(url) = canonical_url(&text(&section["listen_url"])) else {
                continue;
            };
            let readers = section["readers"]
                .as_array()
                .map(|r| {
                    r.iter()
                        .map(|r| clean_text(&text(&r["display_name"])))
                        .filter(|name| !name.is_empty())
                        .collect()
                })
                .unwrap_or_default();
            let id = text(&section["id"]);
            let title = clean_text(&text(&section["title"]));
            tracks.push(Track {
                id: if id.is_empty() {
                    url.as_str().to_owned()
                } else {
                    id
                },
                number: text(&section["section_number"])
                    .parse()
                    .unwrap_or(index + 1),
                title: if title.is_empty() {
                    format!("Chapter {}", index + 1)
                } else {
                    title
                },
                readers,
                duration: seconds(&section["playtime"]),
                url: url.into(),
                size: 0,
            });
        }
    }
    tracks.sort_by_key(|track| track.number);
    let mut readers: Vec<String> = tracks.iter().flat_map(|t| t.readers.clone()).collect();
    readers.sort();
    readers.dedup();
    let cover_url = ["coverart_jpg", "coverart_thumbnail"]
        .iter()
        .find_map(|name| canonical_url(&text(&value[name])).ok().map(String::from));
    Ok(Book {
        id: archive_id
            .as_ref()
            .map(|id| format!("ia:{id}"))
            .unwrap_or_else(|| format!("lv:{lv_id}")),
        librivox_id: Some(lv_id),
        archive_id,
        title: title.clone(),
        source_title: title,
        source_author: authors.clone(),
        author: if authors.is_empty() {
            "Author not listed".into()
        } else {
            authors
        },
        description: clean_text(&text(&value["description"])),
        language: text(&value["language"]),
        genres,
        readers,
        duration: seconds(&value["totaltimesecs"]),
        section_count: text(&value["num_sections"]).parse().unwrap_or(tracks.len()),
        cover_source: if cover_url.is_some() {
            "LibriVox cover".into()
        } else {
            "Designed cover".into()
        },
        cover_url,
        cover_path: None,
        source_url: text(&value["url_librivox"]),
        tracks,
        detailed: false,
        released: text(&value["catalog_date"]),
    })
}
pub fn archive_identifier(raw: &str) -> Option<String> {
    let url = canonical_url(raw).ok()?;
    let host = url.host_str()?;
    if !(host == "archive.org" || host.ends_with(".archive.org")) {
        return None;
    }
    let parts: Vec<_> = url.path_segments()?.collect();
    let index = parts
        .iter()
        .position(|p| *p == "details" || *p == "download" || *p == "items")?;
    let id = *parts.get(index + 1)?;
    valid_identifier(id).then(|| id.to_owned())
}
pub fn valid_identifier(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 200
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || b"-_.".contains(&c))
        && id != "."
        && id != ".."
}

#[derive(serde::Deserialize)]
struct Rss {
    channel: RssChannel,
}
#[derive(serde::Deserialize)]
struct RssChannel {
    #[serde(default)]
    item: Vec<RssItem>,
}
#[derive(serde::Deserialize)]
struct RssItem {
    title: String,
    enclosure: RssEnclosure,
    #[serde(default)]
    duration: String,
}
#[derive(serde::Deserialize)]
struct RssEnclosure {
    #[serde(rename = "@url")]
    url: String,
}
pub fn parse_rss(bytes: &[u8], archive_id: &str) -> Result<Vec<Track>> {
    let rss: Rss = quick_xml::de::from_reader(bytes)
        .map_err(|_| AppError::new("metadata", "The chapter feed could not be read."))?;
    rss.channel
        .item
        .into_iter()
        .enumerate()
        .map(|(index, item)| {
            let url = canonical_url(&item.enclosure.url)?;
            if archive_identifier(url.as_str()).as_deref() != Some(archive_id) {
                return Err(AppError::new(
                    "metadata",
                    "A feed chapter belongs to a different recording.",
                ));
            }
            let title = clean_text(&item.title);
            Ok(Track {
                id: format!("rss-{}", index + 1),
                number: index + 1,
                title: if title.is_empty() {
                    format!("Chapter {}", index + 1)
                } else {
                    title
                },
                duration: seconds(&Value::String(item.duration)),
                url: url.into(),
                readers: vec![],
                size: 0,
            })
        })
        .collect()
}
#[cfg(test)]
mod rss_tests {
    use super::*;
    #[test]
    fn rss_preserves_title_and_rejects_cross_recording_enclosures() {
        let bytes = br#"<rss><channel><item><title>Chapter 1 &amp; 2</title><enclosure url="https://archive.org/download/book/a.mp3"/><duration>01:20</duration></item></channel></rss>"#;
        let tracks = parse_rss(bytes, "book").unwrap();
        assert_eq!(tracks[0].title, "Chapter 1 & 2");
        assert_eq!(tracks[0].duration, 80.0);
        assert!(parse_rss(bytes, "different_book").is_err());
    }
}
