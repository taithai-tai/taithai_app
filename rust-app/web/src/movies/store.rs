//! The collection in this browser, kept in step with the account.
//!
//! The original site's module reads and saves the account, so uploads of ticket pictures work the same in both editions.
use super::prefs;
use crate::{account::{self, User}, dom::*};
use serde_json::Value;
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
};
use taithai_core::movies::*;
use wasm_bindgen::prelude::*;
use wasm_bindgen_futures::spawn_local;
use web_sys::StorageEvent;

#[wasm_bindgen(inline_js = r#"
const load = () => import('/firebase-auth.js?v=20260731-1');
async function me(uid) {
  const api = await load(), user = api.auth.currentUser;
  if (!user || user.uid !== uid) throw Error('ACCOUNT_CHANGED');
  return [api, user];
}
export async function mine(uid) {
  const [api, user] = await me(uid), found = await api.getMyMovieCollection(user);
  return found.exists ? JSON.stringify(found.movies) : null;
}
export async function store(uid, movies) {
  const [api, user] = await me(uid);
  return JSON.stringify((await api.saveMyMovieCollection(user, JSON.parse(movies))).movies);
}
export async function follow(uid, changed) {
  const [api, user] = await me(uid);
  return api.subscribeMyMovieCollection(user, movies => changed(JSON.stringify(movies)));
}
export async function my_profile(uid) { const [api, user] = await me(uid); return JSON.stringify(await api.getMyPublicProfile(user)); }
export async function open_profile(uid) { const [api, user] = await me(uid); return String(await api.enableMyMovieProfile(user) || ''); }
export async function search_people(text) { return JSON.stringify(await (await load()).searchPublicProfiles(text)); }
export async function public_profile(uid, name) {
  const api = await load();
  return JSON.stringify(await (uid ? api.getPublicProfile(uid) : api.getPublicProfileByUsername(name)));
}
"#)]
extern "C" {
    #[wasm_bindgen(catch)]
    async fn mine(uid: &str) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(catch)]
    async fn store(uid: &str, movies: &str) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(catch)]
    async fn follow(uid: &str, changed: &JsValue) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(catch)]
    pub async fn my_profile(uid: &str) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(catch)]
    pub async fn open_profile(uid: &str) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(catch)]
    pub async fn search_people(text: &str) -> Result<JsValue, JsValue>;
    #[wasm_bindgen(catch)]
    pub async fn public_profile(uid: &str, name: &str) -> Result<JsValue, JsValue>;
}

// Names shared with the original site.
const KEY: &str = "taithai_movie_memory_v2";
const OLD_KEY: &str = "taithai_movie_memory_v1";
const CHANGED: &str = "movie_memory_local_dirty";
const OWNER: &str = "movie_memory_legacy_owner_uid";
/// Only this edition writes it: movies deleted before the account heard about it.
const DELETED: &str = "movie_memory_deleted";
const RETRY: i32 = 15_000;
const NOT_SENT: &str = "บันทึกในเครื่องแล้ว แต่ซิงก์กับบัญชีไม่สำเร็จ จะลองใหม่ให้อัตโนมัติ";

fn copy_key(uid: &str) -> String {
    format!("movie_memory_collection_{uid}")
}
fn pending_key(uid: &str) -> String {
    format!("movie_memory_pending_sync_{uid}")
}
fn sent_key(uid: &str) -> String {
    format!("movie_memory_public_sync_v3_{uid}")
}
fn forget(key: &str) {
    if let Some(storage) = storage() {
        let _ = storage.remove_item(key);
    }
}

type Listener = Rc<dyn Fn()>;
thread_local! {
    static MOVIES: RefCell<Vec<Movie>> = const { RefCell::new(Vec::new()) };
    static LISTENERS: RefCell<Vec<Listener>> = const { RefCell::new(Vec::new()) };
    /// Whose movies have been read from the account since this page opened.
    static LOADED: RefCell<Option<String>> = const { RefCell::new(None) };
    /// The account this page last heard about.
    static LAST: RefCell<Option<String>> = const { RefCell::new(None) };
    static SENDING: Cell<bool> = const { Cell::new(false) };
    /// Goes up with every change made here.
    static VERSION: Cell<u32> = const { Cell::new(0) };
    static STOP: RefCell<Option<js_sys::Function>> = const { RefCell::new(None) };
}

