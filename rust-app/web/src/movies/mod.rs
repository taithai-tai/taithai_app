//! Movie Memory: one module per screen, over the shared collection in `store`.
mod add;
mod detail;
mod home;
mod pages;
mod picks;
mod prefs;
mod story;
mod store;
mod tickets;
mod tmdb;

use crate::dom::*;
use taithai_core::movies::{CINEMA, stars};
use web_sys::{HtmlDialogElement, HtmlElement, HtmlInputElement};

const HOME: &str = "/rust/Movie-Memory/";
const FLASH: &str = "movie_memory_flash";

pub fn start(page: &str) {
    prefs::start();
    match page {
        "movies" => home::start(),
        "movie-dashboard" => pages::dashboard(),
        "movie-game" => pages::game(),
        "movie-profile" => pages::profile(),
        "movie-install" => pages::install(),
        "movie-settings" => prefs::settings_page(),
        "movie-recommendations" => picks::start(),
        _ => {}
    }
}

fn element(id: &str) -> HtmlElement {
    by_id(id)
}
fn write(id: &str, text: &str) {
    element(id).set_text_content(Some(text));
}
/// `html` must be built with [`esc`] around everything that is not from this code.
fn fill(id: &str, html: &str) {
    element(id).set_inner_html(html);
}
fn click(id: &str, run: impl Fn() + 'static) {
    on(&element(id), "click", move |_| run());
}
/// Value of an input, select or textarea.
fn value(id: &str) -> String {
    let value = js_sys::Reflect::get(&element(id), &"value".into());
    value.ok().and_then(|value| value.as_string()).unwrap_or_default()
}
fn set_value(id: &str, value: &str) {
    let _ = js_sys::Reflect::set(&element(id), &"value".into(), &value.into());
}
fn disable(id: &str, disabled: bool) {
    let _ = js_sys::Reflect::set(&element(id), &"disabled".into(), &disabled.into());
}
fn toggle(element: &HtmlElement, class: &str, on: bool) {
    let _ = element.class_list().toggle_with_force(class, on);
}
fn input(id: &str) -> HtmlInputElement {
    by_id(id)
}
fn dialog(id: &str) -> HtmlDialogElement {
    by_id(id)
}
/// What was clicked inside a list drawn from HTML.
fn clicked(event: &web_sys::Event, selector: &str) -> Option<HtmlElement> {
    use wasm_bindgen::JsCast;
    event.target()?.dyn_into::<web_sys::Element>().ok()?.closest(selector).ok()??.dyn_into().ok()
}
fn esc(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&#39;")
}
fn encode(text: &str) -> String {
    js_sys::encode_uri_component(text).into()
}

fn route() -> String {
    let path = window().location().pathname().unwrap_or_default();
    path.trim_end_matches('/').strip_prefix(HOME.trim_end_matches('/')).unwrap_or_default().trim_start_matches('/').to_owned()
}
fn query(name: &str) -> Option<String> {
    let search = window().location().search().unwrap_or_default();
    web_sys::UrlSearchParams::new_with_str(&search).ok()?.get(name).filter(|value| !value.is_empty())
}
fn go(path: &str) {
    let _ = window().location().assign(&format!("{HOME}{path}"));
}
fn go_movie(id: &str) {
    go(&format!("movie/?id={}", encode(id)));
}
/// Shows a message on the page that opens next.
fn flash(message: &str) {
    if let Ok(Some(storage)) = window().session_storage() {
        let _ = storage.set_item(FLASH, message);
    }
}
fn show_flash() {
    if let Ok(Some(storage)) = window().session_storage()
        && let Ok(Some(message)) = storage.get_item(FLASH)
    {
        let _ = storage.remove_item(FLASH);
        after(120, move || toast(&message));
    }
}
/// Shows a dialog as the whole page.
fn open_page(id: &str) {
    toggle(&body(), "route-page", true);
    let dialog = dialog(id);
    if let Ok(Some(back)) = dialog.query_selector(".close-modal-btn") {
        back.set_text_content(Some("←"));
        set_attr(&back, "title", "กลับ");
    }
    if !dialog.open() {
        dialog.show();
    }
}

fn long_date(date: &str, language: &str) -> Option<String> {
    let time = js_sys::Date::new(&format!("{date}T12:00:00").into());
    if time.get_time().is_nan() {
        return None;
    }
    let options = js_sys::Object::new();
    for (key, value) in [("day", "numeric"), ("month", "short"), ("year", "numeric")] {
        let _ = js_sys::Reflect::set(&options, &key.into(), &value.into());
    }
    Some(time.to_locale_date_string(language, &options).into())
}
fn show_date(date: &str) -> String {
    long_date(date, if prefs::thai() { "th-TH" } else { "en-GB" }).unwrap_or_else(|| prefs::word("date.unspecified").into())
}
/// "2026" is shown as 2569 in Thai.
fn show_year(year: &str) -> String {
    match year.parse::<u32>() {
        Ok(number) if prefs::thai() => (number + 543).to_string(),
        _ => year.to_owned(),
    }
}

/// Five buttons that step in half stars.
fn star_picker(picker: &'static str, field: &'static str, label: &'static str, changed: impl Fn(f64) + Clone + 'static) {
    for button in all(&format!("#{picker} .star-btn")) {
        let changed = changed.clone();
        let star: f64 = attr(&button, "data-star").parse().unwrap_or(0.0);
        on(&button, "click", move |_| {
            let rating = if value(field).parse() == Ok(star - 0.5) { star } else { star - 0.5 };
            show_stars(picker, field, label, rating);
            changed(rating);
        });
    }
}
fn show_stars(picker: &str, field: &str, label: &str, rating: f64) {
    set_value(field, &rating.to_string());
    write(label, &format!("{rating} / 5"));
    for (index, button) in all(&format!("#{picker} .star-btn")).into_iter().enumerate() {
        let star = index as f64 + 1.0;
        let (full, half) = (rating >= star, rating == star - 0.5);
        toggle(&button, "active", full);
        toggle(&button, "half", half);
        button.set_text_content(Some(if full || half { "★" } else { "☆" }));
        set_attr(&button, "aria-pressed", &(full || half).to_string());
    }
}
fn picture(url: &str, title: &str) -> String {
    format!(r#"<img src="{}" alt="{}" loading="lazy" decoding="async">"#, esc(url), esc(title))
}
