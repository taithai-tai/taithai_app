//! URL shortener. Links are created by the existing service, so they appear on both editions.
use crate::{account, dom::*};
use serde::Deserialize;
use std::{cell::{Cell, RefCell}, rc::Rc};
use taithai_core::links::valid_short_url;
use wasm_bindgen::{JsCast, JsValue};
use wasm_bindgen_futures::{JsFuture, spawn_local};
use web_sys::{HtmlAnchorElement, HtmlButtonElement, HtmlElement, HtmlFormElement, HtmlInputElement, RequestInit, Response, Url};

const STORE_KEY: &str = "taithai_short_links_v2";

fn valid_url(value: &str) -> bool {
    Url::new(value).is_ok_and(|url| {
        matches!(url.protocol().as_str(), "http:" | "https:") && url.username().is_empty() && url.password().is_empty()
    })
}
fn message(text: &str) {
    let result: HtmlElement = by_id("result");
    style(&result, "display", "block");
    result.set_text_content(Some(text));
}
fn encode(text: &str) -> String {
    js_sys::encode_uri_component(text).into()
}

/// A retry of the same link reuses its id, so the service never creates it twice.
struct Pending {
    url: String,
    uid: Option<String>,
    request_id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Created {
    code: String,
    short_url: String,
}

pub fn start() {
    let links = Rc::new(MyLinks::default());
    let pending = Rc::new(RefCell::new(None));
    let button: HtmlButtonElement = by_id("createBtn");
    let submit = Rc::new({
        let (links, button) = (links.clone(), button.clone());
        move || {
            let url = by_id::<HtmlInputElement>("longUrl").value().trim().to_owned();
            if button.disabled() {
                return;
            }
            if !valid_url(&url) {
                message("กรุณาใส่ URL ที่ถูกต้อง (http หรือ https)");
                return;
            }
            button.set_disabled(true);
            message("กำลังสร้างลิงก์ที่เปิดข้ามอุปกรณ์ได้…");
            let (links, button, pending) = (links.clone(), button.clone(), pending.clone());
            spawn_local(async move {
                match create(&url, &pending).await {
                    Ok(created) => {
                        show(&url, &created);
                        links.load(false);
                    }
                    Err(error) => message(&error),
                }
                button.set_disabled(false);
            });
        }
    });
    on(&button, "click", {
        let submit = submit.clone();
        move |_| submit()
    });
    on(&by_id::<HtmlElement>("longUrl"), "keydown", move |event| {
        if event.unchecked_ref::<web_sys::KeyboardEvent>().key() == "Enter" {
            submit();
        }
    });
    on(&by_id::<HtmlElement>("more-shortlinks"), "click", {
        let links = links.clone();
        move |_| links.load(true)
    });
    account::start_bar(move |_| links.load(false));
}

async fn create(url: &str, pending: &RefCell<Option<Pending>>) -> Result<Created, String> {
    let offline = |_: JsValue| "เชื่อมต่อบริการลิงก์ย่อไม่ได้ กรุณาลองใหม่".to_owned();
    // Without this check a failed session lookup would create a link nobody owns.
    let session = account::token().await.map_err(|_| "ตรวจสอบบัญชีไม่สำเร็จ กรุณาลองใหม่".to_owned())?;
    let (uid, token) = session.unzip();
    let request_id = {
        let mut pending = pending.borrow_mut();
        if !pending.as_ref().is_some_and(|last| last.url == url && last.uid == uid) {
            let request_id = window().crypto().map_err(offline)?.random_uuid();
            *pending = Some(Pending { url: url.to_owned(), uid, request_id });
        }
        pending.as_ref().map(|last| last.request_id.clone()).unwrap_or_default()
    };
    let headers = web_sys::Headers::new().map_err(offline)?;
    headers.set("Content-Type", "application/json").map_err(offline)?;
    if let Some(token) = token {
        headers.set("Authorization", &format!("Bearer {token}")).map_err(offline)?;
    }
    let options = RequestInit::new();
    options.set_method("POST");
    options.set_headers(&headers);
    options.set_body(&serde_json::json!({ "url": url, "requestId": request_id }).to_string().into());
    let response: Response =
        JsFuture::from(window().fetch_with_str_and_init("/api/shortlinks", &options)).await.map_err(offline)?.unchecked_into();
    let body = JsFuture::from(response.text().map_err(offline)?).await.map_err(offline)?.as_string().unwrap_or_default();
    if !response.ok() {
        let error = serde_json::from_str::<serde_json::Value>(&body).ok().and_then(|body| Some(body["error"].as_str()?.to_owned()));
        return Err(error.unwrap_or_else(|| "สร้างลิงก์ไม่สำเร็จ กรุณาลองใหม่".into()));
    }
    let created: Option<Created> = serde_json::from_str(&body).ok();
    created.filter(|created| valid_short_url(&created.short_url)).ok_or_else(|| "ลิงก์ที่ได้รับไม่ถูกต้อง".into())
}

fn show(url: &str, created: &Created) {
    let mut history: serde_json::Map<String, serde_json::Value> =
        load(STORE_KEY).and_then(|json| serde_json::from_str(&json).ok()).unwrap_or_default();
    history.insert(created.code.clone(), serde_json::json!({ "url": url, "shortUrl": created.short_url, "createdAt": js_sys::Date::now() }));
    save(STORE_KEY, &serde_json::Value::Object(history).to_string());

    message("ลิงก์ย่อพร้อมใช้ข้ามอุปกรณ์และนำไปสร้าง QR ได้");
    let link: HtmlAnchorElement = make("a", &created.short_url);
    link.set_href(&created.short_url);
    link.set_target("_blank");
    link.set_rel("noopener");
    let copy: HtmlButtonElement = make("button", "คัดลอกลิงก์");
    let short = created.short_url.clone();
    on(&copy.clone(), "click", move |_| {
        let (copy, copying) = (copy_target(), window().navigator().clipboard().write_text(&short));
        spawn_local(async move {
            let done = JsFuture::from(copying).await.is_ok();
            copy.set_text_content(Some(if done { "คัดลอกแล้ว ✓" } else { "กรุณาเลือกและคัดลอกลิงก์ด้านบน" }));
        });
    });
    copy.set_id("copyShortlink");
    copy.set_type("button");
    let result: HtmlElement = by_id("result");
    for node in [
        make::<HtmlElement>("br", ""), link.into(), make("br", ""), copy.into(), make("span", " · "),
        qr_link("สร้าง QR ของลิงก์นี้", &created.short_url),
    ] {
        let _ = result.append_child(&node);
    }
}
fn copy_target() -> HtmlElement {
    by_id("copyShortlink")
}
fn qr_link(label: &str, url: &str) -> HtmlElement {
    let link: HtmlAnchorElement = make("a", label);
    link.set_href(&format!("/rust/QR-Code-Generator/#url={}", encode(url)));
    link.into()
}

#[derive(Deserialize)]
struct Record {
    code: String,
    destination: String,
    label: Option<String>,
    active: bool,
    created_at: String,
}

#[derive(Default)]
struct MyLinks {
    generation: Cell<u32>,
    cursor: RefCell<Option<(String, String)>>,
}

fn status(text: &str) {
    by_id::<HtmlElement>("my-shortlinks-status").set_text_content(Some(text));
}

impl MyLinks {
    fn load(self: &Rc<Self>, more: bool) {
        let generation = self.generation.get() + 1;
        self.generation.set(generation);
        let (list, button): (HtmlElement, HtmlElement) = (by_id("my-shortlink-list"), by_id("more-shortlinks"));
        if !more {
            list.set_text_content(None);
            self.cursor.replace(None);
            status("");
        }
        let user = account::current();
        by_id::<HtmlElement>("my-shortlinks").set_hidden(user.is_none());
        button.set_hidden(true);
        let Some(user) = user else { return };
        let links = self.clone();
        spawn_local(async move {
            let rows = links.fetch(&user.uid).await;
            // A newer request or another account has taken over.
            if links.generation.get() != generation || !account::is_current(&user.uid) {
                return;
            }
            let Some(rows) = rows else {
                status("โหลดรายการไม่ได้");
                button.set_hidden(false);
                return;
            };
            if let Some(last) = rows.last() {
                links.cursor.replace(Some((last.created_at.clone(), last.code.clone())));
            }
            for record in &rows {
                let _ = list.append_child(&row(record, &user.uid));
            }
            button.set_hidden(rows.len() < 50);
            status(if list.child_element_count() == 0 { "ลิงก์ที่สร้างขณะเข้าสู่ระบบจะแสดงที่นี่" } else { "" });
        });
    }

