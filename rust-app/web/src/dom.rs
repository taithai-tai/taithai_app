//! Small helpers over web-sys.
use wasm_bindgen::{JsCast, prelude::*};
use web_sys::{Document, Element, Event, EventTarget, HtmlElement, Storage, Window};

pub fn window() -> Window {
    web_sys::window().expect("runs in a browser")
}
pub fn document() -> Document {
    window().document().expect("page has a document")
}
pub fn root() -> HtmlElement {
    document().document_element().expect("page has a root").unchecked_into()
}
pub fn body() -> HtmlElement {
    document().body().expect("page has a body")
}

/// Page sources are checked in next to this code, so a missing id is a programming error.
pub fn by_id<T: JsCast>(id: &str) -> T {
    document().get_element_by_id(id).unwrap_or_else(|| panic!("missing #{id}")).unchecked_into()
}
pub fn all(selector: &str) -> Vec<HtmlElement> {
    within(&root(), selector)
}
pub fn within(parent: &Element, selector: &str) -> Vec<HtmlElement> {
    let nodes = parent.query_selector_all(selector).expect("valid selector");
    (0..nodes.length()).filter_map(|i| nodes.get(i)).map(|node| node.unchecked_into()).collect()
}
pub fn make<T: JsCast>(tag: &str, text: &str) -> T {
    let element = document().create_element(tag).expect("valid tag");
    element.set_text_content(Some(text));
    element.unchecked_into()
}

/// Listeners live as long as the page.
pub fn on(target: &EventTarget, name: &str, run: impl FnMut(Event) + 'static) {
    let closure = Closure::<dyn FnMut(Event)>::new(run);
    let _ = target.add_event_listener_with_callback(name, closure.as_ref().unchecked_ref());
    closure.forget();
}
pub fn after(milliseconds: i32, run: impl FnOnce() + 'static) {
    let callback = Closure::once_into_js(run);
    let _ = window().set_timeout_with_callback_and_timeout_and_arguments_0(callback.unchecked_ref(), milliseconds);
}

pub async fn pause(milliseconds: i32) {
    let wait = js_sys::Promise::new(&mut |done, _| {
        let _ = window().set_timeout_with_callback_and_timeout_and_arguments_0(&done, milliseconds);
    });
    let _ = wasm_bindgen_futures::JsFuture::from(wait).await;
}

pub fn attr(element: &Element, name: &str) -> String {
    element.get_attribute(name).unwrap_or_default()
}
pub fn set_attr(element: &Element, name: &str, value: &str) {
    let _ = element.set_attribute(name, value);
}
pub fn text(element: &Element) -> String {
    element.text_content().unwrap_or_default()
}
pub fn style(element: &HtmlElement, name: &str, value: &str) {
    let _ = element.style().set_property(name, value);
}

/// None when the browser blocks storage.
pub fn storage() -> Option<Storage> {
    window().local_storage().ok().flatten()
}
pub fn load(key: &str) -> Option<String> {
    storage()?.get_item(key).ok().flatten()
}
pub fn save(key: &str, value: &str) -> bool {
    storage().is_some_and(|storage| storage.set_item(key, value).is_ok())
}

/// A short message at the edge of the page.
pub fn toast(message: &str) {
    for toast in all("#toast") {
        toast.set_text_content(Some(message));
        let _ = toast.class_list().add_1("show");
        after(2200, move || drop(toast.class_list().remove_1("show")));
    }
}

pub fn date(milliseconds: f64, thai: bool) -> String {
    let options = js_sys::Object::new();
    for (key, value) in [("dateStyle", "long"), ("timeStyle", "short"), ("timeZone", "Asia/Bangkok")] {
        let _ = js_sys::Reflect::set(&options, &key.into(), &value.into());
    }
    let date = js_sys::Date::new(&milliseconds.into());
    date.to_locale_string(if thai { "th-TH" } else { "en-GB" }, &options).into()
}

/// When the website was last published, from /release-info.js.
pub fn released(thai: bool) -> Option<String> {
    let release = js_sys::Reflect::get(&window(), &"TAITHAI_RELEASE".into()).ok()?;
    let updated = js_sys::Reflect::get(&release, &"updatedAt".into()).ok()?.as_string()?;
    let time = js_sys::Date::parse(&updated);
    (!time.is_nan()).then(|| date(time, thai))
}

pub fn download(name: &str, url: &str) {
    let link: web_sys::HtmlAnchorElement = make("a", "");
    link.set_href(url);
    link.set_download(name);
    link.click();
}
