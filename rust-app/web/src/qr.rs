//! QR generator. Encoding, drawing and the scan check all run on this device.
use crate::{account, dom::*};
use std::{cell::{Cell, RefCell}, f64::consts::TAU, rc::Rc};
use taithai_core::qr::{Drawing, Matrix};
use wasm_bindgen::{JsCast, JsValue, prelude::*};
use wasm_bindgen_futures::{JsFuture, spawn_local};
use web_sys::{
    Blob, CanvasRenderingContext2d, ClipboardItem, FileReader, HtmlButtonElement, HtmlCanvasElement, HtmlElement, HtmlImageElement,
    HtmlInputElement, HtmlSelectElement, HtmlTextAreaElement, KeyboardEvent, Url, UrlSearchParams,
};

const TOO_LONG: &str = "ข้อมูลยาวเกินความจุ QR กรุณาย่อข้อความหรือลิงก์";

#[derive(Default)]
struct Generator {
    generation: Cell<u32>,
    logo: RefCell<Option<String>>,
    canvas: RefCell<Option<HtmlCanvasElement>>,
}

fn select(id: &str) -> String {
    by_id::<HtmlSelectElement>(id).value()
}
fn number(id: &str) -> u32 {
    select(id).parse().unwrap_or(0)
}
fn color(id: &str) -> String {
    by_id::<HtmlInputElement>(id).value()
}
fn content() -> String {
    by_id::<HtmlTextAreaElement>("text").value().trim().to_owned()
}
fn status(message: &str, kind: &str) {
    let status: HtmlElement = by_id("status");
    status.set_text_content(Some(message));
    status.set_class_name(format!("status {kind}").trim_end());
}

pub fn start() {
    let app = Rc::new(Generator::default());
    let bind = |id: &str, name: &str, run: fn(&Rc<Generator>)| {
        let app = app.clone();
        on(&by_id::<HtmlElement>(id), name, move |_| run(&app));
    };
    bind("generateBtn", "click", Generator::generate);
    bind("downloadBtn", "click", |app| app.download());
    bind("copyBtn", "click", |app| app.copy());
    bind("openImageBtn", "click", |app| app.open());
    bind("clearBtn", "click", |app| {
        by_id::<HtmlTextAreaElement>("text").set_value("");
        app.discard();
        status("", "");
    });
    bind("runTestsBtn", "click", |_| self_test());
    bind("logoInput", "change", Generator::choose_logo);
    bind("removeLogoBtn", "click", Generator::remove_logo);
    bind("logoSize", "input", |_| {
        by_id::<HtmlElement>("logoSizeValue").set_text_content(Some(&format!("{}%", color("logoSize"))));
    });
    for id in ["darkColor", "lightColor"] {
        bind(id, "input", |_| color_labels());
    }
    for id in ["size", "margin", "density", "dotStyle", "cornerStyle", "darkColor", "lightColor", "logoSize"] {
        bind(id, "change", |app| {
            if !content().is_empty() {
                app.generate();
            }
        });
    }
    on(&by_id::<HtmlElement>("text"), "keydown", {
        let app = app.clone();
        move |event| {
            let key: &KeyboardEvent = event.unchecked_ref();
            if (key.ctrl_key() || key.meta_key()) && key.key() == "Enter" {
                app.generate();
            }
        }
    });

    let hash = window().location().hash().unwrap_or_default();
    let preset = UrlSearchParams::new_with_str(hash.trim_start_matches('#')).ok().and_then(|query| query.get("url"));
    if let Some(url) = preset.filter(|url| url.len() <= 4096 && (url.starts_with("https://") || url.starts_with("http://"))) {
        by_id::<HtmlTextAreaElement>("text").set_value(&url);
        app.generate();
    }
    if let Some(date) = released(true) {
        by_id::<HtmlElement>("lastUpdated").set_text_content(Some(&format!("อัปเดตล่าสุด {date} น. (เวลาไทย)")));
    }
    color_labels();
    self_test();
    account::start_bar(|_| {});
}

fn color_labels() {
    for (label, input) in [("darkValue", "darkColor"), ("lightValue", "lightColor")] {
        by_id::<HtmlElement>(label).set_text_content(Some(&color(input).to_uppercase()));
    }
}

