//! Pictures for Instagram stories, 1080 by 1920.
use super::*;
use std::cell::{Cell, RefCell};
use taithai_core::{movie_picks::Film, movies::Movie};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::{JsFuture, spawn_local};
use web_sys::{Blob, CanvasRenderingContext2d, HtmlCanvasElement, HtmlImageElement, Url};

// Sharing files is not covered by web-sys. Returns false when the browser cannot do it.
#[wasm_bindgen(inline_js = r#"
export async function share(blob, name, title, text, url) {
  const file = new File([blob], name, { type: 'image/png' }), data = { files: [file], title };
  if (!navigator.canShare?.({ files: [file] })) return false;
  if (text) data.text = text;
  if (url && navigator.canShare({ ...data, url })) data.url = url;
  try { await navigator.share(data); } catch (error) { if (error?.name !== 'AbortError') throw error; }
  return true;
}
"#)]
extern "C" {
    #[wasm_bindgen(catch)]
    async fn share(blob: &Blob, name: &str, title: &str, text: &str, url: &str) -> Result<JsValue, JsValue>;
}

type Color = [f64; 3];
const BROWN: &str = "#1d110a";
const GOLD: &str = "#ffb547";
const CREAM: &str = "#f8f1e7";
const GRAY: &str = "#8d8075";
const MIDDLE: f64 = 540.0;

struct Story {
    movie: Movie,
    /// The English title, for the text that goes with the picture.
    title: String,
    poster: Option<HtmlImageElement>,
}
thread_local! {
    static STORY: RefCell<Option<Story>> = const { RefCell::new(None) };
    static AVERAGE: RefCell<String> = const { RefCell::new(String::new()) };
    static PREVIEW: RefCell<Option<(Blob, String)>> = const { RefCell::new(None) };
    static TURN: Cell<u32> = const { Cell::new(0) };
}

pub fn start() {
    click("inspectShareBtn", || spawn_local(open()));
    for id in ["closeStoryEditorBtn", "cancelStoryEditorBtn"] {
        click(id, close);
    }
    on(&element("storyEditorModal"), "cancel", |event| {
        event.prevent_default();
        close();
    });
    click("storyAverageColorBtn", || background(&AVERAGE.with_borrow(Clone::clone), true));
    on(&element("storyBackgroundColor"), "input", |_| background(&value("storyBackgroundColor"), false));
    for button in all("[data-story-color]") {
        let color = attr(&button, "data-story-color");
        on(&button, "click", move |_| background(&color, false));
    }
    click("confirmStoryShareBtn", || spawn_local(send()));
}

