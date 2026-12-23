//! Applies and saves appearance preferences, in step with the original site and other tabs.
use crate::dom::{load, on, root, save, set_attr, window};
use std::{cell::{Cell, RefCell}, rc::Rc};
use taithai_core::preferences::{LANGUAGE_KEY, Preferences, STORAGE_KEY};
use wasm_bindgen::JsCast;
use web_sys::StorageEvent;

thread_local! {
    static STATE: RefCell<Preferences> = RefCell::new(Preferences::defaults(false));
    static PERSISTED: Cell<bool> = const { Cell::new(true) };
    static LISTENERS: RefCell<Vec<Rc<dyn Fn()>>> = const { RefCell::new(Vec::new()) };
}

fn defaults() -> Preferences {
    let language = window().navigator().language().unwrap_or_default().to_lowercase();
    Preferences::defaults(language == "th" || language.starts_with("th-"))
}
fn read() -> Preferences {
    let mut saved = load(STORAGE_KEY).and_then(|json| Preferences::from_backup(&json)).unwrap_or_else(defaults);
    // Older pages store only the language, so that key wins.
    if let Some(language) = load(LANGUAGE_KEY) {
        saved.set("language", &language);
    }
    saved
}
fn media(query: &str) -> bool {
    window().match_media(query).ok().flatten().is_some_and(|list| list.matches())
}

pub fn get(key: &str) -> String {
    STATE.with_borrow(|state| state.get(key).unwrap_or_default().to_owned())
}
pub fn thai() -> bool {
    get("language") == "th"
}
pub fn say<'a>(th: &'a str, en: &'a str) -> &'a str {
    if thai() { th } else { en }
}
pub fn dark() -> bool {
    match get("theme").as_str() {
        "system" => media("(prefers-color-scheme: dark)"),
        theme => theme == "dark",
    }
}
pub fn reduced_motion() -> bool {
    get("reduceMotion") == "reduce" || media("(prefers-reduced-motion: reduce)")
}
pub fn persisted() -> bool {
    PERSISTED.get()
}
pub fn backup() -> String {
    STATE.with_borrow(|state| state.to_backup(true))
}

pub fn set(key: &str, value: &str) {
    if STATE.with_borrow_mut(|state| state.set(key, value)) {
        store();
    }
}
pub fn import(json: &str) -> bool {
    let Some(next) = Preferences::from_backup(json) else { return false };
    STATE.set(next);
    store();
    true
}
pub fn reset() {
    STATE.set(defaults());
    store();
}
fn store() {
    let (json, language) = STATE.with_borrow(|state| (state.to_backup(false), state.language.clone()));
    PERSISTED.set(save(STORAGE_KEY, &json) && save(LANGUAGE_KEY, &language));
    changed();
}

/// Runs now and after every change, including changes made in another tab.
pub fn watch(run: impl Fn() + 'static) {
    run();
    LISTENERS.with_borrow_mut(|list| list.push(Rc::new(run)));
}
fn changed() {
    apply();
    let listeners = LISTENERS.with_borrow(Clone::clone);
    for run in listeners {
        run();
    }
}
fn apply() {
    let root = root();
    let theme = if dark() { "dark" } else { "light" };
    for (name, value) in [
        ("data-theme", theme),
        ("data-accent", &get("accent")),
        ("data-font-size", &get("fontSize")),
        ("data-motion", if reduced_motion() { "reduce" } else { "default" }),
        ("lang", &get("language")),
    ] {
        set_attr(&root, name, value);
    }
    crate::dom::style(&root, "color-scheme", theme);
}

pub fn start() {
    PERSISTED.set(crate::dom::storage().is_some());
    STATE.set(read());
    apply();
    for query in ["(prefers-color-scheme: dark)", "(prefers-reduced-motion: reduce)"] {
        if let Ok(Some(list)) = window().match_media(query) {
            on(&list, "change", |_| changed());
        }
    }
    on(&window(), "storage", |event| {
        let key = event.unchecked_ref::<StorageEvent>().key();
        if key.as_deref().is_none_or(|key| key == STORAGE_KEY || key == LANGUAGE_KEY) {
            STATE.set(read());
            changed();
        }
    });
}
