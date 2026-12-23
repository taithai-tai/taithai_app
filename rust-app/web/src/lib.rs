//! Browser code for the Rust edition of taithai.app.
mod account;
mod chat;
mod discovery;
mod dom;
mod help;
mod home;
mod movies;
mod navigation;
mod peer;
mod preferences;
mod qr;
mod reader;
mod search;
mod settings;
mod shell;
mod shortlinks;

use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
pub fn start() {
    std::panic::set_hook(Box::new(|info| web_sys::console::error_1(&info.to_string().into())));
    preferences::start();
    shell::start();
    navigation::start();
    search::start();
    match dom::body().get_attribute("data-rust-page").as_deref() {
        Some("home") => home::start(),
        Some("settings") => settings::start(),
        Some("help") => help::start(),
        Some("chat") => chat::start(),
        Some(page) if page.starts_with("movie") => movies::start(page),
        Some("qr-generator") => qr::start(),
        Some("qr-reader") => reader::start(),
        Some("shortlinks") => shortlinks::start(),
        _ => {}
    }
}
