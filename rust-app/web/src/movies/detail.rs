//! One movie: its page, its viewings, its review and its poster.
use super::*;
use serde::Deserialize;
use std::cell::{Cell, RefCell};
use taithai_core::{
    movie_picks::or_default,
    movies::{Movie, Viewing, half_stars, visible},
};
use wasm_bindgen_futures::spawn_local;

const VIEWING_IMAGE: [&str; 3] = ["rewatchTicketData", "rewatchTicketPreviewImg", "rewatchTicketOverlay"];

thread_local! {
    static OPEN: RefCell<String> = const { RefCell::new(String::new()) };
    static VIEWING: RefCell<Option<String>> = const { RefCell::new(None) };
    static POSTERS: RefCell<Vec<String>> = const { RefCell::new(Vec::new()) };
    static TURN: Cell<u32> = const { Cell::new(0) };
}
pub fn current() -> Option<Movie> {
    store::movie(&OPEN.with_borrow(Clone::clone))
}
/// The requested movie, or back to the collection when there is none.
fn require(id: &str) -> Option<Movie> {
    OPEN.set(id.to_owned());
    let movie = current();
    if movie.is_none() {
        go("");
    }
    movie
}
fn go_back() {
    go_movie(&OPEN.with_borrow(Clone::clone));
}
fn open_id(path: &str) {
    go(&format!("{path}?id={}", encode(&OPEN.with_borrow(Clone::clone))));
}

pub fn start() {
    for id in ["closeInspectBtn", "inspectCloseBtn"] {
        click(id, || go(""));
    }
    click("inspectEditBtn", || go(&format!("add/?edit={}", encode(&OPEN.with_borrow(Clone::clone)))));
    click("inspectRewatchBtn", || open_id("rewatch/"));
    click("changePosterBtn", || open_id("posters/"));
    // The original has a review page, but nothing links to it.
    let review = element("inspectNoteTxt");
    set_attr(&review, "role", "link");
    set_attr(&review, "tabindex", "0");
    set_attr(&review, "title", "แก้ไขรีวิว");
    style(&review, "cursor", "pointer");
    on(&review, "click", |_| open_id("review/"));
    on(&review, "keydown", |event| {
        use wasm_bindgen::JsCast;
        if event.unchecked_ref::<web_sys::KeyboardEvent>().key() == "Enter" {
            open_id("review/");
        }
    });
    on(&element("inspectWatchHistory"), "click", |event| {
        if let Some(button) = clicked(&event, "[data-edit-viewing-id]") {
            let id = OPEN.with_borrow(Clone::clone);
            go(&format!("rewatch/?id={}&viewing={}", encode(&id), encode(&attr(&button, "data-edit-viewing-id"))));
        }
    });
    click("inspectDeleteBtn", || {
        if add::confirm("inspectDeleteBtn") && store::delete(&OPEN.with_borrow(Clone::clone)) {
            flash("🗑️ ลบหนังออกจากคอลเลกชันแล้ว");
            go("");
        }
    });
    on(&element("inspectWatchProviders"), "click", |event| {
        if clicked(&event, "[data-retry]").is_some() {
            spawn_local(providers());
        }
    });

    for id in ["closeRewatchBtn", "cancelRewatchBtn", "closeReviewBtn", "cancelReviewBtn", "closePosterPickerBtn"] {
        click(id, go_back);
    }
    on(&element("rewatchForm"), "submit", |event| {
        event.prevent_default();
        save_viewing();
    });
    click("rewatchTicketUploadZone", || input("rewatchTicketFileInput").click());
    on(&element("rewatchTicketFileInput"), "click", |event| event.stop_propagation());
    tickets::on_file("rewatchTicketFileInput", |file| {
        let turn = TURN.get().wrapping_add(1);
        TURN.set(turn);
        disable("saveRewatchBtn", true);
        spawn_local(async move {
            let picture = tickets::shrink(&file).await;
            if TURN.get() != turn {
                return;
            }
            disable("saveRewatchBtn", false);
            match picture {
                Some(picture) => show_viewing_image(&picture),
                None => toast("เปิดรูปตั๋วไม่สำเร็จ"),
            }
        });
    });
    click("clearRewatchTicketBtn", || {
        TURN.set(TURN.get().wrapping_add(1));
        disable("saveRewatchBtn", false);
        show_viewing_image("");
    });

    star_picker("reviewRatingPicker", "reviewRatingVal", "reviewRatingValueLabel", |_| ());
    on(&element("reviewForm"), "submit", |event| {
        event.prevent_default();
        let Some(mut movie) = current() else { return go("") };
        movie.rating = half_stars(value("reviewRatingVal").parse().unwrap_or(0.0));
        movie.note = value("reviewNoteInput").trim().to_owned();
        if update(movie) {
            flash("✓ แก้ไขรีวิวเรียบร้อยแล้ว");
            go_back();
        }
    });
    on(&element("posterPickerGrid"), "click", |event| {
        let Some(option) = clicked(&event, "[data-poster-index]") else { return };
        let index: usize = attr(&option, "data-poster-index").parse().unwrap_or(usize::MAX);
        let poster = POSTERS.with_borrow(|posters| posters.get(index).cloned());
        if let (Some(mut movie), Some(poster)) = (current(), poster) {
            movie.poster_img = poster;
            if update(movie) {
                flash("เปลี่ยนโปสเตอร์เรียบร้อยแล้ว");
                go_back();
            }
        }
    });
}
fn update(mut movie: Movie) -> bool {
    movie.updated_at = store::timestamp();
    store::change(|movies| add::put(movies, movie))
}