async fn open() {
    let Some(movie) = detail::current() else { return };
    let busy = |on: bool| {
        disable("inspectShareBtn", on);
        write("inspectShareBtn", if on { "กำลังเตรียมภาพ…" } else { "✦ แชร์ลง IG Story" });
    };
    busy(true);
    let film: Option<Film> = match movie.tmdb_id {
        Some(id) => tmdb::get_in("en-US", &format!("/movie/{id}"), &[]).await,
        None => None,
    };
    let other = film.as_ref().map(|film| tmdb::poster(&film.poster_path)).unwrap_or_default();
    let mut poster = None;
    for address in [movie.poster(), other.as_str(), taithai_core::movies::visible(&movie.ticket_img)] {
        if poster.is_none() {
            poster = load_picture(address).await;
        }
    }
    let average = poster.as_ref().and_then(average).unwrap_or_else(|| BROWN.into());
    style(&element("storyAverageSwatch"), "background", &average);
    let title = film.map(|film| film.title).filter(|title| !title.is_empty()).unwrap_or_else(|| movie.title.clone());
    STORY.set(Some(Story { movie, title, poster }));
    AVERAGE.set(average.clone());
    busy(false);
    let editor = dialog("storyEditorModal");
    if !editor.open() {
        let _ = editor.show_modal();
    }
    background(&average, true);
}
fn close() {
    dialog("storyEditorModal").close();
    TURN.set(TURN.get().wrapping_add(1));
    STORY.set(None);
    if let Some((_, url)) = PREVIEW.take() {
        let _ = Url::revoke_object_url(&url);
    }
    let _ = element("storyPreviewImg").remove_attribute("src");
}
fn background(color: &str, average: bool) {
    let color = to_hex(from_hex(color));
    set_value("storyBackgroundColor", &color);
    write("storyBackgroundHex", &color.to_uppercase());
    toggle(&element("storyAverageColorBtn"), "active", average);
    for button in all("[data-story-color]") {
        toggle(&button, "active", attr(&button, "data-story-color") == color);
    }
    let turn = TURN.get().wrapping_add(1);
    TURN.set(turn);
    element("storyPreviewLoading").set_hidden(false);
    after(120, move || {
        if TURN.get() == turn {
            spawn_local(preview(turn));
        }
    });
}
async fn preview(turn: u32) {
    let color = value("storyBackgroundColor");
    let canvas = STORY.with_borrow(|story| story.as_ref().and_then(|story| draw(story, &color).ok()));
    let blob = match canvas {
        Some(canvas) => to_blob(&canvas).await,
        None => None,
    };
    if TURN.get() != turn {
        return;
    }
    element("storyPreviewLoading").set_hidden(true);
    let Some((blob, url)) = blob.and_then(|blob| Url::create_object_url_with_blob(&blob).ok().map(|url| (blob, url))) else {
        return toast("สร้างตัวอย่างไม่สำเร็จ กรุณาลองใหม่");
    };
    set_attr(&element("storyPreviewImg"), "src", &url);
    if let Some((_, old)) = PREVIEW.replace(Some((blob, url))) {
        let _ = Url::revoke_object_url(&old);
    }
}
async fn send() {
    let Some(blob) = PREVIEW.with_borrow(|preview| preview.as_ref().map(|preview| preview.0.clone())) else { return };
    let Some((title, rating, name)) = STORY.with_borrow(|story| story.as_ref().map(|story| (story.title.clone(), story.movie.rating, story.movie.title.clone())))
    else {
        return;
    };
    let address = "https://taithai.app/Movie-Memory";
    disable("confirmStoryShareBtn", true);
    let done = offer(&blob, &file_name(&name), &format!("{title} — {rating}/5 stars"), &format!("I watched: {title}\n{address}"), address).await;
    disable("confirmStoryShareBtn", false);
    match done {
        Some(true) => {}
        Some(false) => toast("✓ บันทึกภาพแล้ว นำไปลง IG Story ได้เลย"),
        None => toast("สร้างภาพสำหรับแชร์ไม่สำเร็จ กรุณาลองใหม่"),
    }
}
fn file_name(title: &str) -> String {
    let words: String = title.chars().map(|c| if taithai_core::movies::is_word(c) { c } else { ' ' }).collect();
    let words: String = words.split_whitespace().collect::<Vec<_>>().join("-").chars().take(45).collect();
    format!("movie-memory-{}.png", if words.is_empty() { "story" } else { &words })
}
/// Opens the phone's share sheet, or downloads the picture. False means it was downloaded, None that it failed.
pub async fn offer(blob: &Blob, name: &str, title: &str, text: &str, address: &str) -> Option<bool> {
    let shared = share(blob, name, title, text, address).await.ok()?.is_truthy();
    if !shared {
        let url = Url::create_object_url_with_blob(blob).ok()?;
        download(name, &url);
        after(1500, move || drop(Url::revoke_object_url(&url)));
    }
    Some(shared)
}

