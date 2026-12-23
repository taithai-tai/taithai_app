//! QR reader for the camera and pictures. Images never leave this device.
use crate::{account, dom::*};
use std::{cell::{Cell, RefCell}, rc::Rc};
use taithai_core::qr;
use wasm_bindgen::{JsCast, JsValue, prelude::*};
use wasm_bindgen_futures::{JsFuture, spawn_local};
use web_sys::{
    CanvasRenderingContext2d, File, HtmlButtonElement, HtmlCanvasElement, HtmlElement, HtmlImageElement, HtmlInputElement,
    HtmlVideoElement, MediaStream, MediaStreamConstraints, MediaStreamTrack, Url,
};

/// Larger pictures are scaled down before reading.
const MAX_SIDE: f64 = 2048.0;
const FRAME_PAUSE: i32 = 200;
const CAMERA: &str = r#"{"video":{"facingMode":{"ideal":"environment"},"width":{"ideal":1280}},"audio":false}"#;
const UNREADABLE: &str = "อ่านรูปภาพไม่สำเร็จ ลองใช้ภาพอื่นที่คิวอาร์โค้ดชัดเจน";

// Some browsers have a detector of their own, which web-sys does not cover. It gets a second look at what Rust cannot read.
#[wasm_bindgen(inline_js = r#"
let detector;
export async function detect(source) {
  try {
    detector ??= new BarcodeDetector({ formats: ['qr_code'] });
    return (await detector.detect(source)).find(code => code.rawValue)?.rawValue;
  } catch {}
}
"#)]
extern "C" {
    async fn detect(source: &JsValue) -> JsValue;
}

enum Source {
    Camera(HtmlVideoElement),
    Picture(HtmlImageElement),
}

#[derive(Default)]
struct Scanner {
    /// Goes up whenever a scan starts or stops, so late answers from an earlier one are ignored.
    generation: Cell<u32>,
    stream: RefCell<Option<MediaStream>>,
    preview: RefCell<Option<String>>,
    latest: RefCell<String>,
    canvas: RefCell<Option<HtmlCanvasElement>>,
}

fn status(message: &str, kind: &str) {
    let status: HtmlElement = by_id("status");
    status.set_text_content(Some(message));
    status.set_class_name(format!("status {kind}").trim_end());
}
fn disable(id: &str, disabled: bool) {
    by_id::<HtmlButtonElement>(id).set_disabled(disabled);
}
fn show_picture(picture: bool) {
    by_id::<HtmlElement>("imagePreview").set_hidden(!picture);
    by_id::<HtmlElement>("video").set_hidden(picture);
}
fn stop_tracks(stream: &MediaStream) {
    for track in stream.get_tracks().iter() {
        track.unchecked_into::<MediaStreamTrack>().stop();
    }
}
async fn pause(milliseconds: i32) {
    let wait = js_sys::Promise::new(&mut |done, _| {
        let _ = window().set_timeout_with_callback_and_timeout_and_arguments_0(&done, milliseconds);
    });
    let _ = JsFuture::from(wait).await;
}

pub fn start() {
    let app = Rc::new(Scanner::default());
    let click = |id: &str, run: fn(&Rc<Scanner>)| {
        let app = app.clone();
        on(&by_id::<HtmlElement>(id), "click", move |_| run(&app));
    };
    click("startBtn", Scanner::start_camera);
    click("stopBtn", |app| {
        app.stop();
        status("หยุดการสแกนกล้องแล้ว", "");
    });
    click("copyBtn", |app| app.copy());
    click("openBtn", |app| {
        let _ = window().open_with_url_and_target_and_features(&app.latest.borrow(), "_blank", "noopener,noreferrer");
    });
    let input: HtmlInputElement = by_id("fileInput");
    on(&input.clone(), "change", {
        let app = app.clone();
        move |_| {
            if let Some(file) = input.files().and_then(|files| files.get(0)) {
                input.set_value("");
                app.scan_file(file);
            }
        }
    });
    on(&document(), "visibilitychange", {
        let app = app.clone();
        move |_| {
            if document().hidden() && app.stream.borrow().is_some() {
                app.stop();
                status("หยุดกล้องเมื่อออกจากหน้านี้ กดเริ่มสแกนกล้องเพื่อใช้อีกครั้ง", "");
            }
        }
    });
    on(&window(), "pagehide", move |_| {
        app.stop();
    });
    account::start_bar(|_| {});
}

