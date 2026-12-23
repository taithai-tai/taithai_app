//! Sign-in state. The original site's module stays in charge of the session, so both editions share one account.
use crate::{dom::{after, all, by_id, on, set_attr, style}, preferences::say};
use serde::Deserialize;
use std::{cell::RefCell, rc::Rc};
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::spawn_local;
use web_sys::{HtmlButtonElement, HtmlElement, MouseEvent};

#[wasm_bindgen(inline_js = r#"
const load = () => import('/assets/taithai-auth.js');
export async function subscribe(notify) {
  (await load()).subscribeAuth(user => notify(user ? JSON.stringify({
    uid: user.uid, email: user.email || '', verified: user.emailVerified === true,
    name: user.displayName || '', photo: user.photoURL || ''
  }) : undefined));
}
export async function session() {
  const { auth } = await load();
  await auth.authStateReady();
  const user = auth.currentUser;
  return user ? [user.uid, await user.getIdToken()] : null;
}
export async function sign_in() { return Boolean(await (await load()).openSignIn()); }
export async function sign_out() { await (await load()).logout(); }
export async function rpc(name, payload, token) {
  const { callBackend } = await import('/assets/taithai-backend.js');
  return JSON.stringify(await callBackend(name, JSON.parse(payload), token));
}
"#)]
extern "C" {
    #[wasm_bindgen(catch)]
    async fn subscribe(notify: &JsValue) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(catch)]
    async fn session() -> Result<JsValue, JsValue>;
    #[wasm_bindgen(catch)]
    async fn sign_in() -> Result<JsValue, JsValue>;
    #[wasm_bindgen(catch)]
    async fn sign_out() -> Result<JsValue, JsValue>;
    #[wasm_bindgen(catch)]
    async fn rpc(name: &str, payload: &str, token: &str) -> Result<JsValue, JsValue>;
}

#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct User {
    pub uid: String,
    pub email: String,
    pub verified: bool,
    name: String,
    photo: String,
}
impl User {
    pub fn label(&self) -> &str {
        [&self.name, &self.email].into_iter().find(|text| !text.is_empty()).map_or("User", |text| text)
    }
    pub fn picture(&self) -> String {
        if self.photo.is_empty() {
            format!("https://api.dicebear.com/7.x/bottts/svg?seed={}", self.uid)
        } else {
            self.photo.clone()
        }
    }
    pub fn owner(&self) -> bool {
        taithai_core::catalog::is_owner(&self.email, self.verified)
    }
}

thread_local! {
    static USER: RefCell<Option<User>> = const { RefCell::new(None) };
}
pub fn current() -> Option<User> {
    USER.with_borrow(Clone::clone)
}
pub fn is_current(uid: &str) -> bool {
    USER.with_borrow(|user| user.as_ref().is_some_and(|user| user.uid == uid))
}

pub fn watch(run: impl Fn(Option<User>) + 'static) {
    let run = Rc::new(run);
    let notify = Closure::<dyn Fn(Option<String>)>::new({
        let run = run.clone();
        move |json: Option<String>| {
            let user: Option<User> = json.and_then(|json| serde_json::from_str(&json).ok());
            USER.set(user.clone());
            run(user);
        }
    });
    spawn_local(async move {
        if subscribe(notify.as_ref()).await.is_err() {
            run(None);
        }
        notify.forget();
    });
}

/// The signed-in user's id and access token.
pub async fn token() -> Result<Option<(String, String)>, JsValue> {
    let value = session().await?;
    if value.is_null() {
        return Ok(None);
    }
    let pair: js_sys::Array = value.unchecked_into();
    Ok(pair.get(0).as_string().zip(pair.get(1).as_string()))
}
pub async fn call(name: &str, payload: &serde_json::Value, token: &str) -> Result<String, JsValue> {
    rpc(name, &payload.to_string(), token).await?.as_string().ok_or(JsValue::NULL)
}

/// The account controls used by the home page and the tools.
pub fn start_bar(changed: impl Fn(Option<User>) + 'static) {
    let login: HtmlElement = by_id("googleLoginBtn");
    on(&login, "click", {
        let login = login.clone();
        move |event| {
            let mouse: &MouseEvent = event.unchecked_ref();
            if mouse.button() != 0 || mouse.meta_key() || mouse.ctrl_key() || mouse.shift_key() || mouse.alt_key() {
                return;
            }
            event.prevent_default();
            let login = login.clone();
            spawn_local(async move {
                set_attr(&login, "aria-busy", "true");
                match sign_in().await {
                    Ok(done) if done.is_truthy() => toast(say("ลงชื่อเข้าใช้แล้ว", "Signed in to Taithai")),
                    Ok(_) => {}
                    // The account page has the same form when this one cannot load.
                    Err(_) => drop(crate::dom::window().location().assign("/account/")),
                }
                let _ = login.remove_attribute("aria-busy");
            });
        }
    });
    let logout: HtmlButtonElement = by_id("logoutBtn");
    on(&logout.clone(), "click", move |_| {
        let logout = logout.clone();
        spawn_local(async move {
            logout.set_disabled(true);
            toast(match sign_out().await {
                Ok(_) => say("ออกจากระบบเรียบร้อยแล้ว", "Logged out successfully."),
                Err(_) => say("ออกจากระบบไม่สำเร็จ กรุณาลองอีกครั้ง", "Could not sign out. Please try again."),
            });
            logout.set_disabled(false);
        });
    });
    watch(move |user| {
        style(&login, "display", if user.is_some() { "none" } else { "inline-flex" });
        style(&by_id("userProfileBar"), "display", if user.is_some() { "inline-flex" } else { "none" });
        if let Some(user) = &user {
            set_attr(&by_id("userAvatar"), "src", &user.picture());
            by_id::<HtmlElement>("userName").set_text_content(Some(user.label()));
            by_id::<HtmlElement>("userEmail").set_text_content(Some(&user.email));
        }
        changed(user);
    });
}

fn toast(message: &str) {
    for toast in all("#toast") {
        toast.set_text_content(Some(message));
        let _ = toast.class_list().add_1("show");
        after(2200, move || drop(toast.class_list().remove_1("show")));
    }
}