pub fn now() -> Now {
    let date = js_sys::Date::new_0();
    let today = format!("{:04}-{:02}-{:02}", date.get_full_year(), date.get_month() + 1, date.get_date());
    Now { today, stamp: js_sys::Date::now() as u64 }
}
pub fn timestamp() -> String {
    js_sys::Date::new_0().to_iso_string().into()
}
fn parse(json: &str) -> Vec<Movie> {
    parse_collection(json, &now()).unwrap_or_default()
}
fn to_json(movies: &[Movie]) -> String {
    serde_json::to_string(movies).unwrap_or_else(|_| "[]".into())
}

pub fn with<T>(run: impl FnOnce(&[Movie]) -> T) -> T {
    MOVIES.with_borrow(|movies| run(movies))
}
pub fn movie(id: &str) -> Option<Movie> {
    with(|movies| movies.iter().find(|movie| movie.id == id).cloned())
}
/// The account's movies are shown, not only this browser's.
pub fn is_loaded() -> bool {
    LOADED.with_borrow(Option::is_some)
}
/// Runs now and whenever the collection changes.
pub fn watch(run: impl Fn() + 'static) {
    run();
    LISTENERS.with_borrow_mut(|list| list.push(Rc::new(run)));
}
fn show(movies: Vec<Movie>) {
    MOVIES.set(movies);
    for run in LISTENERS.with_borrow(Clone::clone) {
        run();
    }
}
pub fn read_browser() {
    show(load(KEY).or_else(|| load(OLD_KEY)).map(|json| parse(&json)).unwrap_or_default());
}

/// Applies and saves a change. When the browser has no room for it, nothing changes and the result is false.
#[must_use]
pub fn change(edit: impl FnOnce(&mut Vec<Movie>)) -> bool {
    let mut next = with(<[Movie]>::to_vec);
    edit(&mut next);
    if !save(KEY, &to_json(&next)) {
        toast("⚠️ พื้นที่จัดเก็บเต็ม ยังไม่ได้บันทึก ลองลดขนาดหรือเอารูปออก");
        return false;
    }
    save(CHANGED, "1");
    VERSION.set(VERSION.get().wrapping_add(1));
    if let Some(user) = account::current() {
        save(OWNER, &user.uid);
        // Without the account's movies this may be only part of the collection, so it must not replace them.
        if LOADED.with_borrow(|loaded| loaded.as_ref() == Some(&user.uid)) {
            if keep_copy(&user.uid, &next) {
                save(&pending_key(&user.uid), &fingerprint(&next));
            }
            after(80, send);
        }
    }
    show(next);
    true
}
#[must_use]
pub fn delete(id: &str) -> bool {
    let done = change(|movies| movies.retain(|movie| movie.id != id));
    if done {
        let mut ids = deleted();
        ids.push(id.to_owned());
        save(DELETED, &serde_json::json!(ids).to_string());
    }
    done
}
fn deleted() -> Vec<String> {
    load(DELETED).and_then(|json| serde_json::from_str(&json).ok()).unwrap_or_default()
}
/// A copy that is out of date is worse than none.
fn keep_copy(uid: &str, movies: &[Movie]) -> bool {
    let saved = save(&copy_key(uid), &to_json(movies));
    if !saved {
        forget(&copy_key(uid));
        forget(&pending_key(uid));
    }
    saved
}
/// Shows what the account holds.
fn accept(uid: &str, movies: Vec<Movie>) {
    keep_copy(uid, &movies);
    save(KEY, &to_json(&movies));
    show(movies);
}
fn is_sent(uid: &str) -> bool {
    load(&pending_key(uid)).is_none() && load(CHANGED).as_deref() != Some("1")
}

