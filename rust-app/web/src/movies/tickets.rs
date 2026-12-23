//! Photographs of tickets: shrinking them, and reading what is printed on them.
use super::*;
use serde::Deserialize;
use std::cell::{Cell, RefCell};
use taithai_core::{
    movie_picks::Film,
    tickets::{Candidate, Ticket, choose, rank},
};
use wasm_bindgen::{JsCast, JsValue};
use wasm_bindgen_futures::{JsFuture, spawn_local};
use web_sys::{CanvasRenderingContext2d, File, HtmlCanvasElement, HtmlImageElement, RequestInit, Url};

const LARGEST_FILE: f64 = 20.0 * 1024.0 * 1024.0;
const LARGEST_SIDE: f64 = 1400.0;
/// Characters of the finished picture. The browser's storage is small and shared by the whole collection.
const LARGEST_RESULT: usize = 720_000;
const READING_TIME: u32 = 60_000;

thread_local! {
    /// Goes up when the picture changes, so an answer about an earlier one is ignored.
    static TURN: Cell<u32> = const { Cell::new(0) };
    static LATEST: RefCell<String> = const { RefCell::new(String::new()) };
}

pub fn start() {
    click("ticketUploadZone", || input("ticketFileInput").click());
    // The file field is inside the zone. Its own click must not open it again.
    on(&element("ticketFileInput"), "click", |event| event.stop_propagation());
    on_file("ticketFileInput", |file| {
        let turn = cancel();
        status("loading", "กำลังเตรียมรูปตั๋ว…", "ปรับขนาดรูปให้ชัดและพร้อมบันทึก");
        spawn_local(async move {
            let picture = shrink(&file).await;
            if TURN.get() != turn {
                return;
            }
            match picture {
                Some(picture) => {
                    add::show_ticket(&picture, "");
                    LATEST.set(picture);
                    read(turn).await;
                }
                None => {
                    status("error", "เปิดรูปนี้ไม่สำเร็จ", "ลองถ่ายใหม่หรือเลือกรูป JPG, PNG หรือ WebP ที่มีขนาดไม่เกิน 20 MB");
                    toast("เปิดรูปตั๋วไม่สำเร็จ");
                }
            }
        });
    });
    click("retryTicketAnalysisBtn", || {
        if LATEST.with_borrow(String::is_empty) {
            return input("ticketFileInput").click();
        }
        let turn = TURN.get().wrapping_add(1);
        TURN.set(turn);
        spawn_local(read(turn));
    });
}
pub fn on_file(id: &'static str, run: impl Fn(File) + 'static) {
    on(&element(id), "change", move |_| {
        let file = input(id).files().and_then(|files| files.get(0));
        // Choosing the same file again must count as a change.
        input(id).set_value("");
        if let Some(file) = file {
            run(file);
        }
    });
}
/// Forgets the current picture.
pub fn cancel() -> u32 {
    TURN.set(TURN.get().wrapping_add(1));
    LATEST.take();
    disable("saveMovieBtn", false);
    element("ticketAnalysisPanel").set_hidden(true);
    TURN.get()
}
fn status(kind: &str, title: &str, detail: &str) {
    let panel = element("ticketAnalysisPanel");
    panel.set_hidden(false);
    panel.set_class_name(&format!("ticket-analysis-panel form-col-full is-{kind}"));
    write("ticketAnalysisIcon", match kind {
        "loading" => "✦",
        "success" => "✓",
        _ => "!",
    });
    write("ticketAnalysisTitle", title);
    write("ticketAnalysisDescription", detail);
    element("retryTicketAnalysisBtn").set_hidden(matches!(kind, "loading" | "success"));
}

