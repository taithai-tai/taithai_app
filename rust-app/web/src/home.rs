//! The app directory: listing, search, categories and recently opened tools.
use crate::{account::{self, User}, discovery, dom::*, preferences::{self, dark, reduced_motion, say, thai}};
use std::{cell::{Cell, RefCell}, rc::Rc};
use taithai_core::{catalog::Settings, routes::original_path};
use wasm_bindgen::{JsCast, JsValue};
use wasm_bindgen_futures::spawn_local;
use web_sys::{HtmlAnchorElement, HtmlButtonElement, HtmlElement, HtmlInputElement, MouseEvent};

const HISTORY_KEY: &str = "taithai.recentPublicTools.v1";

#[derive(Default)]
struct Home {
    settings: RefCell<Option<Settings>>,
    failed: Cell<bool>,
    request: Cell<u32>,
    category: RefCell<String>,
}

pub fn start() {
    let home = Rc::new(Home { category: RefCell::new("all".into()), ..Home::default() });
    home.restore_search();

    let bind = |id: &str, name: &str, run: fn(&Rc<Home>)| {
        let home = home.clone();
        on(&by_id::<HtmlElement>(id), name, move |_| run(&home));
    };
    bind("themeSwitch", "click", |_| preferences::set("theme", if dark() { "light" } else { "dark" }));
    bind("languageSwitch", "click", |_| preferences::set("language", if thai() { "en" } else { "th" }));
    bind("reloadAppCatalog", "click", Home::refresh);
    bind("appSearch", "input", |home| home.search_changed());
    bind("clearAppSearch", "click", |home| {
        search().set_value("");
        home.search_changed();
        let _ = search().focus();
    });
    bind("clearRecentApps", "click", |home| {
        if let Some(storage) = storage() {
            let _ = storage.remove_item(HISTORY_KEY);
        }
        home.show_recent();
        let _ = search().focus();
    });
    for button in all("[data-category-filter]") {
        let (home, button_) = (home.clone(), button.clone());
        on(&button, "click", move |_| home.choose_category(&button_));
    }
    for card in all(".apps-grid > .app-card, .toolkit-item") {
        on(&card.clone(), "click", move |_| remember(&card));
    }
    for key in all(".toolkit-item") {
        let key_ = key.clone();
        on(&key, "pointermove", move |event| {
            if reduced_motion() {
                return;
            }
            let (mouse, rect): (&MouseEvent, _) = (event.unchecked_ref(), key_.get_bounding_client_rect());
            style(&key_, "--light-x", &format!("{}px", f64::from(mouse.client_x()) - rect.left()));
            style(&key_, "--light-y", &format!("{}px", f64::from(mouse.client_y()) - rect.top()));
        });
    }
    // The owner can change what is listed at any time, so check again on return.
    for name in ["focus", "online"] {
        let home = home.clone();
        on(&window(), name, move |_| home.refresh());
    }

    account::start_bar({
        let home = home.clone();
        move |user| {
            welcome(user);
            home.publish();
        }
    });
    preferences::watch({
        let home = home.clone();
        move || {
            update_controls();
            welcome(account::current());
            home.publish();
        }
    });
    home.refresh();
}

fn search() -> HtmlInputElement {
    by_id("appSearch")
}
fn cards() -> Vec<HtmlElement> {
    all(".apps-grid > .app-card")
}
fn listed(card: &HtmlElement) -> bool {
    attr(card, "data-catalog-visible") == "true"
}

impl Home {
    fn refresh(self: &Rc<Self>) {
        let request = self.request.get() + 1;
        self.request.set(request);
        let retry: HtmlButtonElement = by_id("reloadAppCatalog");
        retry.set_disabled(true);
        let home = self.clone();
        spawn_local(async move {
            let settings = discovery::load_settings().await;
            if home.request.get() != request {
                return;
            }
            home.failed.set(settings.is_none());
            home.settings.replace(settings);
            retry.set_disabled(false);
            home.publish();
        });
    }