/// Sends the collection to the account, again if it changes meanwhile.
fn send() {
    if SENDING.replace(true) {
        return;
    }
    spawn_local(async {
        while let Some(user) = account::current() {
            let uid = user.uid;
            if LOADED.with_borrow(|loaded| loaded.as_ref() != Some(&uid)) {
                break;
            }
            let (movies, version) = (with(<[Movie]>::to_vec), VERSION.get());
            let print = fingerprint(&movies);
            if load(&sent_key(&uid)).as_ref() != Some(&print) {
                if movies.len() > ACCOUNT_LIMIT {
                    toast(&format!("บัญชีเก็บได้ {ACCOUNT_LIMIT} เรื่อง การเปลี่ยนแปลงล่าสุดจึงอยู่เฉพาะในเครื่องนี้"));
                    break;
                }
                let saved = store(&uid, &to_json(&movies)).await;
                if !account::is_current(&uid) {
                    continue;
                }
                let Some(saved) = saved.ok().and_then(|json| json.as_string()) else {
                    toast(NOT_SENT);
                    after(RETRY, send);
                    break;
                };
                if VERSION.get() != version {
                    continue;
                }
                let movies = with_local_pictures(parse(&saved), &movies);
                save(&sent_key(&uid), &fingerprint(&movies));
                accept(&uid, movies);
            }
            for key in [&pending_key(&uid), CHANGED, DELETED] {
                forget(key);
            }
            break;
        }
        SENDING.set(false);
    });
}

async fn join(uid: String) {
    let account = loop {
        match mine(&uid).await {
            _ if !account::is_current(&uid) => return,
            Ok(json) => break json.as_string().map(|json| parse(&json)),
            // Changes stay in this browser until the account can be read.
            Err(_) => pause(RETRY).await,
        }
        if !account::is_current(&uid) {
            return;
        }
    };
    let movies = SignIn {
        account,
        copy: load(&copy_key(&uid)).map(|json| parse(&json)).unwrap_or_default(),
        shown: with(<[Movie]>::to_vec),
        unsent: load(&pending_key(&uid)).is_some(),
        changed: load(CHANGED).as_deref() == Some("1"),
        deleted: deleted(),
    }
    .collection();
    save(OWNER, &uid);
    LOADED.set(Some(uid.clone()));
    accept(&uid, movies);
    send();

    let changed = Closure::<dyn Fn(String)>::new({
        let uid = uid.clone();
        move |json: String| {
            if account::is_current(&uid) && is_sent(&uid) && !SENDING.get() {
                let movies = with(|shown| with_local_pictures(parse(&json), shown));
                save(&sent_key(&uid), &fingerprint(&movies));
                if with(|shown| shown != movies) {
                    accept(&uid, movies);
                }
            }
        }
    });
    if let Ok(stop) = follow(&uid, changed.as_ref()).await
        && let Some(old) = STOP.replace(stop.dyn_into().ok())
    {
        let _ = old.call0(&JsValue::NULL);
    }
    changed.forget();
}

/// Movies left here by another account go back to that account's copy.
fn set_aside_other_account(uid: Option<&str>) {
    let Some(owner) = load(OWNER).filter(|owner| Some(owner.as_str()) != uid) else { return };
    if load(CHANGED).as_deref() == Some("1") {
        let copy = load(&copy_key(&owner)).map(|json| parse(&json)).unwrap_or_default();
        let theirs = SignIn { copy, shown: with(<[Movie]>::to_vec), unsent: true, changed: true, deleted: deleted(), ..SignIn::default() }.collection();
        // Without room for both, the copy takes the place of what is shown.
        if !keep_copy(&owner, &theirs) {
            save(KEY, "[]");
            keep_copy(&owner, &theirs);
        }
        save(&pending_key(&owner), "1");
    }
    for key in [OWNER, CHANGED, DELETED] {
        forget(key);
    }
    save(KEY, "[]");
    show(Vec::new());
}

/// Call for every change of account.
pub fn signed(user: Option<&User>) {
    let uid = user.map(|user| user.uid.clone());
    // The same account again: it is loaded, or being loaded.
    if uid.is_some() && LAST.with_borrow(|last| *last == uid) {
        return;
    }
    if let Some(stop) = STOP.take() {
        let _ = stop.call0(&JsValue::NULL);
    }
    let had_account = LAST.replace(uid.clone()).is_some();
    LOADED.take();
    if uid.is_some() || had_account {
        set_aside_other_account(uid.as_deref());
    }
    if let Some(uid) = uid {
        spawn_local(join(uid));
    }
}

pub fn start() {
    read_browser();
    on(&window(), "storage", |event| {
        if event.unchecked_ref::<StorageEvent>().key().as_deref() == Some(KEY) {
            read_browser();
        }
    });
    // Dates and labels follow the language.
    prefs::watch(|| show(with(<[Movie]>::to_vec)));
}

pub fn json(value: Result<JsValue, JsValue>) -> Option<Value> {
    serde_json::from_str(&value.ok()?.as_string()?).ok()
}
