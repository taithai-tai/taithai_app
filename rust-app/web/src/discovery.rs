//! Loads which apps are currently listed, then shows matching guides and links.
use crate::{account, dom::*, preferences::{self, say}};
use std::{cell::{Cell, RefCell}, rc::Rc};
use taithai_core::catalog::Settings;
use wasm_bindgen::{JsCast, JsValue};
use wasm_bindgen_futures::{JsFuture, spawn_local};
use web_sys::{HtmlElement, RequestCache, RequestInit, Response};

pub async fn load_settings() -> Option<Settings> {
    let options = RequestInit::new();
    options.set_cache(RequestCache::NoStore);
    let request = window().fetch_with_str_and_init("/api/app-access?visibility=1", &options);
    let response: Response = JsFuture::from(request).await.ok()?.unchecked_into();
    if !response.ok() {
        return None;
    }
    let body: JsValue = JsFuture::from(response.text().ok()?).await.ok()?;
    Settings::parse(&body.as_string()?)
}

struct State {
    settings: RefCell<Option<Settings>>,
    loading: Cell<bool>,
    changed: Box<dyn Fn(bool)>,
}

/// `changed` receives true once the list is known, false while it loads or after it fails.
pub fn start(changed: impl Fn(bool) + 'static) {
    let state = Rc::new(State { settings: RefCell::default(), loading: Cell::new(false), changed: Box::new(changed) });
    reload(&state);
    preferences::watch({
        let state = state.clone();
        move || render(&state)
    });
    account::watch(move |_| render(&state));
}

fn reload(state: &Rc<State>) {
    if state.loading.replace(true) {
        return;
    }
    state.settings.replace(None);
    render(state);
    let state = state.clone();
    spawn_local(async move {
        let settings = load_settings().await;
        state.settings.replace(settings);
        state.loading.set(false);
        render(&state);
    });
}

fn render(state: &Rc<State>) {
    let owner = account::current().is_some_and(|user| user.owner());
    let settings = state.settings.borrow();
    for item in all("[data-app-discovery]") {
        let id = attr(&item, "data-app-discovery");
        let listed = settings.as_ref().is_some_and(|settings| settings.discoverable(&id, owner));
        set_attr(&item, "data-listed", &listed.to_string());
        item.set_hidden(!listed);
    }
    for group in all("[data-app-discovery-group]") {
        group.set_hidden(within(&group, "[data-listed='true']").is_empty());
    }
    for owner_only in all("[data-owner-app-settings], [data-owner-app-settings] [data-owner-only]") {
        owner_only.set_hidden(!owner);
    }
    let failed = settings.is_none() && !state.loading.get();
    for status in all("[data-app-discovery-status]") {
        status.set_hidden(settings.is_some());
        status.set_class_name(if failed { "notice notice-error" } else { "notice" });
        status.set_text_content(Some(if failed {
            say("โหลดรายการแอปไม่สำเร็จ ลิงก์แอปยังไม่แสดง กรุณาลองอีกครั้ง ส่วนอื่นของหน้านี้ยังใช้งานได้", "The app list could not load, so app links remain hidden. Try again. The rest of this page is still available.")
        } else {
            say("กำลังโหลดรายการแอป…", "Loading the app list…")
        }));
        if failed {
            let retry: HtmlElement = make("button", say("ลองโหลดรายการแอปอีกครั้ง", "Retry the app list"));
            retry.set_class_name("button button-secondary");
            let state = state.clone();
            on(&retry, "click", move |_| reload(&state));
            let _ = status.append_child(&retry);
        }
    }
    (state.changed)(settings.is_some());
}