fn new_canvas(size: u32) -> Result<(HtmlCanvasElement, CanvasRenderingContext2d), JsValue> {
    let canvas: HtmlCanvasElement = make("canvas", "");
    canvas.set_width(size);
    canvas.set_height(size);
    let context = canvas.get_context("2d")?.ok_or("canvas is unavailable")?.unchecked_into();
    Ok((canvas, context))
}

fn shape(context: &CanvasRenderingContext2d, x: f64, y: f64, width: f64, kind: &str, fill: &str) -> Result<(), JsValue> {
    context.set_fill_style_str(fill);
    context.begin_path();
    match kind {
        "circle" => context.arc(x + width / 2.0, y + width / 2.0, width / 2.0, 0.0, TAU)?,
        "rounded" => context.round_rect_with_f64(x, y, width, width, width * 0.22)?,
        _ => context.rect(x, y, width, width),
    }
    context.fill();
    Ok(())
}

/// Pixels per square and the position of the first. Whole pixels keep edges crisp and preserve the quiet zone.
fn layout(count: u32, size: u32, margin: u32) -> (u32, u32) {
    let unit = (size / (count + margin * 2)).max(1);
    (unit, (size - count * unit) / 2)
}

fn draw(matrix: &Matrix, size: u32, margin: u32) -> Result<(HtmlCanvasElement, CanvasRenderingContext2d), JsValue> {
    let (canvas, context) = new_canvas(size)?;
    let (dark, light, dots, corners) = (color("darkColor"), color("lightColor"), select("dotStyle"), select("cornerStyle"));
    let count = matrix.size();
    let (unit, offset) = layout(count as u32, size, margin);
    let at = |index: usize| f64::from(offset + index as u32 * unit);
    let unit = f64::from(unit);
    context.set_fill_style_str(&light);
    context.fill_rect(0.0, 0.0, f64::from(size), f64::from(size));
    for y in 0..count {
        for x in 0..count {
            if matrix.dark(x, y) && !matrix.in_corner(x, y) {
                shape(&context, at(x), at(y), unit, &dots, &dark)?;
            }
        }
    }
    for (x, y) in [(0, 0), (count - 7, 0), (0, count - 7)] {
        for (inset, width, fill) in [(0, 7.0, &dark), (1, 5.0, &light), (2, 3.0, &dark)] {
            shape(&context, at(x + inset), at(y + inset), width * unit, &corners, fill)?;
        }
    }
    Ok((canvas, context))
}

async fn draw_logo(context: &CanvasRenderingContext2d, size: u32, logo: &str) -> Result<(), JsValue> {
    let image = HtmlImageElement::new()?;
    image.set_src(logo);
    JsFuture::from(image.decode()).await?;
    let size = f64::from(size);
    let area = size * color("logoSize").parse().unwrap_or(20.0) / 100.0;
    let padding = f64::max(5.0, size * 0.018);
    let start = (size - area) / 2.0 - padding;
    context.set_fill_style_str(&color("lightColor"));
    context.begin_path();
    context.round_rect_with_f64(start, start, area + padding * 2.0, area + padding * 2.0, f64::max(8.0, area * 0.18))?;
    context.fill();
    let (width, height) = (f64::from(image.natural_width()), f64::from(image.natural_height()));
    let ratio = f64::min(area / width, area / height);
    let (width, height) = (width * ratio, height * ratio);
    context.draw_image_with_html_image_element_and_dw_and_dh(&image, (size - width) / 2.0, (size - height) / 2.0, width, height)
}

fn scans(context: &CanvasRenderingContext2d, count: usize, size: u32, margin: u32, expected: &str) -> Result<bool, JsValue> {
    let pixels = context.get_image_data(0.0, 0.0, f64::from(size), f64::from(size))?.data();
    let (unit, offset) = layout(count as u32, size, margin);
    let drawing = Drawing { rgba: &pixels, width: size as usize, count, unit: unit as usize, offset: offset as usize };
    Ok(drawing.read().as_deref() == Some(expected))
}

impl Generator {
    fn discard(&self) {
        self.generation.set(self.generation.get() + 1);
        self.canvas.replace(None);
        let _ = by_id::<HtmlElement>("qrImage").remove_attribute("src");
        preview(false);
    }

