use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Book {
    pub id: String,
    pub librivox_id: Option<String>,
    pub archive_id: Option<String>,
    pub title: String,
    pub source_title: String,
    pub author: String,
    pub source_author: String,
    pub description: String,
    pub language: String,
    pub genres: Vec<String>,
    pub readers: Vec<String>,
    pub duration: f64,
    pub section_count: usize,
    pub cover_url: Option<String>,
    pub cover_path: Option<String>,
    pub cover_source: String,
    pub source_url: String,
    pub tracks: Vec<Track>,
    pub detailed: bool,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    pub number: usize,
    pub title: String,
    pub readers: Vec<String>,
    pub duration: f64,
    pub url: String,
    pub size: u64,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SearchQuery {
    pub title: String,
    pub author: String,
    pub genre: String,
    pub keyword: String,
    pub page: usize,
    pub sort: String,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPage {
    pub books: Vec<Book>,
    pub has_more: bool,
    pub cached: bool,
    pub source: String,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Progress {
    pub track: usize,
    pub position: f64,
    pub updated_at: u64,
    pub completed: bool,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Preferences {
    pub rate: f64,
    pub volume: f64,
    pub autoplay: bool,
    pub offline: bool,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            rate: 1.0,
            volume: 0.8,
            autoplay: true,
            offline: false,
        }
    }
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bookmark {
    pub id: String,
    pub book_id: String,
    pub track: usize,
    pub position: f64,
    pub label: String,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Library {
    pub version: u32,
    pub books: BTreeMap<String, Book>,
    pub saved: Vec<String>,
    pub progress: BTreeMap<String, Progress>,
    pub bookmarks: Vec<Bookmark>,
    pub preferences: Preferences,
    pub overrides: BTreeMap<String, MetadataOverride>,
    pub last_book: Option<String>,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct MetadataOverride {
    pub title: Option<String>,
    pub author: Option<String>,
    pub cover_path: Option<String>,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Download {
    pub book_id: String,
    pub title: String,
    pub status: String,
    pub finished_tracks: usize,
    pub total_tracks: usize,
    pub received: u64,
    pub total: u64,
    pub error: Option<String>,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cover {
    pub path: Option<String>,
    pub source: String,
}
pub fn text(value: &Value) -> String {
    match value {
        Value::String(s) => s.clone(),
        Value::Number(n) => n.to_string(),
        Value::Array(a) => a
            .iter()
            .map(text)
            .filter(|s| !s.is_empty())
            .collect::<Vec<_>>()
            .join(", "),
        _ => String::new(),
    }
}
pub fn strings(value: &Value) -> Vec<String> {
    match value {
        Value::Array(a) => a.iter().map(text).filter(|s| !s.is_empty()).collect(),
        Value::String(s) if !s.is_empty() => vec![s.clone()],
        _ => vec![],
    }
}
pub fn seconds(value: &Value) -> f64 {
    let s = text(value);
    if s.contains(':') {
        s.split(':')
            .try_fold(0.0, |acc, p| p.parse::<f64>().ok().map(|n| acc * 60.0 + n))
            .unwrap_or(0.0)
    } else {
        s.parse::<f64>()
            .ok()
            .filter(|n| n.is_finite() && *n >= 0.0)
            .unwrap_or(0.0)
    }
}
pub fn clean_text(raw: &str) -> String {
    let mut out = String::new();
    let mut in_tag = false;
    for c in raw.chars() {
        match c {
            '<' => {
                in_tag = true;
                out.push(' ');
            }
            '>' => in_tag = false,
            _ if !in_tag => out.push(c),
            _ => (),
        }
    }
    let decoded = quick_xml::escape::unescape(&out)
        .map(|s| s.into_owned())
        .unwrap_or(out);
    decoded.split_whitespace().collect::<Vec<_>>().join(" ")
}
pub fn timestamp() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}