pub fn open(id: &str) {
    if require(id).is_none() {
        return;
    }
    // Again whenever the account sends something newer.
    store::watch(show);
    spawn_local(providers());
    open_page("inspectModal");
}
fn show() {
    let Some(movie) = current() else { return };
    for id in ["inspectBgImg", "inspectCoverImg"] {
        let image = element(id);
        match movie.poster() {
            "" => drop(image.remove_attribute("src")),
            // Setting the same address again makes the picture flicker.
            poster if attr(&image, "src") != poster => set_attr(&image, "src", poster),
            _ => {}
        }
    }
    write("inspectFormatBadge", &movie.format);
    write("inspectWatchCount", &format!("ดูแล้ว {} ครั้ง", movie.times()));
    write("inspectTitleTxt", &movie.title);
    write("inspectStarsTxt", &stars(movie.rating));
    write("inspectNoteTxt", if movie.note.is_empty() { "ยังไม่มีรีวิวสำหรับหนังเรื่องนี้" } else { &movie.note });
    let count = movie.viewings.len();
    let history: String = movie.history().into_iter().enumerate().map(|(index, viewing)| history_card(viewing, count - index)).collect();
    fill("inspectWatchHistory", &history);
}
fn history_card(viewing: &Viewing, number: usize) -> String {
    let detail = |icon: &str, text: &str| if text.is_empty() { String::new() } else { format!("<span>{icon} {}</span>", esc(text)) };
    let companion = if viewing.companion.is_empty() { "ดูคนเดียว" } else { &viewing.companion };
    let memory = if viewing.memory.is_empty() { String::new() } else { format!("<p>{}</p>", esc(&viewing.memory)) };
    let image = visible(&viewing.ticket_img);
    let image = if image.is_empty() { String::new() } else { picture(image, "ภาพความทรงจำจากการดูครั้งนี้") };
    format!(
        r#"<article class="watch-history-card"><div class="watch-history-index">{number}</div><div class="watch-history-content">
<div class="watch-history-top"><strong>{}</strong><div class="watch-history-actions"><span>{}</span><button class="watch-history-edit" type="button" data-edit-viewing-id="{}" aria-label="แก้ไขการดูครั้งนี้">แก้ไข</button></div></div>
<div class="watch-history-meta">{}{}{}</div>{memory}{image}</div></article>"#,
        esc(&show_date(&viewing.watch_date)),
        esc(&viewing.format),
        esc(&viewing.id),
        detail("📍", &viewing.cinema),
        detail("💺", &viewing.seat),
        detail("👥", companion),
    )
}

