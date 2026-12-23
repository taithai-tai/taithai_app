//! Adding a movie and editing one: choose a film or photograph a ticket, then fill in the form.
use super::*;
use std::cell::{Cell, RefCell};
use taithai_core::{
    movie_picks::Film,
    movies::{Movie, Viewing, find_same, half_stars, is_embedded, visible},
};
use wasm_bindgen_futures::spawn_local;

const POSTER_EMPTY: &str = r#"🎬<br><strong>เลือกโปสเตอร์หนัง</strong><br><small style="color:var(--gold)">🔍 ค้นหาและเลือกจากรายชื่อหนัง</small>"#;
const POSTER_NOW: &str = r#"🎬<br><strong>โปสเตอร์ปัจจุบัน</strong><br><small style="color:var(--gold)">🔍 คลิกเพื่อเปลี่ยนโปสเตอร์</small>"#;
const POSTER_CHOSEN: &str = r#"🎬<br><strong>เลือกโปสเตอร์นี้แล้ว</strong><br><small style="color:var(--gold)">🔍 คลิกเพื่อเปลี่ยนเรื่อง</small>"#;
const TICKET_EMPTY: &str = r#"🎟️<br><strong>อัปโหลดตั๋วหนัง</strong><br><small style="color:var(--muted)">คลิกเพื่อเพิ่มรูปถ่ายตั๋วจริง</small>"#;
const TICKET_NOW: &str = r#"🎟️<br><strong>รูปปัจจุบัน</strong><br><small style="color:var(--gold)">คลิกเพื่อเปลี่ยนรูป</small>"#;
const ALREADY: &str = "หนังเรื่องนี้อยู่ในคอลเลกชันแล้ว กด “ดูอีกครั้ง” จากหน้ารายละเอียดได้เลย";

thread_local! {
    static CATALOG: RefCell<Vec<Film>> = const { RefCell::new(Vec::new()) };
    /// Goes up with every catalogue search, so a slow answer cannot replace a newer one.
    static TURN: Cell<u32> = const { Cell::new(0) };
    static CONFIRMING: Cell<bool> = const { Cell::new(false) };
}

pub fn start() {
    for id in ["closeModalBtn", "cancelModalBtn"] {
        click(id, close);
    }
    click("saveMovieBtn", submit);
    on(&element("movieForm"), "submit", |event| {
        event.prevent_default();
        submit();
    });
    click("choiceTmdbBtn", || step(2));
    click("choiceCameraBtn", || {
        reset();
        step(3);
        input("ticketFileInput").click();
    });
    click("backToStep1Btn", || step(if value("formMovieId").is_empty() && value("formTitleInput").is_empty() { 1 } else { 3 }));
    on(&element("catalogSearchInput"), "input", |_| {
        let turn = TURN.get().wrapping_add(1);
        TURN.set(turn);
        after(350, move || {
            if TURN.get() == turn {
                catalog(1);
            }
        });
    });
    on(&element("catalogResultsList"), "click", |event| {
        if let Some(more) = clicked(&event, "[data-next-page]") {
            catalog(attr(&more, "data-next-page").parse().unwrap_or(1));
        } else if let Some(film) = clicked(&event, "[data-tmdb-id]") {
            let id = attr(&film, "data-tmdb-id").parse().unwrap_or(0);
            let film = CATALOG.with_borrow(|films| films.iter().find(|film| film.id == id).cloned());
            if film.is_some_and(|film| choose(&film)) {
                step(3);
            }
        }
    });
    for (selector, name, field) in
        [("[data-fill-cinema]", "data-fill-cinema", "formCinemaInput"), ("[data-fill-companion]", "data-fill-companion", "formCompanionInput")]
    {
        for chip in all(selector) {
            let text = attr(&chip, name);
            on(&chip, "click", move |_| set_value(field, &text));
        }
    }
    star_picker("ratingPicker", "formRatingVal", "ratingValueLabel", |_| ());
    click("posterSelectZone", || step(2));
    click("clearPosterBtn", || show_poster("", ""));
    click("clearTicketBtn", || {
        tickets::cancel();
        show_ticket("", "");
    });
    click("deleteEntryBtn", || {
        let id = value("formMovieId");
        if confirm("deleteEntryBtn") && store::delete(&id) {
            flash("🗑️ ลบบันทึกเรียบร้อยแล้ว");
            go("");
        }
    });
    tickets::start();
}