    fn publish(&self) {
        let owner = account::current().is_some_and(|user| user.owner());
        let settings = self.settings.borrow();
        let mut total = 0;
        let mut shortcuts = 0;
        for card in all("[data-app]") {
            let id = attr(&card, "data-app");
            let show = settings.as_ref().is_some_and(|settings| settings.listed_on_home(&id, owner));
            set_attr(&card, "data-catalog-visible", &show.to_string());
            if card.class_list().contains("toolkit-item") {
                card.set_hidden(!show);
                shortcuts += u32::from(show);
            } else {
                total += u32::from(show);
            }
        }
        let ready = settings.is_some();
        let directory: HtmlElement = by_id("appDirectory");
        set_attr(&directory, "data-catalog-pending", &(!ready).to_string());
        directory.set_hidden(!ready);
        for toolkit in all(".toolkit") {
            toolkit.set_hidden(shortcuts == 0);
        }
        for hero in all(".hero") {
            let _ = hero.class_list().toggle_with_force("hero-tools-empty", shortcuts == 0);
        }
        for number in all(".stat-num") {
            number.set_text_content(Some(&if ready { total.to_string() } else { "—".into() }));
        }
        by_id::<HtmlElement>("appCatalogEmpty").set_hidden(!ready || total > 0);
        by_id::<HtmlElement>("appCatalogError").set_hidden(!self.failed.get());
        drop(settings);
        self.filter();
    }

    fn filter(&self) {
        let query = search().value().trim().to_lowercase();
        let ready = self.settings.borrow().is_some();
        let cards = cards();
        let available: Vec<&HtmlElement> = cards.iter().filter(|card| listed(card)).collect();
        let has = |category: &str| available.iter().any(|card| attr(card, "data-category") == category);
        if ready && *self.category.borrow() != "all" && !has(&self.category.borrow()) {
            self.category.replace("all".into());
        }
        let category = self.category.borrow().clone();
        for button in all("[data-category-filter]") {
            let key = attr(&button, "data-category-filter");
            button.set_hidden(available.is_empty() || (key != "all" && !has(&key)));
            set_attr(&button, "aria-pressed", &(key == category).to_string());
        }
        let mut count = 0;
        for card in &cards {
            let show = listed(card)
                && (category == "all" || attr(card, "data-category") == category)
                && searchable(card).contains(&query);
            card.set_hidden(!show);
            count += u32::from(show);
        }
        let total = available.len();
        by_id::<HtmlElement>("clearAppSearch").set_hidden(query.is_empty());
        by_id::<HtmlElement>("appSearchEmpty").set_hidden(total == 0 || count > 0);
        search().set_disabled(total == 0);
        let status = if self.failed.get() {
            say("รายการแอปยังไม่พร้อม", "The app collection is unavailable").to_owned()
        } else if !ready {
            say("กำลังโหลดรายการแอป", "Loading the app collection").to_owned()
        } else if query.is_empty() && category == "all" {
            if thai() { format!("{total} แอป พร้อมให้เลือกใช้") } else { format!("{total} apps to choose from") }
        } else if thai() {
            format!("พบ {count} จาก {total} แอป")
        } else {
            format!("{count} of {total} apps")
        };
        by_id::<HtmlElement>("appSearchCount").set_text_content(Some(&status));
        self.show_recent();
    }

    fn choose_category(&self, button: &HtmlElement) {
        let next = attr(button, "data-category-filter");
        let previous = all("[data-category-filter][aria-pressed='true']").into_iter().next();
        // Slides the raised plate from the previous button when both are on one row.
        if let Some(previous) = previous.filter(|previous| previous.offset_width() > 0 && button.offset_width() > 0) {
            let same_row = previous.offset_top() == button.offset_top();
            let from = if same_row { previous.offset_left() - button.offset_left() } else { 0 };
            let ratio = if same_row { f64::from(previous.offset_width()) / f64::from(button.offset_width()) } else { 1.0 };
            style(button, "--slide-from", &format!("{from}px"));
            style(button, "--slide-ratio", &ratio.to_string());
        }
        self.category.replace(next);
        self.search_changed();
    }

