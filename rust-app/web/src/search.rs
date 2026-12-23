//! Header search over listed apps and public accounts.
use crate::{account, discovery, dom::*, preferences::{self, say, thai}};
use std::{cell::{Cell, RefCell}, rc::Rc};
use taithai_core::{catalog::Settings, routes::rust_href, search::{self, Profile}};
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::{JsFuture, spawn_local};
use web_sys::{HtmlAnchorElement, HtmlElement, HtmlInputElement, KeyboardEvent, Node, RequestInit, Response};

const ENDPOINT: &str = "https://taithai-app.netlify.app/api/social/?action=search&limit=8&q=";

#[derive(Clone, Copy, PartialEq)]
enum Load {
    Idle,
    Busy,
    Failed,
}

struct Search {
    form: HtmlElement,
    input: HtmlInputElement,
    popup: HtmlElement,
    settings: RefCell<Option<Settings>>,
    people: RefCell<Vec<Profile>>,
    apps_load: Cell<Load>,
    people_load: Cell<Load>,
    generation: Cell<u32>,
    active: Cell<Option<usize>>,
}

pub fn start() {
    let Some(host) = all(".site-header-inner, header .header-inner").into_iter().next() else { return };
    let form: HtmlElement = make("form", "");
    form.set_class_name("site-search");
    set_attr(&form, "role", "search");
    // Fixed markup; results are added as text below.
    form.set_inner_html(r#"<label class="site-search-label" for="siteSearch" data-th="ค้นหาแอปและบัญชี" data-en="Search apps and accounts"></label><svg viewBox="0 0 24 24" aria-hidden="true" class="site-search-icon"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg><input id="siteSearch" type="search" maxlength="80" autocomplete="off" spellcheck="false" role="combobox" aria-autocomplete="list" aria-haspopup="listbox" aria-expanded="false" aria-controls="siteSearchList"><button type="button" class="site-search-clear" hidden>×</button><div class="site-search-popup" hidden><div class="site-search-results" id="siteSearchList" role="listbox"></div><p class="site-search-status" role="status" aria-live="polite"></p><button type="button" class="site-search-retry" hidden data-th="ลองอีกครั้ง" data-en="Try again"></button><p class="site-search-privacy" data-th="แสดงเฉพาะแอปที่เปิดให้ค้นหาและโปรไฟล์สาธารณะ" data-en="Only discoverable apps and published public profiles are shown."></p><a class="site-search-community" href="/community/" data-th="เปิดชุมชน" data-en="Open community"></a></div>"#);
    let tools = within(&host, ".header-tools, .header-actions").into_iter().next();
    let _ = host.insert_before(&form, tools.as_deref().map(|tools| tools.unchecked_ref::<Node>()));

    let app = Rc::new(Search {
        input: by_id("siteSearch"),
        popup: within(&form, ".site-search-popup").remove(0),
        form,
        settings: RefCell::default(),
        people: RefCell::default(),
        apps_load: Cell::new(Load::Idle),
        people_load: Cell::new(Load::Idle),
        generation: Cell::new(0),
        active: Cell::new(None),
    });
    let bind = |target: &HtmlElement, name: &str, run: fn(&Rc<Search>)| {
        let app = app.clone();
        on(target, name, move |_| run(&app));
    };
    bind(&app.input, "input", |app| app.search(250));
    bind(&app.input, "focus", |app| {
        if !app.query().is_empty() {
            app.popup.set_hidden(false);
            app.render();
        }
    });
    bind(&app.part(".site-search-clear"), "click", |app| {
        app.input.set_value("");
        app.search(0);
        let _ = app.input.focus();
    });
    bind(&app.part(".site-search-retry"), "click", |app| app.search(0));
    on(&app.form, "submit", {
        let app = app.clone();
        move |event| {
            event.prevent_default();
            app.open_active();
        }
    });
    on(&app.input, "keydown", {
        let app = app.clone();
        move |event| {
            let key: &KeyboardEvent = event.unchecked_ref();
            if key.is_composing() || app.popup.hidden() {
                return;
            }
            match key.key().as_str() {
                "ArrowDown" => app.step(1),
                "ArrowUp" => app.step(-1),
                "Escape" => app.close(),
                _ => return,
            }
            event.prevent_default();
        }
    });
    for name in ["pointerdown", "focusin"] {
        let app = app.clone();
        on(&document(), name, move |event| {
            let inside = event.target().is_some_and(|target| app.form.contains(target.dyn_ref::<Node>()));
            if !inside {
                app.close();
            }
        });
    }
    preferences::watch(move || {
        app.input.set_placeholder(say("ค้นหาแอป หรือ @ชื่อผู้ใช้", "Search apps or @username"));
        set_attr(&app.part(".site-search-clear"), "aria-label", say("ล้างคำค้นหา", "Clear search"));
        for element in within(&app.form, "[data-th][data-en]") {
            element.set_text_content(Some(&attr(&element, if thai() { "data-th" } else { "data-en" })));
        }
        app.render();
    });
}

impl Search {
    fn part(&self, selector: &str) -> HtmlElement {
        within(&self.form, selector).remove(0)
    }
    fn query(&self) -> String {
        search::normalize(&self.input.value())
    }
    fn close(&self) {
        self.popup.set_hidden(true);
        set_attr(&self.input, "aria-expanded", "false");
        self.select(None);
    }

    fn search(self: &Rc<Self>, delay: i32) {
        let generation = self.generation.get() + 1;
        self.generation.set(generation);
        self.people.borrow_mut().clear();
        self.people_load.set(Load::Idle);
        let query = self.query();
        if query.is_empty() {
            self.part(".site-search-clear").set_hidden(true);
            self.close();
            return;
        }
        self.popup.set_hidden(false);
        if self.settings.borrow().is_none() && self.apps_load.get() != Load::Busy {
            self.apps_load.set(Load::Busy);
            let app = self.clone();
            spawn_local(async move {
                let settings = discovery::load_settings().await;
                app.apps_load.set(if settings.is_some() { Load::Idle } else { Load::Failed });
                app.settings.replace(settings);
                app.render();
            });
        }
        if let Some(name) = search::account_query(&query) {
            self.people_load.set(Load::Busy);
            let app = self.clone();
            after(delay, move || {
                if app.generation.get() != generation {
                    return;
                }
                spawn_local(async move {
                    let found = find_people(&name).await;
                    if app.generation.get() != generation {
                        return;
                    }
                    app.people_load.set(if found.is_some() { Load::Idle } else { Load::Failed });
                    app.people.replace(found.unwrap_or_default());
                    app.render();
                });
            });
        }
        self.render();
    }

    fn render(self: &Rc<Self>) {
        let query = self.query();
        self.part(".site-search-clear").set_hidden(query.is_empty());
        if self.popup.hidden() {
            return;
        }
        let list = self.part(".site-search-results");
        list.set_text_content(None);
        self.select(None);
        let owner = account::current().is_some_and(|user| user.owner());
        let apps = self.settings.borrow().as_ref().map(|settings| search::apps(settings, &query, owner)).unwrap_or_default();
        let people = self.people.borrow();
        let mut count = 0;
        let app_rows: Vec<_> = apps
            .iter()
            .map(|app| {
                let (name, other) = if thai() { (app.th, app.en) } else { (app.en, app.th) };
                (rust_href(app.href), "t.".to_owned(), name.to_owned(), other.to_owned())
            })
            .collect();
        let people_rows: Vec<_> = people
            .iter()
            .map(|person| {
                let name = if person.display_name.trim().is_empty() { &person.handle } else { &person.display_name };
                let mark = name.trim().chars().take(1).flat_map(char::to_uppercase).collect();
                (format!("/profile/?uid={}", js_sys::encode_uri_component(&person.uid)), mark, name.clone(), format!("@{}", person.handle))
            })
            .collect();
        for (title, rows) in [(say("แอป", "Apps"), app_rows), (say("บัญชีสาธารณะ", "Public accounts"), people_rows)] {
            if rows.is_empty() {
                continue;
            }
            let group = node("div", "", "site-search-group");
            set_attr(&group, "role", "group");
            set_attr(&group, "aria-label", title);
            let _ = group.append_child(&node("p", title, "site-search-group-label"));
            for (href, mark, name, meta) in rows {
                let option: HtmlAnchorElement = make("a", "");
                option.set_class_name("site-search-option");
                option.set_id(&format!("siteSearchOption{count}"));
                option.set_tab_index(-1);
                option.set_href(&href);
                set_attr(&option, "role", "option");
                set_attr(&option, "aria-selected", "false");
                let avatar = node("span", &mark, "site-search-avatar");
                set_attr(&avatar, "aria-hidden", "true");
                let words = node("span", "", "site-search-words");
                let _ = words.append_with_node_2(&node("span", &name, "site-search-name"), &node("span", &meta, "site-search-meta"));
                let _ = option.append_with_node_2(&avatar, &words);
                let (app, index) = (self.clone(), count);
                on(&option, "pointermove", move |_| app.select(Some(index)));
                let _ = group.append_child(&option);
                count += 1;
            }
            let _ = list.append_child(&group);
        }

        let mut notes = Vec::new();
        match self.apps_load.get() {
            Load::Busy => notes.push(say("กำลังโหลดรายการแอป…", "Loading apps…").to_owned()),
            Load::Failed => notes.push(say("โหลดรายการแอปไม่สำเร็จ", "The app list could not load.").to_owned()),
            Load::Idle => {}
        }
        match self.people_load.get() {
            Load::Busy => notes.push(say("กำลังค้นหาบัญชี…", "Finding accounts…").to_owned()),
            Load::Failed => notes.push(say("ค้นหาบัญชีไม่สำเร็จ ลองอีกครั้งได้", "Account search could not load. You can retry.").to_owned()),
            Load::Idle => {}
        }
        if notes.is_empty() {
            notes.push(if count > 0 {
                if thai() { format!("{count} ผลลัพธ์") } else { format!("{count} results") }
            } else {
                say("ไม่พบผลลัพธ์ ลองใช้ชื่ออื่น", "No results. Try another name.").to_owned()
            });
        }
        self.part(".site-search-status").set_text_content(Some(&notes.join(" ")));
        let failed = self.apps_load.get() == Load::Failed || self.people_load.get() == Load::Failed;
        self.part(".site-search-retry").set_hidden(!failed);
        set_attr(&self.input, "aria-expanded", "true");
    }

    fn options(&self) -> Vec<HtmlElement> {
        within(&self.popup, ".site-search-option")
    }
    fn step(&self, by: isize) {
        let count = self.options().len() as isize;
        if count > 0 {
            let next = self.active.get().map_or(if by > 0 { 0 } else { count - 1 }, |index| (index as isize + by).rem_euclid(count));
            self.select(Some(next as usize));
        }
    }
    fn select(&self, active: Option<usize>) {
        self.active.set(active);
        let _ = self.input.remove_attribute("aria-activedescendant");
        for (index, option) in self.options().iter().enumerate() {
            let selected = active == Some(index);
            set_attr(option, "aria-selected", &selected.to_string());
            if selected {
                set_attr(&self.input, "aria-activedescendant", &option.id());
            }
        }
    }
    fn open_active(&self) {
        if let Some(option) = self.options().get(self.active.get().unwrap_or(0)) {
            option.click();
        }
    }
}

fn node(tag: &str, text: &str, class: &str) -> HtmlElement {
    let element: HtmlElement = make(tag, text);
    element.set_class_name(class);
    element
}

async fn find_people(name: &str) -> Option<Vec<Profile>> {
    let headers = web_sys::Headers::new().ok()?;
    if account::current().is_some_and(|user| user.verified)
        && let Ok(Some((_, token))) = account::token().await
    {
        headers.set("Authorization", &format!("Bearer {token}")).ok()?;
    }
    let options = RequestInit::new();
    options.set_headers(&headers);
    options.set_credentials(web_sys::RequestCredentials::Omit);
    let url = format!("{ENDPOINT}{}", js_sys::encode_uri_component(name));
    let response: Response = JsFuture::from(window().fetch_with_str_and_init(&url, &options)).await.ok()?.unchecked_into();
    if !response.ok() {
        return None;
    }
    search::profiles(&JsFuture::from(response.text().ok()?).await.ok()?.as_string()?)
}