impl Scanner {
    fn is_current(&self, generation: u32) -> bool {
        self.generation.get() == generation
    }

    /// Ends any scan and returns the number for the next one.
    fn stop(&self) -> u32 {
        self.generation.set(self.generation.get() + 1);
        if let Some(stream) = self.stream.take() {
            stop_tracks(&stream);
        }
        by_id::<HtmlVideoElement>("video").set_src_object(None);
        let _ = by_id::<HtmlElement>("scannerLine").class_list().remove_1("active");
        disable("startBtn", false);
        disable("stopBtn", true);
        self.generation.get()
    }

    fn show(&self, value: &str) {
        let shown = if value.is_empty() { "ยังไม่มีผลลัพธ์" } else { value };
        by_id::<HtmlElement>("resultText").set_text_content(Some(shown));
        let site = Url::new(value).ok().filter(|url| ["https:", "http:"].contains(&url.protocol().as_str()));
        let kind: HtmlElement = by_id("resultKind");
        kind.set_hidden(value.is_empty());
        kind.set_text_content(Some(&match &site {
            Some(url) => format!("เว็บไซต์ · {}", url.hostname()),
            None => qr::purpose(value).unwrap_or("ข้อความ").to_owned(),
        }));
        disable("copyBtn", value.is_empty());
        disable("openBtn", site.is_none());
        self.latest.replace(value.to_owned());
    }

    fn start_camera(self: &Rc<Self>) {
        let generation = self.stop();
        let devices = window().navigator().media_devices().ok().filter(|devices| !AsRef::<JsValue>::as_ref(devices).is_undefined());
        let Some(devices) = devices else {
            status("เบราว์เซอร์นี้เปิดกล้องไม่ได้ กรุณาเลือกสแกนจากรูปแทน", "err");
            return;
        };
        disable("startBtn", true);
        disable("stopBtn", false);
        status("กำลังขอเปิดกล้อง อนุญาตสิทธิ์กล้องในเบราว์เซอร์เพื่อเริ่มสแกน", "");
        let app = self.clone();
        spawn_local(async move {
            let opened = async {
                let wanted: MediaStreamConstraints = js_sys::JSON::parse(CAMERA)?.unchecked_into();
                let stream: MediaStream = JsFuture::from(devices.get_user_media_with_constraints(&wanted)?).await?.unchecked_into();
                if !app.is_current(generation) {
                    stop_tracks(&stream);
                    return Ok(None);
                }
                let video: HtmlVideoElement = by_id("video");
                video.set_src_object(Some(&stream));
                app.stream.replace(Some(stream));
                if document().hidden() {
                    app.stop();
                    status("กดเริ่มสแกนกล้องเมื่อกลับมาที่หน้านี้", "");
                    return Ok(None);
                }
                show_picture(false);
                JsFuture::from(video.play()?).await?;
                Ok::<_, JsValue>(Some(video))
            }
            .await;
            if !app.is_current(generation) {
                return;
            }
            match opened {
                Ok(Some(video)) => app.watch(video, generation).await,
                Ok(None) => {}
                Err(error) => {
                    app.stop();
                    status(camera_problem(&error), "err");
                }
            }
        });
    }

    async fn watch(&self, video: HtmlVideoElement, generation: u32) {
        let _ = by_id::<HtmlElement>("scannerLine").class_list().add_1("active");
        status("กำลังสแกนจากกล้อง วาง QR ให้อยู่ในภาพ", "");
        let source = Source::Camera(video);
        while self.is_current(generation) {
            let found = self.read(&source).await;
            if !self.is_current(generation) {
                return;
            }
            match found {
                Ok(None) => pause(FRAME_PAUSE).await,
                found => {
                    self.stop();
                    self.finish(found);
                }
            }
        }
    }

