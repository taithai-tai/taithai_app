//! The collection page, and the account and people search in its header.
use super::*;
use crate::account::{self, User};
use std::cell::RefCell;
use taithai_core::movies::{Filter, Movie, count_by};
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::spawn_local;
use web_sys::{HtmlSelectElement, KeyboardEvent};

const VIEWS: [(&str, &str); 3] = [("viewGridBtn", "grid"), ("viewListBtn", "list"), ("viewTicketBtn", "ticket")];
const FIELDS: [&str; 4] = ["searchInput", "yearFilter", "formatFilter", "sortSelect"];

/// This person's Movie Memory name, and whether others may look it up.
#[derive(Clone, Default)]
struct Profile {
    uid: String,
    username: String,
    public: bool,
}
thread_local! {
    static PROFILE: RefCell<Option<Profile>> = const { RefCell::new(None) };
}
pub fn username() -> Option<String> {
    PROFILE.with_borrow(|profile| profile.as_ref().map(|profile| profile.username.clone()))
}

pub fn start() {
    store::start();
    scroller();
    filters();
    header();
    add::start();
    detail::start();
    story::start();
    show_flash();

    let id = query("id").unwrap_or_default();
    match route().as_str() {
        "add" => add::open(),
        "movie" => detail::open(&id),
        "posters" => detail::open_posters(&id),
        "rewatch" => detail::open_viewing(&id),
        "review" => detail::open_review(&id),
        "account" => toggle(&body(), "route-page", true),
        _ => {}
    }
}

fn filters() {
    let saved: Option<Filter> = load(prefs::FILTER_KEY).filter(|_| prefs::remembers_filters()).and_then(|json| serde_json::from_str(&json).ok());
    store::watch(render);
    if let Some(filter) = saved {
        set_value("searchInput", &taithai_core::movies::clip(&filter.search, 200));
        for (id, value) in [("yearFilter", filter.year), ("formatFilter", filter.format), ("sortSelect", filter.sort)] {
            choose(id, &value);
        }
        render();
    }
    for id in FIELDS {
        on(&element(id), if id == "searchInput" { "input" } else { "change" }, |_| {
            if prefs::remembers_filters() {
                save(prefs::FILTER_KEY, &serde_json::to_string(&filter()).unwrap_or_default());
            }
            render();
        });
    }
    click("clearFiltersBtn", clear);
    click("mobileFilterToggle", || {
        for toolbar in all(".toolbar") {
            let open = !toolbar.class_list().contains("filters-open");
            toggle(&toolbar, "filters-open", open);
            set_attr(&element("mobileFilterToggle"), "aria-expanded", &open.to_string());
        }
    });
    for (button, view) in VIEWS {
        click(button, move || {
            prefs::set("defaultView", view.into());
        });
    }
    let grid = element("collectionGrid");
    on(&grid, "click", |event| {
        if let Some(action) = clicked(&event, "[data-empty-action]") {
            if attr(&action, "data-empty-action") == "clear" { clear() } else { go("add/") }
        } else if let Some(card) = clicked(&event, "[data-movie-id]") {
            go_movie(&attr(&card, "data-movie-id"));
        }
    });
    on(&grid, "keydown", |event| {
        if ["Enter", " "].contains(&event.unchecked_ref::<KeyboardEvent>().key().as_str())
            && let Some(card) = clicked(&event, "[data-movie-id]")
        {
            event.prevent_default();
            go_movie(&attr(&card, "data-movie-id"));
        }
    });
}
/// Keeps the first option when `value` is not in the list.
fn choose(id: &str, value: &str) {
    let select: HtmlSelectElement = by_id(id);
    select.set_value(value);
    if select.selected_index() < 0 {
        select.set_selected_index(0);
    }
}
fn filter() -> Filter {
    let [search, year, format, sort] = FIELDS.map(value);
    Filter { search, year, format, sort }
}
fn clear() {
    set_value("searchInput", "");
    for id in &FIELDS[1..] {
        by_id::<HtmlSelectElement>(id).set_selected_index(0);
    }
    prefs::forget_filters();
    for toolbar in all(".toolbar") {
        toggle(&toolbar, "filters-open", false);
    }
    set_attr(&element("mobileFilterToggle"), "aria-expanded", "false");
    render();
}