pub fn canvas(width: f64, height: f64) -> Option<(HtmlCanvasElement, CanvasRenderingContext2d)> {
    let canvas: HtmlCanvasElement = make("canvas", "");
    canvas.set_width(width.round().max(1.0) as u32);
    canvas.set_height(height.round().max(1.0) as u32);
    let context = canvas.get_context("2d").ok()??.dyn_into().ok()?;
    Some((canvas, context))
}
/// A smaller JPEG of a photograph, as a data address.
pub async fn shrink(file: &File) -> Option<String> {
    if file.size() > LARGEST_FILE || !(file.type_().is_empty() || file.type_().starts_with("image/")) {
        return None;
    }
    let url = Url::create_object_url_with_blob(file).ok()?;
    let image = HtmlImageElement::new().ok()?;
    image.set_src(&url);
    let opened = JsFuture::from(image.decode()).await;
    let _ = Url::revoke_object_url(&url);
    opened.ok()?;
    let (width, height) = (f64::from(image.natural_width()), f64::from(image.natural_height()));
    let scale = (LARGEST_SIDE / width.max(height)).min(1.0);
    let mut result = None;
    for size in [1.0, 0.86, 0.72, 0.58] {
        let (width, height) = ((width * scale * size).round().max(1.0), (height * scale * size).round().max(1.0));
        let (canvas, context) = canvas(width, height)?;
        context.set_fill_style_str("#ffffff");
        context.fill_rect(0.0, 0.0, width, height);
        context.draw_image_with_html_image_element_and_dw_and_dh(&image, 0.0, 0.0, width, height).ok()?;
        for quality in [0.84, 0.76, 0.68] {
            let picture = canvas.to_data_url_with_type_and_encoder_options("image/jpeg", &quality.into()).ok()?;
            let small = picture.len() <= LARGEST_RESULT;
            result = Some(picture);
            if small {
                return result;
            }
        }
    }
    result
}

#[derive(Deserialize)]
struct Answer {
    #[serde(default)]
    result: Ticket,
}
async fn ask(picture: &str) -> Result<Ticket, String> {
    let options = RequestInit::new();
    options.set_method("POST");
    let headers = js_sys::Object::new();
    let _ = js_sys::Reflect::set(&headers, &"Content-Type".into(), &"application/json".into());
    options.set_headers(&headers);
    options.set_body(&JsValue::from_str(&serde_json::json!({ "image": picture }).to_string()));
    match tmdb::fetch::<Answer>("/api/analyze-movie-ticket", &options, READING_TIME).await {
        Some(Ok(answer)) => Ok(answer.result),
        Some(Err(body)) => Err(serde_json::from_str::<serde_json::Value>(&body).ok().and_then(|body| Some(body["error"].as_str()?.to_owned())).unwrap_or_default()),
        None => Err(String::new()),
    }
}
fn problem(code: &str) -> (&'static str, &'static str) {
    match code {
        "TICKET_ANALYZER_NOT_CONFIGURED" | "TICKET_ANALYZER_AUTH_FAILED" => ("ตัวอ่านตั๋วยังใช้งานไม่ได้ในขณะนี้", "ภาพตั๋วยังถูกเก็บไว้ในแบบฟอร์มแล้ว กรอกข้อมูลเองได้เลย"),
        "TICKET_ANALYZER_BUSY" => ("ตัวอ่านตั๋วกำลังมีผู้ใช้งานมาก", "รอสักครู่แล้วกด “ลองอ่านอีกครั้ง” หรือกรอกข้อมูลเองได้เลย"),
        "TICKET_IMAGE_TOO_LARGE" => ("รูปตั๋วมีขนาดใหญ่เกินไป", "ลองถ่ายใหม่ให้เห็นเฉพาะตั๋ว หรือเลือกรูปที่มีขนาดเล็กลง"),
        _ => ("อ่านข้อมูลบนตั๋วยังไม่สำเร็จ", "ภาพตั๋วถูกเพิ่มแล้ว คุณกรอกข้อมูลเองหรือกด “ลองอ่านอีกครั้ง” ได้"),
    }
}

