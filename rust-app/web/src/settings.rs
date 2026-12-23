use crate::{discovery, dom::*, preferences::{self, say}};
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::{JsFuture, spawn_local};
use web_sys::{Blob, BlobPropertyBag, HtmlElement, HtmlInputElement, Url};

const CONSENT_KEY: &str = "taithai.analytics-consent.v1";

fn consent() -> Option<String> {
    let saved: serde_json::Value = serde_json::from_str(&load(CONSENT_KEY)?).ok()?;
    let choice = saved["choice"].as_str()?;
    (saved["version"] == 1 && matches!(choice, "granted" | "denied")).then(|| choice.to_owned())
}

pub fn start() {
    for button in all("[data-pref]") {
        let (key, value) = (attr(&button, "data-pref"), attr(&button, "data-value"));
        on(&button, "click", move |_| preferences::set(&key, &value));
    }
    for button in all("[data-consent]") {
        let choice = attr(&button, "data-consent");
        on(&button, "click", move |_| {
            let updated: String = js_sys::Date::new_0().to_iso_string().into();
            let record = serde_json::json!({ "version": 1, "choice": choice, "updatedAt": updated });
            save(CONSENT_KEY, &record.to_string());
            sync();
        });
    }
    on(&by_id::<HtmlElement>("exportPreferences"), "click", |_| {
        let options = BlobPropertyBag::new();
        options.set_type("application/json");
        let parts = js_sys::Array::of1(&preferences::backup().into());
        let url = Blob::new_with_str_sequence_and_options(&parts, &options).and_then(|blob| Url::create_object_url_with_blob(&blob));
        if let Ok(url) = url {
            download("taithai-settings.json", &url);
            after(1000, move || drop(Url::revoke_object_url(&url)));
            announce(say("ดาวน์โหลดไฟล์การตั้งค่าแล้ว", "Settings file downloaded"), false);
        }
    });
    on(&by_id::<HtmlElement>("importPreferences"), "change", |event| {
        let input: HtmlInputElement = event.target().expect("input event").unchecked_into();
        let Some(file) = input.files().and_then(|files| files.get(0)) else { return };
        spawn_local(async move {
            let json = if file.size() <= 16384.0 { JsFuture::from(file.text()).await.ok() } else { None };
            let done = json.and_then(|json| json.as_string()).is_some_and(|json| preferences::import(&json));
            input.set_value("");
            if done {
                announce(say("นำเข้าการตั้งค่าแล้ว", "Settings imported"), false);
            } else {
                announce(say("ไฟล์ไม่ใช่การตั้งค่า Taithai ที่รองรับ หรือไฟล์ใหญ่เกินไป ค่าปัจจุบันยังอยู่", "This is not a supported Taithai settings file, or it is too large. Your settings are unchanged."), true);
            }
        });
    });
    on(&by_id::<HtmlElement>("resetPreferences"), "click", |_| {
        let question = say("คืนค่าธีม สี ภาษา ขนาดข้อความ และการเคลื่อนไหวหรือไม่ ข้อมูลแอปและความยินยอมสถิติจะยังอยู่", "Reset theme, color, language, text size and motion? App data and analytics consent will be kept.");
        if window().confirm_with_message(question).unwrap_or(false) {
            preferences::reset();
            announce(say("คืนค่าหน้าตาเริ่มต้นแล้ว ข้อมูลแอปยังอยู่", "Appearance reset. Your app data is kept."), false);
        }
    });
    preferences::watch(sync);
    discovery::start(|_| {});
}

fn sync() {
    for button in all("[data-pref]") {
        let selected = preferences::get(&attr(&button, "data-pref")) == attr(&button, "data-value");
        set_attr(&button, "aria-pressed", &selected.to_string());
    }
    let choice = consent();
    for button in all("[data-consent]") {
        set_attr(&button, "aria-pressed", &(choice.as_deref() == Some(&attr(&button, "data-consent"))).to_string());
    }
    by_id::<HtmlElement>("preferenceSaveState").set_text_content(Some(if preferences::persisted() {
        say("บันทึกบนอุปกรณ์นี้", "Saved on this device")
    } else {
        say("ใช้ได้เฉพาะครั้งนี้ เบราว์เซอร์ไม่ให้บันทึก", "Session only: browser storage is unavailable")
    }));
    by_id::<HtmlElement>("consentState").set_text_content(Some(match choice.as_deref() {
        Some("granted") => say("อนุญาตสถิติการใช้งานแล้ว ถอนความยินยอมได้ทุกเมื่อ", "Analytics allowed. You can withdraw at any time."),
        Some(_) => say("ไม่ส่งสถิติการใช้งาน ใช้เว็บไซต์ได้ตามปกติ", "Analytics declined. The website remains usable."),
        None => say("ยังไม่ได้เลือก จึงยังไม่เริ่มเก็บสถิติ", "No choice yet, so tracking has not started."),
    }));
}

fn announce(message: &str, error: bool) {
    let status: HtmlElement = by_id("settingsMessage");
    status.set_text_content(Some(message));
    status.set_hidden(false);
    let _ = status.class_list().toggle_with_force("notice-error", error);
}