    /// Kept in the history entry so Back returns to the same results.
    fn search_changed(&self) {
        let state = js_sys::Object::new();
        let _ = js_sys::Reflect::set(&state, &"directoryQuery".into(), &search().value().into());
        let _ = js_sys::Reflect::set(&state, &"directoryCategory".into(), &self.category.borrow().as_str().into());
        if let Ok(history) = window().history() {
            let _ = history.replace_state_with_url(&state, "", None);
        }
        self.filter();
    }
    fn restore_search(&self) {
        let state = window().history().and_then(|history| history.state()).unwrap_or(JsValue::NULL);
        let read = |key: &str| js_sys::Reflect::get(&state, &key.into()).ok().and_then(|value| value.as_string());
        if let Some(query) = read("directoryQuery") {
            search().set_value(&query);
        }
        if let Some(category) = read("directoryCategory") {
            self.category.replace(category);
        }
    }

    fn show_recent(&self) {
        let list: HtmlElement = by_id("recentAppLinks");
        list.set_text_content(None);
        let cards = cards();
        let mut any = false;
        for path in recent() {
            let Some(card) = cards.iter().find(|card| shareable(card) && original_path(&href(card)) == path) else { continue };
            let name = within(card, ".app-name").first().map(|name| text(name)).unwrap_or_default();
            let link: HtmlAnchorElement = make("a", &name);
            link.set_href(&href(card));
            let _ = list.append_child(&link);
            any = true;
        }
        let browsing = *self.category.borrow() == "all" && search().value().trim().is_empty();
        by_id::<HtmlElement>("recentApps").set_hidden(!any || !browsing);
    }
}

/// Both languages, so a search still matches after switching.
fn searchable(card: &HtmlElement) -> String {
    let mut words = text(card);
    for part in within(card, "[data-th][data-en]") {
        words += &format!(" {} {}", attr(&part, "data-th"), attr(&part, "data-en"));
    }
    words.to_lowercase()
}
fn href(card: &HtmlElement) -> String {
    attr(card, "href")
}
fn shareable(card: &HtmlElement) -> bool {
    listed(card) && !matches!(attr(card, "data-app").as_str(), "private-drive" | "meemon")
}
fn recent() -> Vec<String> {
    let saved = load(HISTORY_KEY).and_then(|json| serde_json::from_str::<Vec<String>>(&json).ok());
    saved.unwrap_or_default().into_iter().take(4).collect()
}
fn remember(card: &HtmlElement) {
    if !shareable(card) {
        return;
    }
    let path = original_path(&href(card)).to_owned();
    let mut paths = recent();
    paths.retain(|old| *old != path);
    paths.insert(0, path);
    paths.truncate(4);
    save(HISTORY_KEY, &serde_json::json!(paths).to_string());
}

fn update_controls() {
    document().set_title("Taithai Apps");
    let language: HtmlElement = by_id("languageSwitch");
    language.set_title(say("เปลี่ยนเป็นภาษาอังกฤษ", "Switch to Thai"));
    set_attr(&language, "aria-label", say("ไทย · เปลี่ยนเป็นภาษาอังกฤษ (EN)", "EN · Switch to Thai (ไทย)"));
    let theme: HtmlElement = by_id("themeSwitch");
    set_attr(&theme, "aria-checked", &dark().to_string());
    set_attr(&theme, "aria-label", say("โหมดมืด", "Dark mode"));
    theme.set_title(if dark() { say("ใช้โหมดสว่าง", "Switch to light mode") } else { say("ใช้โหมดมืด", "Switch to dark mode") });
    search().set_placeholder(say("กรองชื่อหรือคำอธิบาย", "Filter by name or description"));
    let updated: HtmlElement = by_id("updatedTodayLabel");
    updated.set_text_content(released(thai()).map(|date| {
        if thai() { format!("อัปเดตล่าสุด · {date} น. (เวลาไทย)") } else { format!("Last updated · {date} (Bangkok)") }
    }).as_deref());
}

fn welcome(user: Option<User>) {
    let card: HtmlElement = by_id("welcomeUserCard");
    style(&card, "display", if user.is_some() { "flex" } else { "none" });
    if let Some(user) = user {
        set_attr(&by_id("heroUserAvatar"), "src", &user.picture());
        by_id::<HtmlElement>("welcomeGreeting").set_text_content(Some(&format!("{}{}", say("บัญชี · ", "Account · "), user.label())));
        by_id::<HtmlElement>("welcomeEmail").set_text_content(Some(&user.email));
    }
}