    fn scan_file(self: &Rc<Self>, file: File) {
        let generation = self.stop();
        self.show("");
        if !file.type_().is_empty() && !file.type_().starts_with("image/") {
            status("กรุณาเลือกไฟล์รูปภาพที่มีคิวอาร์โค้ด", "err");
            return;
        }
        let Ok(url) = Url::create_object_url_with_blob(&file) else {
            status(UNREADABLE, "err");
            return;
        };
        if let Some(old) = self.preview.replace(Some(url.clone())) {
            let _ = Url::revoke_object_url(&old);
        }
        status("กำลังสแกนรูปภาพ", "");
        let app = self.clone();
        spawn_local(async move {
            let picture: HtmlImageElement = by_id("imagePreview");
            picture.set_src(&url);
            let loaded = JsFuture::from(picture.decode()).await;
            if !app.is_current(generation) {
                return;
            }
            if loaded.is_err() {
                show_picture(false);
                status("เปิดรูปภาพนี้ไม่ได้ ลองใช้ไฟล์ PNG หรือ JPEG", "err");
                return;
            }
            show_picture(true);
            // Lets the picture appear before the work starts.
            pause(0).await;
            let found = app.read(&Source::Picture(picture)).await;
            if app.is_current(generation) {
                app.finish(found);
            }
        });
    }

    fn finish(&self, found: Result<Option<String>, JsValue>) {
        match found {
            Ok(Some(text)) => {
                self.show(&text);
                status("อ่าน QR สำเร็จแล้ว", "ok");
            }
            Ok(None) => status("ไม่พบ QR ในรูปภาพนี้ ลองใช้ภาพที่คมชัดและเห็นโค้ดครบทั้งสี่มุม", "err"),
            Err(_) => status(UNREADABLE, "err"),
        }
    }

    async fn read(&self, source: &Source) -> Result<Option<String>, JsValue> {
        let (width, height) = match source {
            Source::Camera(video) => (video.video_width(), video.video_height()),
            Source::Picture(picture) => (picture.natural_width(), picture.natural_height()),
        };
        if width == 0 || height == 0 {
            return Ok(None);
        }
        let scale = f64::min(1.0, MAX_SIDE / f64::from(width.max(height)));
        let side = |length: u32| (f64::from(length) * scale).round().max(1.0);
        let (width, height) = (side(width), side(height));

        let canvas = self.canvas.borrow_mut().get_or_insert_with(|| make("canvas", "")).clone();
        canvas.set_width(width as u32);
        canvas.set_height(height as u32);
        let options = js_sys::Object::new();
        js_sys::Reflect::set(&options, &"willReadFrequently".into(), &true.into())?;
        let context: CanvasRenderingContext2d =
            canvas.get_context_with_context_options("2d", &options)?.ok_or("canvas is unavailable")?.unchecked_into();
        let source: &JsValue = match source {
            Source::Camera(video) => {
                context.draw_image_with_html_video_element_and_dw_and_dh(video, 0.0, 0.0, width, height)?;
                video
            }
            Source::Picture(picture) => {
                context.draw_image_with_html_image_element_and_dw_and_dh(picture, 0.0, 0.0, width, height)?;
                picture
            }
        };
        let pixels = context.get_image_data(0.0, 0.0, width, height)?.data();
        Ok(match qr::read(&pixels, width as usize) {
            Some(text) => Some(text),
            None => detect(source).await.as_string(),
        })
    }

    fn copy(&self) {
        let copied = window().navigator().clipboard().write_text(&self.latest.borrow());
        spawn_local(async move {
            match JsFuture::from(copied).await {
                Ok(_) => status("คัดลอกข้อความแล้ว 📋", "ok"),
                Err(_) => status("คัดลอกไม่สำเร็จ กรุณาเลือกข้อความแล้วคัดลอกเอง", "err"),
            }
        });
    }
}

fn camera_problem(error: &JsValue) -> &'static str {
    let name = js_sys::Reflect::get(error, &"name".into()).ok().and_then(|name| name.as_string()).unwrap_or_default();
    match name.as_str() {
        "NotAllowedError" => "ยังไม่ได้อนุญาตกล้อง เปิดสิทธิ์กล้องในเบราว์เซอร์ หรือเลือกสแกนจากรูปได้",
        "NotFoundError" => "ไม่พบกล้องในอุปกรณ์นี้ กรุณาเลือกสแกนจากรูป",
        _ => "เปิดกล้องไม่สำเร็จ ลองปิดแอปอื่นที่ใช้กล้อง หรือเลือกสแกนจากรูป",
    }
}
