//! Behaviour shared by every page: translation, language buttons, offline notice and the tool menu.
use crate::{dom::*, preferences::{self, say, thai}};
use web_sys::HtmlElement;

pub fn start() {
    for button in all("[data-language]") {
        let language = attr(&button, "data-language");
        on(&button, "click", move |_| preferences::set("language", &language));
    }
    if ["taithai-tool", "taithai-movie"].iter().any(|class| body().class_list().contains(class)) {
        add_tool_menu();
    }
    for year in all("#footerYear") {
        year.set_text_content(Some(&js_sys::Date::new_0().get_full_year().to_string()));
    }
    preferences::watch(translate);
    connection();
    for name in ["online", "offline"] {
        on(&window(), name, |_| connection());
    }
}

fn translate() {
    let language = if thai() { "data-th" } else { "data-en" };
    for element in all("[data-th][data-en]") {
        element.set_text_content(Some(&attr(&element, language)));
    }
    for element in all("[data-lang]") {
        element.set_hidden((attr(&element, "data-lang") == "th") != thai());
    }
    for button in all("[data-language]") {
        set_attr(&button, "aria-pressed", &((attr(&button, "data-language") == "th") == thai()).to_string());
    }
    if let Some(heading) = all(".site-page h1 [data-th]").first() {
        document().set_title(&format!("{} · Taithai", text(heading)));
    }
}
fn connection() {
    let online = window().navigator().on_line();
    for note in all("#offlineNotice, .site-utility__offline") {
        note.set_hidden(online);
    }
}

fn add_tool_menu() {
    const MOVIES: (&str, &str, &str, &str) = ("/rust/Movie-Memory/settings/", "ตั้งค่า Movie Memory", "Movie Memory settings", r#"<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4"/>"#);
    const LINKS: [(&str, &str, &str, &str); 5] = [
        ("/rust/", "แอปทั้งหมด", "All apps", r#"<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>"#),
        ("/rust/settings/", "ตั้งค่าเว็บไซต์", "Site settings", r#"<path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM9 3h6l1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z"/>"#),
        ("/account/", "บัญชี", "Account", r#"<circle cx="12" cy="8" r="4"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>"#),
        ("/rust/help/", "ช่วยเหลือ", "Help", r#"<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 .5c0 2-2.5 2-2.5 4M12 17h.01"/>"#),
        ("/support/", "แจ้งปัญหา", "Report a problem", r#"<path d="M21 11.5a8.4 8.4 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.4 8.4 0 0 1-3.8-.9L3 21l1.9-5.7a8.4 8.4 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.4 8.4 0 0 1 3.8-.9h.5a8.5 8.5 0 0 1 8 8v.5Z"/>"#),
    ];
    let links: String = LINKS
        .iter()
        .chain(body().class_list().contains("taithai-movie").then_some(&MOVIES))
        .map(|(href, th, en, icon)| {
            format!(r#"<a href="{href}"><svg class="site-utility__icon" viewBox="0 0 24 24" width="18" height="18" stroke-width="1.5" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">{icon}</svg><span class="site-utility__label" data-th="{th}" data-en="{en}"></span></a>"#)
        })
        .collect();
    let nav: HtmlElement = make("nav", "");
    nav.set_class_name("site-utility");
    // Fixed markup from this file only.
    nav.set_inner_html(&format!(
        r#"<div class="site-utility__links">{links}</div><p class="site-utility__offline" role="status" hidden data-th="ขณะนี้ออฟไลน์ เครื่องมือที่ต้องเชื่อมต่ออินเทอร์เน็ตอาจใช้งานไม่ได้ กรุณาเชื่อมต่อก่อนส่งข้อมูล" data-en="You are offline. Tools that need the internet may be unavailable. Reconnect before sending data."></p>"#
    ));
    // The chat fills the window, so its menu sits on top and the page makes room for it.
    let chat = body().class_list().contains("tt-chat");
    let _ = if chat { body().prepend_with_node_1(&nav) } else { body().append_with_node_1(&nav) };
    let measure = {
        let nav = nav.clone();
        move || {
            if chat {
                style(&body(), "--tt-utility-height", &format!("{}px", nav.get_bounding_client_rect().height()));
            }
        }
    };
    let resized = measure.clone();
    for name in ["resize", "online", "offline"] {
        let resized = resized.clone();
        on(&window(), name, move |_| after(0, resized.clone()));
    }
    preferences::watch(move || {
        set_attr(&nav, "aria-label", say("เมนู Taithai Apps", "Taithai Apps navigation"));
        // The labels are translated in the same round.
        after(0, measure.clone());
    });
}