    fn generate(self: &Rc<Self>) {
        self.discard();
        let text = content();
        if text.is_empty() {
            status("กรุณาใส่ข้อมูลก่อนสร้าง QR code", "warn");
            return;
        }
        let logo = self.logo.borrow().clone();
        let (version, size, margin) = (number("density"), number("size"), number("margin"));
        let Some(matrix) = Matrix::encode(&text, logo.is_some(), version as u8) else {
            let side = 17 + version * 4;
            status(&if version == 0 { TOO_LONG.into() } else {
                format!("ข้อมูลไม่พอดีกับ {side} × {side} ช่อง กรุณาย่อข้อมูล เลือกจำนวนช่องเพิ่ม หรือใช้อัตโนมัติ")
            }, "bad");
            return;
        };
        if matrix.size() as u32 + margin * 2 > size {
            status("ข้อมูลมากเกินขนาดภาพ กรุณาเลือกภาพขนาดใหญ่ขึ้น", "bad");
            return;
        }
        let (app, generation) = (self.clone(), self.generation.get());
        spawn_local(async move {
            let drawn = async {
                let (canvas, context) = draw(&matrix, size, margin)?;
                if let Some(logo) = &logo {
                    draw_logo(&context, size, logo).await?;
                }
                let url = canvas.to_data_url()?;
                Ok::<_, JsValue>((canvas, context, url))
            }
            .await;
            if app.generation.get() != generation {
                return;
            }
            let Ok((canvas, context, url)) = drawn else {
                status("สร้างไฟล์ภาพไม่สำเร็จ", "bad");
                return;
            };
            set_attr(&by_id("qrImage"), "src", &url);
            preview(true);
            let count = matrix.size();
            match scans(&context, count, size, margin, &text) {
                Ok(true) => status(&format!("ตรวจแล้ว · อ่านข้อมูลตรงกับต้นฉบับ · {count} × {count} ช่อง"), "ok"),
                Ok(false) => status("ตัวอ่านยังสแกนภาพนี้ไม่ได้ ลองเพิ่มความต่างสี ลดขนาดโลโก้ หรือเลือกช่องสี่เหลี่ยม", "warn"),
                Err(_) => status("สร้างภาพแล้ว · ยังตรวจการสแกนไม่ได้ กรุณาทดลองอ่านก่อนพิมพ์", "warn"),
            }
            app.canvas.replace(Some(canvas));
        });
    }

    fn png(&self, missing: &str, run: impl FnOnce(Option<Blob>) + 'static) {
        let Some(canvas) = self.canvas.borrow().clone() else {
            status(missing, "warn");
            return;
        };
        let callback = Closure::once_into_js(run);
        if canvas.to_blob(callback.unchecked_ref()).is_err() {
            status("สร้างไฟล์ภาพไม่สำเร็จ", "bad");
        }
    }

    fn download(&self) {
        let size = number("size");
        let name: String = content()
            .chars()
            .take(30)
            .map(|c| if c.is_ascii_alphanumeric() || ('ก'..='๙').contains(&c) || c == '-' { c } else { '_' })
            .collect();
        self.png("กรุณาสร้าง QR code ก่อนดาวน์โหลด", move |blob| {
            match blob.and_then(|blob| Url::create_object_url_with_blob(&blob).ok()) {
                Some(url) => {
                    download(&format!("{name}-{size}px.png"), &url);
                    after(1000, move || drop(Url::revoke_object_url(&url)));
                    status("ดาวน์โหลดไฟล์ PNG แล้ว", "ok");
                }
                None => status("ดาวน์โหลดไม่สำเร็จ กรุณาลองอีกครั้ง", "bad"),
            }
        });
    }

    fn copy(&self) {
        self.png("กรุณาสร้าง QR code ก่อนคัดลอกรูป", |blob| {
            spawn_local(async move {
                let done = async {
                    let data = js_sys::Object::new();
                    js_sys::Reflect::set(&data, &"image/png".into(), &blob.ok_or("no image")?.into())?;
                    let item = ClipboardItem::new_with_record_from_str_to_blob_promise(&data)?;
                    let items = js_sys::Array::of1(&item);
                    JsFuture::from(window().navigator().clipboard().write(&items)).await
                }
                .await;
                match done {
                    Ok(_) => status("คัดลอกรูป PNG แล้ว", "ok"),
                    Err(_) => status("เบราว์เซอร์ไม่รองรับการคัดลอกรูป กรุณาใช้ดาวน์โหลด PNG", "warn"),
                }
            });
        });
    }

