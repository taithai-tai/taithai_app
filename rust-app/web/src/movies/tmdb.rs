//! The film catalogue (themoviedb.org), with the original site's public key.
use super::prefs;
use crate::dom::window;
use serde::{Deserialize, de::DeserializeOwned};
use taithai_core::{
    movie_picks::{Film, or_default},
    movies::title_key,
};
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::JsFuture;
use web_sys::{AbortSignal, RequestInit, Response, UrlSearchParams};

const KEY: &str = "a7ee9f0641a8225ed2d6f0693de8507d";
const API: &str = "https://api.themoviedb.org/3";
const IMAGES: &str = "https://image.tmdb.org/t/p/w500";
const PATIENCE: u32 = 6500;

#[derive(Deserialize)]
#[serde(default)]
pub struct Page {
    pub page: u32,
    pub total_pages: u32,
    pub results: Vec<Film>,
}
impl Default for Page {
    fn default() -> Self {
        Self { page: 1, total_pages: 1, results: Vec::new() }
    }
}
#[derive(Clone, Default, Deserialize)]
#[serde(default)]
pub struct Genre {
    pub id: u32,
    #[serde(deserialize_with = "or_default")]
    pub name: String,
}

pub fn poster(path: &str) -> String {
    let safe = path.starts_with('/') && !path.contains("..");
    if safe { format!("{IMAGES}{path}") } else { String::new() }
}

/// None when the site cannot be reached, answers with an error, or takes too long.
pub async fn fetch<T: DeserializeOwned>(url: &str, options: &RequestInit, patience: u32) -> Option<Result<T, String>> {
    options.set_signal(Some(&AbortSignal::timeout_with_u32(patience)));
    let response: Response = JsFuture::from(window().fetch_with_str_and_init(url, options)).await.ok()?.dyn_into().ok()?;
    let body = JsFuture::from(response.text().ok()?).await.ok()?.as_string()?;
    Some(if response.ok() { Ok(serde_json::from_str(&body).ok()?) } else { Err(body) })
}
pub async fn get<T: DeserializeOwned>(path: &str, extra: &[(&str, &str)]) -> Option<T> {
    get_in(if prefs::thai() { "th-TH" } else { "en-US" }, path, extra).await
}
pub async fn get_in<T: DeserializeOwned>(language: &str, path: &str, extra: &[(&str, &str)]) -> Option<T> {
    let query = UrlSearchParams::new().ok()?;
    for (name, value) in [("api_key", KEY), ("language", language)].iter().chain(extra) {
        query.set(name, value);
    }
    fetch(&format!("{API}{path}?{}", String::from(query.to_string())), &RequestInit::new(), PATIENCE).await?.ok()
}
pub async fn search(text: &str, page: u32) -> Option<Page> {
    get_in("th-TH", "/search/movie", &[("query", text), ("page", &page.to_string()), ("include_adult", "false")]).await
}

/// The catalogue number of a saved movie. Outer None means the catalogue could not be asked.
pub async fn identify(saved: Option<u32>, title: &str, release_date: &str) -> Option<Option<u32>> {
    if saved.is_some() {
        return Some(saved);
    }
    let key = title_key(title);
    let same = |film: &&Film| title_key(&film.title) == key || title_key(&film.original_title) == key;
    let year = release_date.get(..4).unwrap_or_default();
    let mut found = search(title, 1).await?.results;
    found.sort_by_key(|film| std::cmp::Reverse((same(&film), !year.is_empty() && film.release_date.starts_with(year))));
    Some(found.first().map(|film| film.id))
}

#[derive(Default, Deserialize)]
#[serde(default)]
pub struct Title {
    #[serde(deserialize_with = "or_default")]
    pub title: String,
}