    async fn fetch(&self, uid: &str) -> Option<Vec<Record>> {
        let (time, code) = self.cursor.borrow().clone().unzip();
        let payload = serde_json::json!({ "before_time": time, "before_code": code.unwrap_or_default() });
        serde_json::from_str(&call(uid, "taithai_shortlink_list", &payload).await?).ok()
    }
}

/// Refuses to act when the signed-in account is no longer the one that asked.
async fn call(uid: &str, name: &str, payload: &serde_json::Value) -> Option<String> {
    let (current, token) = account::token().await.ok()??;
    if current != uid {
        return None;
    }
    account::call(name, payload, &token).await.ok()
}

fn row(record: &Record, uid: &str) -> HtmlFormElement {
    let form: HtmlFormElement = make("form", "");
    let url = format!("https://taith.app/S/{}/", record.code);
    let link: HtmlAnchorElement = make("a", url.trim_start_matches("https://"));
    link.set_href(&url);
    let title: HtmlInputElement = make("input", "");
    title.set_max_length(80);
    title.set_value(record.label.as_deref().unwrap_or_default());
    title.set_placeholder("ชื่อช่วยจำ");
    set_attr(&title, "aria-label", &format!("ชื่อช่วยจำของ {}", record.code));
    let active: HtmlInputElement = make("input", "");
    active.set_type("checkbox");
    active.set_checked(record.active);
    let label: HtmlElement = make("label", " เปิดใช้ลิงก์");
    let _ = label.prepend_with_node_1(&active);
    let submit: HtmlButtonElement = make("button", "บันทึก");
    submit.set_type("submit");
    for node in [link.into(), make::<HtmlElement>("p", &record.destination), title.clone().into(), label, submit.clone().into(), qr_link("สร้าง QR", &url)] {
        let _ = form.append_child(&node);
    }
    let (code, uid) = (record.code.clone(), uid.to_owned());
    on(&form, "submit", move |event| {
        event.prevent_default();
        submit.set_disabled(true);
        let payload = serde_json::json!({ "short_code": code, "title": title.value(), "enabled": active.checked() });
        let (uid, submit) = (uid.clone(), submit.clone());
        spawn_local(async move {
            let saved = call(&uid, "taithai_shortlink_update", &payload).await;
            if account::is_current(&uid) {
                status(match saved.as_deref() {
                    Some("true") => "บันทึกการเปลี่ยนแปลงแล้ว",
                    Some(_) => "ไม่พบลิงก์ของบัญชีนี้",
                    None => "บันทึกไม่ได้ กรุณาลองอีกครั้ง",
                });
            }
            submit.set_disabled(false);
        });
    });
    form
}