pub async fn to_blob(canvas: &HtmlCanvasElement) -> Option<Blob> {
    let made = js_sys::Promise::new(&mut |done, failed| {
        if canvas.to_blob(&done).is_err() {
            let _ = failed.call0(&JsValue::NULL);
        }
    });
    JsFuture::from(made).await.ok()?.dyn_into().ok()
}
/// A picture that may be drawn on a canvas and saved again. Other sites must allow that, so posters come through our own server.
pub async fn load_picture(address: &str) -> Option<HtmlImageElement> {
    if address.is_empty() {
        return None;
    }
    let mut sources = vec![(address.to_owned(), address.starts_with("https:"))];
    if address.starts_with("https://image.tmdb.org/t/p/") {
        sources.insert(0, (format!("/api/movie-poster?url={}", encode(address)), false));
    }
    for (source, other_site) in sources {
        let image = HtmlImageElement::new().ok()?;
        if other_site {
            image.set_cross_origin(Some("anonymous"));
        }
        image.set_src(&source);
        let late = async {
            pause(6000).await;
            JsValue::NULL
        };
        let late = wasm_bindgen_futures::future_to_promise(async move { Ok(late.await) });
        let first = js_sys::Promise::race(&js_sys::Array::of2(&image.decode(), &late));
        if JsFuture::from(first).await.is_ok() && image.complete() && image.natural_width() > 0 {
            return Some(image);
        }
    }
    None
}

fn from_hex(color: &str) -> Color {
    let part = |at: usize| color.get(at..at + 2).and_then(|part| u8::from_str_radix(part, 16).ok()).map(f64::from);
    match (part(1), part(3), part(5)) {
        (Some(red), Some(green), Some(blue)) => [red, green, blue],
        _ => from_hex(BROWN),
    }
}
fn to_hex(color: Color) -> String {
    let [red, green, blue] = color.map(|part| part.round().clamp(0.0, 255.0) as u8);
    format!("#{red:02x}{green:02x}{blue:02x}")
}
fn mix(color: Color, with: f64, amount: f64) -> String {
    to_hex(color.map(|part| part + (with - part) * amount))
}
/// The poster's usual colour, darkened. Middle tones count for more than black and white.
fn average(image: &HtmlImageElement) -> Option<String> {
    let (_, context) = tickets::canvas(48.0, 72.0)?;
    context.draw_image_with_html_image_element_and_dw_and_dh(image, 0.0, 0.0, 48.0, 72.0).ok()?;
    let pixels = context.get_image_data(0.0, 0.0, 48.0, 72.0).ok()?.data();
    let (mut sum, mut total) = ([0.0; 3], 0.0);
    for pixel in pixels.chunks_exact(4).step_by(4).filter(|pixel| pixel[3] >= 128) {
        let color = [pixel[0], pixel[1], pixel[2]].map(f64::from);
        let weight = 0.45 + (1.0 - (color.iter().sum::<f64>() / 765.0 - 0.5).abs()) * 0.55;
        for (sum, part) in sum.iter_mut().zip(color) {
            *sum += part * weight;
        }
        total += weight;
    }
    (total > 0.0).then(|| mix(sum.map(|part| part / total), 0.0, 0.34))
}