/// `/add/`, `/add/?edit=<movie>` or `/add/?tmdb=<film>`.
pub fn open() {
    reset();
    match query("edit") {
        Some(id) => match store::movie(&id) {
            Some(movie) => edit(&movie),
            None => return go(""),
        },
        None => step(1),
    }
    open_page("addEditModal");
    if let Some(id) = query("tmdb").and_then(|id| id.parse::<u32>().ok()) {
        suggested(id);
    }
}
fn edit(movie: &Movie) {
    let viewing = movie.latest().cloned().unwrap_or_default();
    set_value("formMovieId", &movie.id);
    set_value("formViewingId", &viewing.id);
    set_value("formTmdbId", &movie.tmdb_id.map(|id| id.to_string()).unwrap_or_default());
    for (id, value) in [
        ("formReleaseDate", &movie.release_date),
        ("formTitleInput", &movie.title),
        ("formWatchDateInput", &viewing.watch_date),
        ("formFormatInput", &viewing.format),
        ("formCinemaInput", &viewing.cinema),
        ("formSeatInput", &viewing.seat),
        ("formCompanionInput", &viewing.companion),
        ("formViewingNoteInput", &viewing.memory),
        ("formNoteInput", &movie.note),
    ] {
        set_value(id, value);
    }
    show_stars("ratingPicker", "formRatingVal", "ratingValueLabel", movie.rating);
    show_poster(&movie.poster_img, POSTER_NOW);
    show_ticket(&viewing.ticket_img, TICKET_NOW);
    let year = movie.release_date.get(..4);
    banner(&format!("🎬 {}", movie.title), &year.map_or("แก้ไขข้อมูลหนังและการดูล่าสุด".into(), |year| format!("ปีฉาย: {year}")));
    write("modalHeaderTitle", "แก้ไขข้อมูลหนัง");
    write("saveMovieBtn", "✓ บันทึกการแก้ไข");
    style(&element("deleteEntryBtn"), "display", "");
    style(&element("wizardStepsBar"), "display", "none");
    step(3);
}
fn close() {
    let id = value("formMovieId");
    if store::movie(&id).is_some() { go_movie(&id) } else { go("") }
}

fn reset() {
    tickets::cancel();
    for id in [
        "formMovieId", "formViewingId", "formTmdbId", "formReleaseDate", "formTitleInput", "formCinemaInput", "formSeatInput", "formCompanionInput",
        "formViewingNoteInput", "formNoteInput",
    ] {
        set_value(id, "");
    }
    set_value("formWatchDateInput", &store::now().today);
    set_value("formFormatInput", CINEMA);
    show_poster("", "");
    show_ticket("", "");
    style(&element("selectedFilmBanner"), "display", "none");
    show_stars("ratingPicker", "formRatingVal", "ratingValueLabel", 0.0);
}
fn step(number: u32) {
    for (id, display, own) in [("wizardStep1", "grid", 1), ("wizardStep2", "block", 2), ("movieForm", "flex", 3)] {
        style(&element(id), "display", if own == number { display } else { "none" });
        let class = if own == number { " active" } else if own < number { " done" } else { "" };
        element(&format!("stepIndicator{own}")).set_class_name(&format!("wizard-step{class}"));
    }
    if number == 2 {
        catalog(1);
    }
}
pub fn banner(title: &str, detail: &str) {
    write("selectedFilmTitleTxt", title);
    write("selectedFilmSubTxt", detail);
    style(&element("selectedFilmBanner"), "display", "block");
}
fn show_image(address: &str, names: [&str; 3], chosen: &str, empty: &str) {
    let [field, preview, overlay] = names;
    set_value(field, address);
    let shown = visible(address);
    let preview = element(preview);
    style(&preview, "display", if shown.is_empty() { "none" } else { "block" });
    if shown.is_empty() {
        let _ = preview.remove_attribute("src");
    } else {
        set_attr(&preview, "src", shown);
    }
    fill(overlay, if shown.is_empty() { empty } else { chosen });
}
fn show_poster(address: &str, chosen: &str) {
    show_image(address, ["formPosterData", "posterPreviewImg", "posterOverlayInfo"], chosen, POSTER_EMPTY);
}
pub fn show_ticket(address: &str, chosen: &str) {
    show_image(address, ["formTicketData", "ticketPreviewImg", "ticketOverlayInfo"], chosen, TICKET_EMPTY);
    // A photograph is easier to check without words over it.
    style(&element("ticketOverlayInfo"), "display", if is_embedded(address) && chosen.is_empty() { "none" } else { "block" });
}