    fn open(&self) {
        self.png("กรุณาสร้าง QR code ก่อนเปิดรูป", |blob| {
            if let Some(url) = blob.and_then(|blob| Url::create_object_url_with_blob(&blob).ok()) {
                let _ = window().open_with_url_and_target_and_features(&url, "_blank", "noopener");
                after(60_000, move || drop(Url::revoke_object_url(&url)));
            }
        });
    }

    fn choose_logo(self: &Rc<Self>) {
        let input: HtmlInputElement = by_id("logoInput");
        let Some(file) = input.files().and_then(|files| files.get(0)) else { return };
        let problem = if !["image/png", "image/jpeg", "image/webp"].contains(&file.type_().as_str()) {
            Some("รองรับเฉพาะไฟล์ PNG, JPG และ WebP")
        } else if file.size() > 5.0 * 1024.0 * 1024.0 {
            Some("ไฟล์โลโก้ต้องมีขนาดไม่เกิน 5 MB")
        } else {
            None
        };
        if let Some(problem) = problem {
            status(problem, "bad");
            input.set_value("");
            return;
        }
        let Ok(reader) = FileReader::new() else { return };
        on(&reader, "error", |_| status("อ่านไฟล์โลโก้ไม่สำเร็จ", "bad"));
        on(&reader, "load", {
            let (app, reader) = (self.clone(), reader.clone());
            move |_| {
                let Some(data) = reader.result().ok().and_then(|data| data.as_string()) else { return };
                show_logo(Some((&data, &file.name())));
                app.logo.replace(Some(data));
                status("เพิ่มโลโก้แล้ว กดสร้าง QR Code เพื่อดูตัวอย่าง", "ok");
                app.redraw();
            }
        });
        let _ = reader.read_as_data_url(&input.files().and_then(|files| files.get(0)).expect("checked above"));
    }

    fn remove_logo(self: &Rc<Self>) {
        self.logo.replace(None);
        by_id::<HtmlInputElement>("logoInput").set_value("");
        show_logo(None);
        self.redraw();
    }
    fn redraw(self: &Rc<Self>) {
        if self.canvas.borrow().is_some() {
            self.generate();
        }
    }
}

fn preview(visible: bool) {
    style(&by_id("qrImage"), "display", if visible { "block" } else { "none" });
    style(&by_id("placeholder"), "display", if visible { "none" } else { "block" });
}
fn show_logo(logo: Option<(&str, &str)>) {
    let thumb: HtmlElement = by_id("logoThumb");
    match logo {
        Some((data, _)) => set_attr(&thumb, "src", data),
        None => drop(thumb.remove_attribute("src")),
    }
    style(&thumb, "display", if logo.is_some() { "block" } else { "none" });
    style(&by_id::<HtmlButtonElement>("removeLogoBtn"), "display", if logo.is_some() { "inline-flex" } else { "none" });
    let _ = by_id::<HtmlElement>("logoControls").class_list().toggle_with_force("active", logo.is_some());
    let name = logo.map_or("เลือกรูปโลโก้ PNG, JPG หรือ WebP", |(_, name)| name);
    by_id::<HtmlElement>("logoPickerText").set_text_content(Some(name));
}

fn self_test() {
    let size = |text: &str, robust: bool, version: u8| Matrix::encode(text, robust, version).map_or(0, |matrix| matrix.size());
    let frame = Matrix::encode("https://example.com", false, 0);
    let results = [
        ("จำนวนช่องอัตโนมัติใช้พื้นที่ตามปริมาณข้อมูล", size("https://example.com", false, 0) <= size("https://example.com", true, 0)),
        ("เลือก 21 × 21 ช่องได้", size("https://x.co", false, 1) == 21),
        ("เลือก 33 × 33 ช่องได้", size("test", false, 4) == 33),
        ("รองรับข้อความไทย", size("สวัสดีประเทศไทย", false, 0) >= 21),
        ("กรอบมุมมาตรฐาน", frame.is_some_and(|qr| qr.dark(0, 0) && !qr.dark(1, 1) && qr.dark(3, 3))),
    ];
    let lines: Vec<String> = results.iter().map(|(name, ok)| format!("{} {name}", if *ok { "✅" } else { "❌" })).collect();
    by_id::<HtmlElement>("testOutput").set_text_content(Some(&lines.join("\n")));
}
