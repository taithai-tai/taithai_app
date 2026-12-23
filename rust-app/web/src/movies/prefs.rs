//! Movie Memory's own language, font, colour and layout, saved separately from the website's preferences.
use super::{click, element, toggle, write};
use crate::{dom::*, preferences};
use serde_json::{Map, Value, json};
use std::cell::RefCell;
use taithai_core::movie_words;
use wasm_bindgen::JsCast;
use web_sys::{HtmlElement, StorageEvent};

const KEY: &str = "mm_app_preferences_v1";
const VIEW_KEY: &str = "mm_view_mode";
pub const FILTER_KEY: &str = "mm_filter_settings_v1";
/// The first choice is the default.
const CHOICES: [(&str, &[&str]); 6] = [
    ("language", &["th", "en"]),
    ("font", &["system", "noto", "modern"]),
    ("accent", &["gold", "rose", "blue"]),
    ("density", &["comfortable", "compact"]),
    ("motion", &["system", "full", "reduced"]),
    ("defaultView", &["grid", "list", "ticket"]),
];

thread_local! {
    static STATE: RefCell<Map<String, Value>> = RefCell::new(read(&Value::Null));
    static LISTENERS: RefCell<Vec<std::rc::Rc<dyn Fn()>>> = const { RefCell::new(Vec::new()) };
}

fn read(saved: &Value) -> Map<String, Value> {
    let mut next = Map::new();
    for (key, choices) in CHOICES {
        let choice = saved[key].as_str().filter(|choice| choices.contains(choice)).unwrap_or(choices[0]);
        next.insert(key.into(), choice.into());
    }
    next.insert("rememberFilters".into(), saved["rememberFilters"].as_bool().unwrap_or(true).into());
    next
}
fn load_saved() {
    let saved = load(KEY).and_then(|json| serde_json::from_str(&json).ok()).unwrap_or_default();
    STATE.set(read(&saved));
}

pub fn get(key: &str) -> String {
    STATE.with_borrow(|state| state.get(key).and_then(Value::as_str).unwrap_or_default().to_owned())
}
pub fn remembers_filters() -> bool {
    STATE.with_borrow(|state| state.get("rememberFilters") == Some(&Value::Bool(true)))
}
pub fn thai() -> bool {
    get("language") == "th"
}
pub fn word(key: &str) -> &'static str {
    movie_words::word(key, thai())
}
/// False when the browser refuses to save. The choice still applies to this page.
pub fn set(key: &str, value: Value) -> bool {
    STATE.with_borrow_mut(|state| {
        let mut next = Value::Object(state.clone());
        next[key] = value;
        *state = read(&next);
    });
    let saved = save(KEY, &STATE.with_borrow(|state| Value::Object(state.clone()).to_string()));
    changed();
    saved
}
/// Runs now and after every change.
pub fn watch(run: impl Fn() + 'static) {
    run();
    LISTENERS.with_borrow_mut(|list| list.push(std::rc::Rc::new(run)));
}
fn changed() {
    apply();
    for run in LISTENERS.with_borrow(Clone::clone) {
        run();
    }
}

fn apply() {
    let root = root();
    for (name, key) in
        [("lang", "language"), ("data-mm-language", "language"), ("data-mm-font", "font"), ("data-mm-accent", "accent"), ("data-mm-density", "density"), ("data-mm-motion", "motion")]
    {
        set_attr(&root, name, &get(key));
    }
    let font = match get("font").as_str() {
        "noto" => r#""Noto Sans Thai", -apple-system, BlinkMacSystemFont, sans-serif"#,
        "modern" => r#""DM Sans", "Noto Sans Thai", -apple-system, BlinkMacSystemFont, sans-serif"#,
        _ => r#"-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "Noto Sans Thai", sans-serif"#,
    };
    let (main, light, second) = match get("accent").as_str() {
        "rose" => ("#ff375f", "#ff6482", "#bf5af2"),
        "blue" => ("#0a84ff", "#64d2ff", "#5e5ce6"),
        _ => ("#ff9f0a", "#ffd60a", "#ff7a00"),
    };
    for (name, value) in [
        ("--mm-font-family", font),
        ("--gold", main),
        ("--gold-light", light),
        ("--orange", second),
        ("--border-gold", &format!("{main}55")),
        ("--shadow-gold", &format!("0 12px 32px {main}26")),
    ] {
        style(&root, name, value);
    }
    save(VIEW_KEY, &get("defaultView"));
    if !remembers_filters() {
        forget_filters();
    }
    for element in all("[data-mm-i18n]") {
        element.set_text_content(Some(word(&attr(&element, "data-mm-i18n"))));
    }
    for element in all("[data-mm-i18n-html]") {
        element.set_inner_html(word(&attr(&element, "data-mm-i18n-html")));
    }
    for name in ["placeholder", "aria-label"] {
        let key = format!("data-mm-i18n-{name}");
        for element in all(&format!("[{key}]")) {
            set_attr(&element, name, word(&attr(&element, &key)));
        }
    }
    // The menu speaks the language of the page it is on.
    for label in all(".site-utility [data-th]") {
        label.set_text_content(Some(&attr(&label, if thai() { "data-th" } else { "data-en" })));
    }
}
pub fn forget_filters() -> bool {
    storage().is_some_and(|storage| storage.remove_item(FILTER_KEY).is_ok())
}

pub fn start() {
    load_saved();
    // The website's own preferences also set the page language, so this runs after them.
    preferences::watch(apply);
    on(&window(), "storage", |event| {
        if event.unchecked_ref::<StorageEvent>().key().as_deref() == Some(KEY) {
            load_saved();
            changed();
        }
    });
}

pub fn settings_page() {
    fn notify(key: &str, saved: bool) {
        write("settingsToast", word(if saved { key } else { "settings.sessionOnly" }));
        toggle(&element("settingsToast"), "show", true);
        after(1800, || toggle(&element("settingsToast"), "show", false));
    }
    let choices: Vec<HtmlElement> = all("[data-setting][data-value]");
    for button in &choices {
        let (key, value) = (attr(button, "data-setting"), attr(button, "data-value"));
        on(button, "click", move |_| notify("settings.saved", set(&key, json!(value))));
    }
    click("rememberFiltersSwitch", || notify("settings.saved", set("rememberFilters", json!(!remembers_filters()))));
    click("resetFiltersBtn", || {
        let done = forget_filters();
        notify(if done { "settings.filtersReset" } else { "settings.filtersFailed" }, true);
    });
    click("resetPreferencesBtn", || {
        STATE.set(read(&Value::Null));
        let done = storage().is_some_and(|storage| storage.remove_item(KEY).is_ok());
        changed();
        notify("settings.resetDone", done);
    });
    watch(move || {
        for button in &choices {
            set_attr(button, "aria-pressed", &(get(&attr(button, "data-setting")) == attr(button, "data-value")).to_string());
        }
        set_attr(&element("rememberFiltersSwitch"), "aria-checked", &remembers_filters().to_string());
    });
}