fn note(html: &str) -> String {
    format!(r#"<div style="grid-column:1/-1; text-align:center; padding:40px; color:var(--muted)">{html}</div>"#)
}
/// Lists films. Page 1 starts over.
fn catalog(page: u32) {
    let turn = TURN.get().wrapping_add(1);
    TURN.set(turn);
    let search = value("catalogSearchInput").trim().to_owned();
    write("catalogSectionLabel", &if search.is_empty() { "🔥 รายชื่อหนังแนะนำ".into() } else { format!("🔍 ผลการค้นหา \"{search}\"") });
    if page == 1 {
        fill("catalogResultsList", &note("กำลังโหลดรายชื่อหนัง..."));
    }
    for more in all("[data-next-page]") {
        set_attr(&more, "disabled", "");
    }
    spawn_local(async move {
        let found = if search.is_empty() {
            tmdb::get_in::<tmdb::Page>("th-TH", "/movie/popular", &[("page", &page.to_string())]).await
        } else {
            tmdb::search(&search, page).await
        };
        if TURN.get() != turn {
            return;
        }
        let Some(found) = found else {
            for more in all("[data-next-page]") {
                let _ = more.remove_attribute("disabled");
            }
            if page == 1 {
                fill("catalogResultsList", &note("ไม่สามารถโหลดข้อมูลรายชื่อหนังได้ กรุณาลองใหม่อีกครั้ง"));
            } else {
                toast("โหลดรายชื่อเพิ่มไม่สำเร็จ กรุณาลองใหม่");
            }
            return;
        };
        let editing = value("formMovieId");
        let html = CATALOG.with_borrow_mut(|films| {
            if page == 1 {
                films.clear();
            }
            for film in found.results {
                let saved = store::with(|movies| find_same(movies, Some(film.id), &film.title, &film.release_date, &editing).is_some());
                if !saved && films.iter().all(|other| other.id != film.id) {
                    films.push(film);
                }
            }
            films.iter().map(tile).collect::<String>()
        });
        let nothing = if search.is_empty() {
            "หนังในหน้านี้อยู่ในคอลเลกชันแล้ว ลองโหลดรายการเพิ่ม"
        } else {
            "ไม่พบหนังเรื่องใหม่ หนังที่อยู่ในคอลเลกชันแล้วจะไม่แสดงที่นี่"
        };
        let more = if found.page < found.total_pages {
            format!(
                r#"<div class="load-more-btn-wrap" style="grid-column: 1 / -1; text-align: center; margin-top: 10px;"><button class="btn btn-ghost" type="button" data-next-page="{}">โหลดรายชื่อหนังเพิ่ม ＋</button></div>"#,
                found.page + 1
            )
        } else {
            String::new()
        };
        fill("catalogResultsList", &format!("{}{more}", if html.is_empty() { note(nothing) } else { html }));
    });
}
fn tile(film: &Film) -> String {
    let poster = tmdb::poster(&film.poster_path);
    let poster = if poster.is_empty() {
        r#"<div style="width:100%;height:100%;display:grid;place-items:center;color:var(--muted);font-size:24px">🎬</div>"#.into()
    } else {
        picture(&poster, &film.title).replacen("<img ", r#"<img class="vertical-aspect" "#, 1)
    };
    let year = film.release_date.get(..4).map_or("ภาพยนตร์".into(), |year| format!("ปี {year}"));
    format!(
        r#"<button class="catalog-item-card" type="button" data-tmdb-id="{}"><div class="catalog-poster-thumb">{poster}</div><div class="catalog-item-info"><strong>{}</strong><span>{}</span></div></button>"#,
        film.id,
        esc(&film.title),
        esc(&year)
    )
}

fn fill_film(tmdb_id: u32, title: &str, release_date: &str, poster: &str) {
    set_value("formTmdbId", &tmdb_id.to_string());
    set_value("formTitleInput", title);
    set_value("formReleaseDate", release_date);
    if !poster.is_empty() {
        show_poster(poster, POSTER_CHOSEN);
    }
}
/// Puts a film into the form. False when it is already in the collection.
fn choose(film: &Film) -> bool {
    let editing = value("formMovieId");
    if store::with(|movies| find_same(movies, Some(film.id), &film.title, &film.release_date, &editing).is_some()) {
        toast(ALREADY);
        return false;
    }
    fill_film(film.id, &film.title, &film.release_date, &tmdb::poster(&film.poster_path));
    let year = film.release_date.get(..4);
    banner(&format!("🎬 {}", film.title), &year.map(|year| format!("ปีฉาย: {year}")).unwrap_or_default());
    true
}
/// Like [`choose`], but a film that is already saved gets another viewing. True in that case.
pub fn choose_from_ticket(film: &Film) -> bool {
    let editing = value("formMovieId");
    let saved = store::with(|movies| find_same(movies, Some(film.id), &film.title, &film.release_date, &editing).cloned());
    let Some(movie) = saved else {
        choose(film);
        return false;
    };
    set_value("formMovieId", &movie.id);
    set_value("formViewingId", "");
    set_value("formNoteInput", &movie.note);
    show_stars("ratingPicker", "formRatingVal", "ratingValueLabel", movie.rating);
    let release = if movie.release_date.is_empty() { &film.release_date } else { &movie.release_date };
    let poster = if movie.poster_img.is_empty() { tmdb::poster(&film.poster_path) } else { movie.poster_img.clone() };
    fill_film(film.id, &movie.title, release, &poster);
    banner(&format!("🎬 {}", movie.title), &format!("มีในคอลเลกชันแล้ว · กำลังเพิ่มการดูครั้งที่ {}", movie.times() + 1));
    write("modalHeaderTitle", "เพิ่มการดูจากตั๋วหนัง");
    write("saveMovieBtn", "＋ บันทึกการดูครั้งใหม่");
    true
}

/// A film picked on the recommendations page.
fn suggested(id: u32) {
    step(2);
    write("modalHeaderTitle", "เตรียมหนังที่แนะนำ");
    write("catalogSectionLabel", "✦ กำลังโหลดข้อมูลหนังที่เลือก…");
    fill("catalogResultsList", &note("กำลังเตรียมโปสเตอร์และข้อมูลภาพยนตร์…"));
    // Ends the search that opening this step began.
    let turn = TURN.get().wrapping_add(1);
    TURN.set(turn);
    spawn_local(async move {
        let film = tmdb::get_in::<Film>("th-TH", &format!("/movie/{id}"), &[]).await;
        write("modalHeaderTitle", "เพิ่มความทรงจำหนังใหม่");
        // They started looking for something else.
        if TURN.get() != turn {
            return;
        }
        let Some(film) = film else {
            write("catalogSectionLabel", "ค้นหาหนังเรื่องอื่น");
            fill("catalogResultsList", &note("โหลดหนังที่แนะนำไม่สำเร็จ<br><small>ค้นหาชื่อหนังจากช่องด้านบนได้เลย</small>"));
            return toast("โหลดข้อมูลหนังที่แนะนำไม่สำเร็จ");
        };
        match store::with(|movies| find_same(movies, Some(id), &film.title, &film.release_date, "").map(|movie| movie.id.clone())) {
            Some(saved) => {
                flash("หนังเรื่องนี้อยู่ในคอลเลกชันแล้ว");
                go_movie(&saved);
            }
            None => {
                choose(&film);
                step(3);
            }
        }
    });
}

fn submit() {
    let text = |id| value(id).trim().to_owned();
    let title = text("formTitleInput");
    if title.is_empty() {
        let field = input("formTitleInput");
        let _ = field.focus();
        field.report_validity();
        return toast("กรุณาใส่ชื่อภาพยนตร์");
    }
    let now = store::now();
    let id = Some(value("formMovieId")).filter(|id| !id.is_empty()).unwrap_or_else(|| format!("m_{}", now.stamp));
    let tmdb_id = value("formTmdbId").parse().ok();
    let release_date = value("formReleaseDate");
    if store::with(|movies| find_same(movies, tmdb_id, &title, &release_date, &id).is_some()) {
        return toast("หนังเรื่องนี้มีอยู่แล้ว กด “ดูอีกครั้ง” จากหน้ารายละเอียด");
    }
    let old = store::movie(&id);
    let requested = value("formViewingId");
    let old_viewing = old.as_ref().and_then(|movie| movie.viewing(&requested));
    let time = store::timestamp();
    let viewing = Viewing {
        id: if requested.is_empty() { format!("v_{}", now.stamp) } else { requested.clone() },
        watch_date: Some(value("formWatchDateInput")).filter(|date| !date.is_empty()).unwrap_or(now.today),
        format: value("formFormatInput"),
        cinema: text("formCinemaInput"),
        seat: taithai_core::movies::clip(&value("formSeatInput"), 40),
        companion: text("formCompanionInput"),
        memory: text("formViewingNoteInput"),
        ticket_img: value("formTicketData"),
        created_at: old_viewing.map(|viewing| viewing.created_at.clone()).filter(|time| !time.is_empty()).unwrap_or_else(|| time.clone()),
    };
    let is_new = old.is_none();
    let mut movie = old.unwrap_or_default();
    movie.id = id.clone();
    movie.tmdb_id = tmdb_id;
    movie.title = title;
    movie.release_date = release_date;
    movie.rating = half_stars(value("formRatingVal").parse().unwrap_or(0.0));
    movie.note = text("formNoteInput");
    movie.poster_img = value("formPosterData");
    movie.updated_at = time;
    movie.put_viewing(viewing);
    if !store::change(|movies| put(movies, movie)) {
        return;
    }
    flash(match (is_new, requested.is_empty()) {
        (true, _) => "✨ บันทึกตั๋วภาพยนตร์เรียบร้อยแล้ว",
        (_, true) => "＋ เพิ่มการดูครั้งใหม่พร้อมรูปตั๋วแล้ว",
        _ => "✓ แก้ไขข้อมูลหนังเรียบร้อยแล้ว",
    });
    if is_new { go("") } else { go_movie(&id) }
}
pub fn put(movies: &mut Vec<Movie>, movie: Movie) {
    match movies.iter_mut().find(|other| other.id == movie.id) {
        Some(other) => *other = movie,
        None => movies.insert(0, movie),
    }
}

/// Asks for a second tap before deleting. True on that tap.
pub fn confirm(button: &'static str) -> bool {
    if CONFIRMING.replace(true) {
        return true;
    }
    let button = element(button);
    let label = text(&button);
    button.set_text_content(Some("ยืนยันลบหนัง"));
    toggle(&button, "confirm-delete", true);
    toast("แตะ “ยืนยันลบหนัง” ภายใน 10 วินาที");
    after(10_000, move || {
        CONFIRMING.set(false);
        button.set_text_content(Some(&label));
        toggle(&button, "confirm-delete", false);
    });
    false
}