async fn read(turn: u32) {
    disable("saveMovieBtn", true);
    status("loading", "กำลังอ่านข้อมูลบนตั๋ว…", "ระบบกำลังค้นหาชื่อหนัง วันที่ โรงภาพยนตร์ โรงและที่นั่ง");
    let picture = LATEST.with_borrow(Clone::clone);
    let answer = ask(&picture).await;
    if TURN.get() != turn {
        return;
    }
    match answer {
        Err(code) => {
            let (title, detail) = problem(&code);
            status("error", title, detail);
        }
        Ok(ticket) if !ticket.is_movie_ticket => {
            status("warning", "ยังไม่พบข้อมูลตั๋วหนังในภาพนี้", "ลองถ่ายให้ตั๋วเต็มภาพและตัวหนังสือชัดขึ้น ภาพเดิมยังถูกเพิ่มไว้แล้ว");
        }
        Ok(ticket) => understand(ticket, turn).await,
    }
    if TURN.get() == turn {
        disable("saveMovieBtn", false);
    }
}
fn plain(text: &str) -> String {
    // Lookalike letters, such as full-width ones, become ordinary letters.
    js_sys::JsString::from(text).normalize("NFKC").into()
}
async fn understand(mut ticket: Ticket, turn: u32) {
    if taithai_core::movies::is_date(&ticket.watch_date) {
        set_value("formWatchDateInput", &ticket.watch_date);
    }
    set_value("formFormatInput", CINEMA);
    for (id, text) in [("formCinemaInput", taithai_core::movies::clip(&ticket.cinema, 80)), ("formSeatInput", ticket.seat_line())] {
        if !text.is_empty() {
            set_value(id, &text);
        }
    }
    let printed = ticket.best_title().trim().to_owned();
    if printed.is_empty() {
        status("warning", "อ่านรายละเอียดบางส่วนได้แล้ว", "ยังอ่านชื่อหนังไม่ชัด กรุณาใส่ชื่อหนังเองก่อนบันทึก");
        let _ = input("formTitleInput").focus();
        return;
    }
    status("loading", &format!("อ่านข้อความบนตั๋วได้ว่า “{printed}”"), "กำลังตรวจชื่อจริง ชื่อทางเลือก ปีฉาย และโปสเตอร์กับ TMDB…");
    ticket.title = plain(&ticket.title);
    ticket.original_title = plain(&ticket.original_title);
    ticket.title_candidates = ticket.title_candidates.iter().map(|title| plain(title)).collect();
    let film = find(&ticket).await;
    if TURN.get() != turn {
        return;
    }
    match film {
        Some(film) => {
            let again = add::choose_from_ticket(&film);
            let title = if again { "พบหนังเดิมและเตรียมเพิ่มการดูครั้งใหม่แล้ว" } else { "อ่านตั๋วและยืนยันชื่อหนังแล้ว" };
            status("success", title, &format!("ยืนยันจาก TMDB ว่าเป็น “{}” ตรวจสอบข้อมูลด้านล่างแล้วกดบันทึกได้เลย", film.title));
        }
        // A film chosen before the photograph stays.
        None if !value("formTmdbId").is_empty() => {
            status("warning", "อ่านรายละเอียดบนตั๋วแล้ว", &format!("ชื่อบนตั๋วคือ “{printed}” ระบบคงหนังที่คุณเลือกไว้ ตรวจสอบก่อนบันทึกได้เลย"));
        }
        None => {
            add::banner(&format!("🎟️ ข้อความบนตั๋ว: {printed}"), "ยังไม่ใส่เป็นชื่อหนัง เพราะผลค้นหายังไม่มั่นใจ");
            status("warning", "ยังยืนยันชื่อหนังจริงไม่ได้", "ระบบจะไม่เดาชื่อให้ผิด กรุณากดช่องโปสเตอร์แล้วเลือกหนังจากผลค้นหา TMDB");
        }
    }
}

async fn find(ticket: &Ticket) -> Option<Film> {
    #[derive(Default, Deserialize)]
    #[serde(default)]
    struct Titles {
        titles: Vec<tmdb::Title>,
    }
    let mut films: Vec<Film> = Vec::new();
    let mut candidates: Vec<Candidate> = Vec::new();
    for query in ticket.queries() {
        let found = tmdb::search(&query, 1).await.unwrap_or_default().results;
        for (position, film) in found.into_iter().take(10).enumerate() {
            let titles = [&film.title, &film.original_title].map(|title| plain(title));
            match candidates.iter_mut().find(|candidate| candidate.id == film.id) {
                Some(candidate) => candidate.rank = candidate.rank.min(position),
                None => {
                    candidates.push(Candidate { id: film.id, titles: titles.into(), release_date: film.release_date.clone(), popularity: film.popularity, rank: position });
                    films.push(film);
                }
            }
        }
        if choose(&candidates, ticket).is_some_and(|(_, score)| score.title >= 146.0) {
            break;
        }
    }
    // Cinemas may print a title used in another country.
    let likely: Vec<u32> = rank(&candidates, ticket).iter().take(5).map(|(film, _)| film.id).collect();
    for id in likely {
        let other: Titles = tmdb::get(&format!("/movie/{id}/alternative_titles"), &[]).await.unwrap_or_default();
        if let Some(candidate) = candidates.iter_mut().find(|candidate| candidate.id == id) {
            candidate.titles.extend(other.titles.iter().map(|title| plain(&title.title)));
        }
    }
    let id = choose(&candidates, ticket)?.0.id;
    films.into_iter().find(|film| film.id == id)
}