/// Fills an area with the middle of a picture.
pub fn cover(context: &CanvasRenderingContext2d, image: &HtmlImageElement, [x, y, width, height]: [f64; 4], from_top: bool) -> Result<(), JsValue> {
    let (own_width, own_height) = (f64::from(image.natural_width()), f64::from(image.natural_height()));
    let scale = f64::max(width / own_width, height / own_height);
    let (w, h) = (own_width * scale, own_height * scale);
    let top = if from_top { y } else { y + (height - h) / 2.0 };
    context.draw_image_with_html_image_element_and_dw_and_dh(image, x + (width - w) / 2.0, top, w, h)
}
pub fn words(context: &CanvasRenderingContext2d, text: &str, font: &str, color: &str, x: f64, y: f64) {
    context.set_font(&format!("{font} sans-serif"));
    context.set_fill_style_str(color);
    let _ = context.fill_text(text, x, y);
}
fn draw(story: &Story, color: &str) -> Result<HtmlCanvasElement, JsValue> {
    const POSTER: [f64; 4] = [150.0, 242.0, 780.0, 1170.0];
    let movie = &story.movie;
    let (canvas, context) = tickets::canvas(1080.0, 1920.0).ok_or("no canvas")?;
    let line = |from: f64, to: f64, y: f64, color: &str| {
        context.set_stroke_style_str(color);
        context.set_line_width(2.0);
        context.begin_path();
        context.move_to(from, y);
        context.line_to(to, y);
        context.stroke();
    };
    let base = from_hex(color);
    let shade = context.create_linear_gradient(0.0, 0.0, 1080.0, 1920.0);
    shade.add_color_stop(0.0, &mix(base, 255.0, 0.12))?;
    shade.add_color_stop(0.45, &mix(base, 0.0, 0.18))?;
    shade.add_color_stop(1.0, &mix(base, 0.0, 0.52))?;
    context.set_fill_style_canvas_gradient(&shade);
    context.fill_rect(0.0, 0.0, 1080.0, 1920.0);

    line(90.0, 385.0, 92.0, "rgba(255,181,71,.32)");
    line(695.0, 990.0, 92.0, "rgba(255,181,71,.32)");
    context.set_text_align("center");
    words(&context, "TAITHAI", "700 20px", GOLD, MIDDLE, 100.0);
    words(&context, "MOVIE MEMORY", "700 45px", CREAM, MIDDLE, 168.0);
    words(&context, "PERSONAL CINEMA ARCHIVE", "500 17px", GRAY, MIDDLE, 202.0);

    let frame = || {
        context.begin_path();
        context.round_rect_with_f64(POSTER[0], POSTER[1], POSTER[2], POSTER[3], 32.0)
    };
    context.save();
    context.set_shadow_color("rgba(0,0,0,.72)");
    context.set_shadow_blur(85.0);
    context.set_shadow_offset_y(35.0);
    context.set_fill_style_str("#21160f");
    frame()?;
    context.fill();
    context.restore();
    context.save();
    frame()?;
    context.clip();
    match &story.poster {
        Some(image) => cover(&context, image, POSTER, false)?,
        None => words(&context, "🎬", "150px", CREAM, MIDDLE, 850.0),
    }
    context.restore();
    context.set_stroke_style_str("rgba(255,181,71,.52)");
    context.set_line_width(3.0);
    frame()?;
    context.stroke();

    let date = long_date(&movie.watch_date, "en-GB").unwrap_or_else(|| "Date not specified".into());
    let owner = home::username().map_or("@guest".into(), |name| format!("@{name}"));
    words(&context, "WATCHED", "700 27px", CREAM, MIDDLE, 1510.0);
    words(&context, &date.to_uppercase(), "700 36px", GOLD, MIDDLE, 1562.0);
    words(&context, &format!("FROM {owner}"), "700 22px", GOLD, MIDDLE, 1607.0);
    words(&context, "AT", "600 18px", GRAY, MIDDLE, 1645.0);
    let place = match movie.format.as_str() {
        _ if !movie.cinema.is_empty() => &movie.cinema,
        CINEMA => "Cinema",
        "แผ่น / Digital" => "Disc / Digital",
        "เทศกาลหนัง" => "Film Festival",
        "อื่น ๆ" => "Other",
        other => other,
    };
    context.set_font("600 27px sans-serif");
    let wide = context.measure_text(place)?.width() > 820.0;
    words(&context, place, if wide { "600 23px" } else { "600 27px" }, CREAM, MIDDLE, 1690.0);

    line(78.0, 1002.0, 1725.0, "rgba(255,181,71,.28)");
    context.set_text_align("left");
    words(&context, "↗  taithai.app/Movie-Memory", "700 24px", GOLD, 78.0, 1788.0);
    context.set_text_align("right");
    words(&context, &stars(movie.rating), "700 36px", GOLD, 1002.0, 1768.0);
    let rated = if movie.rating > 0.0 { format!("{} / 5 STARS", movie.rating) } else { "NOT RATED".into() };
    words(&context, &rated, "600 18px", CREAM, 1002.0, 1803.0);
    Ok(canvas)
}