fn render() {
    let chosen = value("yearFilter");
    let years = store::with(|movies| {
        let mut years: Vec<_> =
            count_by(movies.iter().flat_map(|movie| &movie.viewings).filter_map(|viewing| viewing.watch_date.get(..4))).into_iter().map(|year| year.0).collect();
        years.sort();
        years
    });
    let options: String = years.iter().rev().map(|year| format!(r#"<option value="{0}">{1}</option>"#, esc(year), esc(&show_year(year)))).collect();
    fill("yearFilter", &format!(r#"<option value="all">{}</option>{options}"#, esc(prefs::word("home.allYears"))));
    choose("yearFilter", &chosen);

    let filter = filter();
    let count = filter.advanced();
    write("mobileFilterLabel", &if count > 0 { prefs::word("collection.filterCount").replace("{count}", &count.to_string()) } else { prefs::word("home.filter").into() });
    toggle(&element("mobileFilterToggle"), "active", count > 0);
    disable("clearFiltersBtn", !filter.active());

    let view = prefs::get("defaultView");
    element("collectionGrid").set_class_name(match view.as_str() {
        "list" => "collection-grid list-view",
        "ticket" => "collection-grid ticket-view",
        _ => "collection-grid",
    });
    for (button, name) in VIEWS {
        toggle(&element(button), "active", view == name);
    }

    store::with(|movies| {
        let shown = filter.apply(movies, |a, b| compare_titles(a, b));
        let word = if movies.is_empty() { "collection.none" } else if filter.active() { "collection.found" } else { "collection.saved" };
        write("resultSummary", &prefs::word(word).replace("{shown}", &shown.len().to_string()).replace("{total}", &movies.len().to_string()));
        let html = if shown.is_empty() {
            nothing(movies.is_empty())
        } else if view == "ticket" {
            shown.into_iter().map(ticket).collect()
        } else {
            shown.into_iter().map(card).collect()
        };
        fill("collectionGrid", &html);
    });
}

fn compare_titles(a: &str, b: &str) -> std::cmp::Ordering {
    let order = js_sys::JsString::from(a).locale_compare(b, &js_sys::Array::of1(&"th".into()), &js_sys::Object::new());
    order.cmp(&0)
}
fn nothing(empty: bool) -> String {
    let (icon, title, copy, action, button) = if empty {
        ("🎬", "collection.empty.title", "collection.empty.copy", "add", "collection.empty.add")
    } else {
        ("🔎", "collection.search.none", "collection.search.copy", "clear", "collection.search.clear")
    };
    let [title, copy, button] = [title, copy, button].map(|key| esc(prefs::word(key)));
    format!(
        r#"<div class="empty-state"><div class="empty-icon">{icon}</div><h3>{title}</h3><p>{copy}</p><button class="btn btn-primary" type="button" data-empty-action="{action}">{button}</button></div>"#
    )
}
fn card(movie: &Movie) -> String {
    let title = esc(&movie.title);
    let poster = movie.poster();
    let poster = if poster.is_empty() { r#"<div class="no-poster-fill">🎬</div>"#.into() } else { picture(poster, &movie.title) };
    let release = movie.release_date.get(..4).map(|year| format!(r#"<span class="badge-release">ฉาย {}</span>"#, esc(year))).unwrap_or_default();
    let pills: String = [("📍", &movie.cinema), ("💺", &movie.seat), ("👥", &movie.companion)]
        .into_iter()
        .filter(|pill| !pill.1.is_empty())
        .map(|(icon, text)| format!(r#"<span class="meta-pill">{icon} {}</span>"#, esc(text)))
        .collect();
    format!(
        r#"<div class="movie-card" role="link" tabindex="0" data-movie-id="{id}" aria-label="เปิดรายละเอียด {title}">
<div class="poster-bg">{poster}<div class="poster-overlay"></div></div>
<div class="card-header"><span class="badge-format">{format}</span><span class="badge-watch-count">ดู {times} ครั้ง</span>{release}</div>
<div class="card-content"><div class="watch-date-chip">📅 {date}</div><h3>{title}</h3><div class="card-meta-pills">{pills}</div><div class="card-stars">{stars}</div></div></div>"#,
        id = esc(&movie.id),
        format = esc(&movie.format),
        times = movie.times(),
        date = esc(&show_date(&movie.watch_date)),
        stars = stars(movie.rating),
    )
}
fn ticket(movie: &Movie) -> String {
    let title = esc(&movie.title);
    let own = taithai_core::movies::visible(&movie.ticket_img);
    let image = if own.is_empty() { movie.poster() } else { own };
    let image = if image.is_empty() {
        r#"<div style="width:100%;height:100%;display:grid;place-items:center;font-size:28px">🎟️</div>"#.into()
    } else {
        picture(image, &movie.title).replacen("<img ", r#"<img class="vertical-aspect" "#, 1)
    };
    let or = |text: &str, other: &str| esc(if text.is_empty() { other } else { text });
    format!(
        r#"<div class="ticket-stub-card" role="link" tabindex="0" data-movie-id="{id}" aria-label="เปิดรายละเอียด {title}">
<div class="ticket-stub-top"><span class="ticket-cinema-badge">{cinema}</span><span style="font-size:11px; color:var(--gold); font-weight:700">ดู {times} ครั้ง</span></div>
<div class="ticket-stub-body"><div class="ticket-thumb">{image}</div><div class="ticket-info"><div class="ticket-title">{title}</div>
<div class="ticket-details"><span>SEAT: {seat}</span><span>WITH: {companion}</span></div>
<div style="color:var(--gold); font-size:13px">{stars}</div><div class="ticket-barcode"></div></div></div></div>"#,
        id = esc(&movie.id),
        cinema = or(&movie.cinema, &movie.format),
        times = movie.times(),
        seat = or(&movie.seat, "-"),
        companion = or(&movie.companion, "-"),
        stars = stars(movie.rating),
    )
}

/// Arrows beside the row of features.
fn scroller() {
    fn update() {
        let row = element("featureShortcuts");
        let most = (row.scroll_width() - row.client_width()).max(0);
        toggle(&element("featureShortcutsShell"), "has-overflow", most > 4);
        disable("featureScrollPrev", most <= 4 || row.scroll_left() <= 3);
        disable("featureScrollNext", most <= 4 || row.scroll_left() >= most - 3);
    }
    for (id, direction) in [("featureScrollPrev", -1.0), ("featureScrollNext", 1.0)] {
        click(id, move || {
            let cards = all("#featureShortcuts .feature-shortcut-card");
            let [first, second, ..] = cards.as_slice() else { return };
            let step = f64::from(second.offset_left() - first.offset_left());
            let still = prefs::get("motion") == "reduced" || crate::preferences::reduced_motion();
            let options = web_sys::ScrollToOptions::new();
            options.set_left(direction * step);
            options.set_behavior(if still { web_sys::ScrollBehavior::Auto } else { web_sys::ScrollBehavior::Smooth });
            element("featureShortcuts").scroll_by_with_scroll_to_options(&options);
        });
    }
    on(&element("featureShortcuts"), "scroll", |_| update());
    on(&window(), "resize", |_| update());
    // The labels change width with the language.
    prefs::watch(|| after(0, update));
}

fn header() {
    for id in ["openAddModalBtn", "mobileAddBtn"] {
        click(id, || go("add/"));
    }
    account::start_bar(|user| {
        store::signed(user.as_ref());
        signed(user);
    });
    let bar = element("userProfileBar");
    style(&bar, "cursor", "pointer");
    on(&bar, "click", |event| {
        if clicked(&event, "#logoutBtn").is_some() {
            return;
        }
        match PROFILE.with_borrow(Clone::clone) {
            Some(profile) if profile.public => open_person(&profile.uid, &profile.username),
            _ => go("account/"),
        }
    });
    click("closeProfileBtn", || go(""));
    click("saveUsernameBtn", || {
        let Some(user) = account::current() else { return };
        disable("saveUsernameBtn", true);
        spawn_local(async move {
            let name = store::open_profile(&user.uid).await.ok().and_then(|name| name.as_string()).filter(|name| !name.is_empty());
            disable("saveUsernameBtn", false);
            if !account::is_current(&user.uid) {
                return;
            }
            let Some(username) = name else { return toast("เปิดโปรไฟล์ไม่สำเร็จ กรุณาลองอีกครั้ง") };
            show_name(Some(Profile { uid: user.uid, username, public: true }));
            flash("เปิดโปรไฟล์ Movie Memory แล้ว");
            go("");
        });
    });
    people();
}
fn name_key(uid: &str) -> String {
    format!("movie_memory_username_{uid}")
}
fn show_name(profile: Option<Profile>) {
    if let Some(profile) = &profile {
        save(&name_key(&profile.uid), &profile.username);
        write("userEmail", &format!("@{}", profile.username));
    }
    PROFILE.set(profile);
}
fn signed(user: Option<User>) {
    let on_account_page = route() == "account";
    let Some(user) = user else {
        show_name(None);
        if on_account_page {
            go("");
        }
        return;
    };
    let known = load(&name_key(&user.uid)).filter(|name| !name.is_empty());
    match &known {
        Some(name) => show_name(Some(Profile { uid: user.uid.clone(), username: name.clone(), public: false })),
        None => write("userEmail", "กำลังโหลดไอดี…"),
    }
    spawn_local(async move {
        let found = store::json(store::my_profile(&user.uid).await);
        if !account::is_current(&user.uid) {
            return;
        }
        let name = found.as_ref().and_then(|found| found["username"].as_str()).filter(|name| !name.is_empty());
        let Some(name) = name else {
            if known.is_none() {
                write("userEmail", "โหลดไอดีไม่สำเร็จ");
            }
            if on_account_page {
                toast("โหลดไอดีไม่สำเร็จ กรุณาลองอีกครั้ง");
            }
            return;
        };
        let public = found.as_ref().is_some_and(|found| found["publicProfileEnabled"] == true);
        show_name(Some(Profile { uid: user.uid.clone(), username: name.to_owned(), public }));
        if on_account_page && public {
            open_person(&user.uid, name);
        } else if on_account_page {
            write("profileModalTitle", "เปิดโปรไฟล์ Movie Memory");
            element("profileSetup").set_hidden(false);
            element("publicProfileView").set_hidden(true);
            set_value("usernameInput", name);
            open_page("profileModal");
        }
    });
}
fn open_person(uid: &str, username: &str) {
    go(&format!("profile/?username={}&uid={}", encode(username), encode(uid)));
}

fn people() {
    thread_local! {
        static TURN: std::cell::Cell<u32> = const { std::cell::Cell::new(0) };
    }
    fn message(text: &str) -> String {
        format!(r#"<div style="padding:14px;color:var(--muted)">{text}</div>"#)
    }
    on(&element("peopleSearchInput"), "input", |_| {
        let turn = TURN.get().wrapping_add(1);
        TURN.set(turn);
        after(350, move || {
            let text = value("peopleSearchInput").trim().to_owned();
            if TURN.get() != turn {
                return;
            }
            if text.is_empty() {
                return element("peopleSearchResults").set_hidden(true);
            }
            spawn_local(async move {
                let found = store::json(store::search_people(&text).await);
                if TURN.get() != turn {
                    return;
                }
                let html = match found.as_ref().and_then(|found| found.as_array()) {
                    None => message("ค้นหาไม่สำเร็จ ลองใหม่อีกครั้ง"),
                    Some(people) if people.is_empty() => message("ไม่พบบัญชีนี้"),
                    Some(people) => people
                        .iter()
                        .map(|person| {
                            let [uid, name, label] = ["uid", "username", "displayName"].map(|key| person[key].as_str().unwrap_or_default());
                            format!(
                                r#"<button class="people-result" type="button" data-uid="{}" data-username="{name}"><img src="{}" alt="" loading="lazy" decoding="async"><span><strong>{}</strong><small>@{name}</small></span></button>"#,
                                esc(uid),
                                esc(&photo(person)),
                                esc(if label.is_empty() { name } else { label }),
                                name = esc(name),
                            )
                        })
                        .collect(),
                };
                fill("peopleSearchResults", &html);
                element("peopleSearchResults").set_hidden(false);
            });
        });
    });
    on(&element("peopleSearchResults"), "click", |event| {
        if let Some(person) = clicked(&event, "[data-uid]") {
            open_person(&attr(&person, "data-uid"), &attr(&person, "data-username"));
        }
    });
    on(&document(), "click", |event| {
        if clicked(&event, "#peopleSearchWrap").is_none() {
            element("peopleSearchResults").set_hidden(true);
        }
    });
}
pub fn photo(person: &serde_json::Value) -> String {
    match person["photoURL"].as_str().filter(|url| url.starts_with("https://")) {
        Some(url) => url.to_owned(),
        None => format!("https://api.dicebear.com/7.x/bottts/svg?seed={}", encode(person["uid"].as_str().unwrap_or_default())),
    }
}
