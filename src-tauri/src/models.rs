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
    pub released: String,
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
    #[serde(skip_serializing_if = "String::is_empty")]
    pub narrator: String,
    #[serde(skip_serializing_if = "String::is_empty")]
    pub language: String,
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
    pub theme: Theme,
    pub appearance: Appearance,
    pub collapsed: bool,
    pub rewind: u32,
    pub forward: u32,
    pub smart_rewind: bool,
    pub clarity: bool,
    pub leveling: bool,
    pub trim_silence: bool,
    pub tray: bool,
    pub notifications: bool,
    pub shortcuts: BTreeMap<String, String>,
    pub global_keys: bool,
}
impl Default for Preferences {
    fn default() -> Self {
        Self {
            rate: 1.0,
            volume: 0.8,
            autoplay: true,
            offline: false,
            theme: Theme::Obsidian,
            appearance: Appearance::default(),
            collapsed: false,
            rewind: 15,
            forward: 30,
            smart_rewind: true,
            clarity: false,
            leveling: false,
            trim_silence: false,
            tray: false,
            notifications: false,
            shortcuts: BTreeMap::new(),
            global_keys: false,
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
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub created_at: u64,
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
    pub shelves: Vec<Shelf>,
    pub queue: Vec<String>,
    pub added_at: BTreeMap<String, u64>,
    pub rates: BTreeMap<String, f64>,
    // Machine-local locations are never accepted from a portable backup.
    pub download_directory: Option<std::path::PathBuf>,
    pub book_directories: BTreeMap<String, std::path::PathBuf>,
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
    pub selected: Vec<usize>,
    pub chapters: BTreeMap<usize, ChapterDownload>,
}
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Cover {
    pub path: Option<String>,
    pub source: String,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChapterDownload {
    pub received: u64,
    pub total: u64,
    pub complete: bool,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Appearance {
    pub accents: BTreeMap<String, String>,
    pub colors: BTreeMap<String, BTreeMap<ColorRole, String>>,
    pub text_size: TextSize,
    pub sans_titles: bool,
    pub high_contrast: bool,
    pub quiet_backgrounds: bool,
    pub reduce_motion: bool,
}
#[derive(Debug, Clone, Copy, Eq, PartialEq, Ord, PartialOrd, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ColorRole {
    Background,
    Panels,
    Sidebar,
    Player,
    Text,
    Secondary,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum TextSize {
    #[default]
    Standard,
    Large,
    Larger,
}
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    #[default]
    Obsidian,
    Light,
    Sepia,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Shelf {
    pub id: String,
    pub name: String,
    pub books: Vec<String>,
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