#[derive(Clone, Default, Deserialize)]
#[serde(default)]
struct Provider {
    provider_id: u32,
    #[serde(deserialize_with = "or_default")]
    provider_name: String,
    #[serde(deserialize_with = "or_default")]
    logo_path: String,
    #[serde(deserialize_with = "or_default")]
    display_priority: u32,
}
#[derive(Default, Deserialize)]
#[serde(default)]
struct Offers {
    link: String,
    flatrate: Vec<Provider>,
    free: Vec<Provider>,
    ads: Vec<Provider>,
    rent: Vec<Provider>,
    buy: Vec<Provider>,
}
/// Where the movie can be watched online in Thailand.
async fn providers() {
    #[derive(Default, Deserialize)]
    struct Countries {
        #[serde(rename = "TH")]
        thailand: Option<Offers>,
    }
    #[derive(Deserialize)]
    struct Answer {
        #[serde(default)]
        results: Countries,
    }
    fn status(icon: &str, key: &str, class: &str, more: &str) {
        fill(
            "inspectWatchProviders",
            &format!(r#"<div class="watch-provider-status{class}"><span>{icon}</span><strong>{}</strong>{more}</div>"#, esc(prefs::word(key))),
        );
    }
    let Some(movie) = current() else { return };
    let link = element("inspectProviderLink");
    link.set_hidden(true);
    status(r#"<i aria-hidden="true"></i>"#, "watch.loading", " is-loading", "");
    let offers = async {
        let Some(id) = tmdb::identify(movie.tmdb_id, &movie.title, &movie.release_date).await? else { return Some(None) };
        let answer: Answer = tmdb::get(&format!("/movie/{id}/watch/providers"), &[]).await?;
        Some(answer.results.thailand)
    }
    .await;
    let Some(offers) = offers else {
        let retry = format!(r#"<button class="watch-provider-retry" type="button" data-retry>{}</button>"#, esc(prefs::word("watch.retry")));
        return status("🎞️", "watch.error", "", &retry);
    };
    let offers = offers.unwrap_or_default();
    let groups: String = [
        ("watch.category.stream", offers.flatrate),
        ("watch.category.free", offers.free),
        ("watch.category.ads", offers.ads),
        ("watch.category.rent", offers.rent),
        ("watch.category.buy", offers.buy),
    ]
    .into_iter()
    .map(|(key, providers)| provider_group(prefs::word(key), providers))
    .collect();
    if offers.link.starts_with("https://") {
        set_attr(&link, "href", &offers.link);
        link.set_hidden(false);
    }
    if groups.is_empty() { status("🎞️", "watch.noInfo", "", "") } else { fill("inspectWatchProviders", &groups) }
}
fn provider_group(label: &str, mut providers: Vec<Provider>) -> String {
    providers.retain(|provider| provider.provider_id > 0 && !provider.provider_name.is_empty());
    providers.sort_by_key(|provider| (provider.display_priority, provider.provider_id));
    providers.dedup_by_key(|provider| provider.provider_id);
    if providers.is_empty() {
        return String::new();
    }
    let pills: String = providers
        .iter()
        .map(|provider| {
            let logo = if provider.logo_path.starts_with('/') && !provider.logo_path.contains("..") {
                format!(r#"<img src="https://image.tmdb.org/t/p/w92{}" alt="" loading="lazy" decoding="async">"#, esc(&provider.logo_path))
            } else {
                r#"<span class="watch-provider-logo-fallback" aria-hidden="true">▶</span>"#.into()
            };
            format!(r#"<span class="watch-provider-pill" title="{0}">{logo}<span>{0}</span></span>"#, esc(&provider.provider_name))
        })
        .collect();
    format!(r#"<article class="watch-provider-group"><strong>{}</strong><div class="watch-provider-list">{pills}</div></article>"#, esc(label))
}

/// `/rewatch/?id=<movie>` adds a viewing. With `&viewing=` it edits one.
pub fn open_viewing(id: &str) {
    let Some(movie) = require(id) else { return };
    let viewing = query("viewing").and_then(|id| movie.viewing(&id).cloned());
    let editing = viewing.is_some();
    VIEWING.set(viewing.as_ref().map(|viewing| viewing.id.clone()));
    let viewing = viewing.unwrap_or_else(|| Viewing { watch_date: store::now().today, format: movie.format.clone(), ..Viewing::default() });
    write("rewatchModalTitle", if editing { "แก้ไขข้อมูลการดู" } else { "เพิ่มการดูอีกครั้ง" });
    write("rewatchMovieTitle", &movie.title);
    write("saveRewatchBtn", if editing { "✓ บันทึกการแก้ไข" } else { "＋ บันทึกการดูครั้งนี้" });
    for (id, value) in [
        ("rewatchDateInput", &viewing.watch_date),
        ("rewatchFormatInput", &viewing.format),
        ("rewatchCinemaInput", &viewing.cinema),
        ("rewatchSeatInput", &viewing.seat),
        ("rewatchCompanionInput", &viewing.companion),
        ("rewatchMemoryInput", &viewing.memory),
    ] {
        set_value(id, value);
    }
    show_viewing_image(&viewing.ticket_img);
    open_page("rewatchModal");
}
fn show_viewing_image(address: &str) {
    let [field, preview, overlay] = VIEWING_IMAGE;
    set_value(field, address);
    let shown = visible(address);
    let preview = element(preview);
    if shown.is_empty() {
        let _ = preview.remove_attribute("src");
    } else {
        set_attr(&preview, "src", shown);
    }
    preview.set_hidden(shown.is_empty());
    style(&preview, "display", if shown.is_empty() { "none" } else { "block" });
    style(&element(overlay), "display", if shown.is_empty() { "block" } else { "none" });
}
fn save_viewing() {
    let Some(mut movie) = current() else { return go("") };
    let now = store::now();
    let old = VIEWING.with_borrow(Clone::clone).and_then(|id| movie.viewing(&id).cloned());
    let editing = old.is_some();
    let mut viewing = old.unwrap_or_else(|| Viewing { id: format!("v_{}", now.stamp), created_at: store::timestamp(), ..Viewing::default() });
    let text = |id| value(id).trim().to_owned();
    viewing.watch_date = Some(value("rewatchDateInput")).filter(|date| !date.is_empty()).unwrap_or(now.today);
    viewing.format = value("rewatchFormatInput");
    viewing.cinema = text("rewatchCinemaInput");
    viewing.seat = text("rewatchSeatInput");
    viewing.companion = text("rewatchCompanionInput");
    viewing.memory = text("rewatchMemoryInput");
    viewing.ticket_img = value(VIEWING_IMAGE[0]);
    movie.put_viewing(viewing);
    let times = movie.times();
    if update(movie) {
        flash(&if editing { "✓ แก้ไขข้อมูลการดูเรียบร้อยแล้ว".into() } else { format!("✓ บันทึกการดูครั้งที่ {times} แล้ว") });
        go_back();
    }
}

pub fn open_review(id: &str) {
    let Some(movie) = require(id) else { return };
    write("reviewMovieTitle", &movie.title);
    set_value("reviewNoteInput", &movie.note);
    show_stars("reviewRatingPicker", "reviewRatingVal", "reviewRatingValueLabel", movie.rating);
    open_page("reviewModal");
}

pub fn open_posters(id: &str) {
    #[derive(Default, Deserialize)]
    #[serde(default)]
    struct Image {
        file_path: String,
    }
    #[derive(Default, Deserialize)]
    #[serde(default)]
    struct Images {
        posters: Vec<Image>,
    }
    fn status(text: &str) {
        fill("posterPickerGrid", &format!(r#"<div class="poster-picker-status">{text}</div>"#));
    }
    let Some(movie) = require(id) else { return };
    write("posterPickerTitle", &movie.title);
    status("กำลังค้นหาโปสเตอร์จาก TMDB…");
    open_page("posterPickerModal");
    spawn_local(async move {
        let images = async {
            let id = tmdb::identify(movie.tmdb_id, &movie.title, &movie.release_date).await??;
            tmdb::get::<Images>(&format!("/movie/{id}/images"), &[("include_image_language", "th,en,null")]).await
        }
        .await;
        let Some(images) = images else {
            return status("ไม่สามารถโหลดโปสเตอร์ได้ในขณะนี้<br><small>กรุณาลองใหม่อีกครั้ง</small>");
        };
        let mut posters: Vec<String> = Vec::new();
        for image in images.posters {
            let poster = tmdb::poster(&image.file_path);
            if !poster.is_empty() && posters.len() < 40 && !posters.contains(&poster) {
                posters.push(poster);
            }
        }
        if posters.is_empty() {
            return status("ยังไม่มีโปสเตอร์แบบอื่นสำหรับหนังเรื่องนี้");
        }
        let options: String = posters
            .iter()
            .enumerate()
            .map(|(index, poster)| {
                let class = if *poster == movie.poster_img { " current" } else { "" };
                format!(
                    r#"<button class="poster-option{class}" type="button" data-poster-index="{index}" aria-label="เลือกโปสเตอร์แบบที่ {}"><img src="{}" alt="" loading="lazy" decoding="async"></button>"#,
                    index + 1,
                    esc(poster)
                )
            })
            .collect();
        fill("posterPickerGrid", &options);
        POSTERS.set(posters);
    });
}
