//! Temporary chat. The host's browser is the room: guests connect to it and it passes their messages on.
use crate::{
    account,
    dom::*,
    peer::{Event, Link, Peer},
    preferences::{self, say, thai},
};
use std::{cell::RefCell, rc::Rc};
use taithai_core::chat::*;
use wasm_bindgen::JsCast;
use wasm_bindgen_futures::{JsFuture, spawn_local};
use web_sys::{
    File, FileReader, HtmlAnchorElement, HtmlElement, HtmlImageElement, HtmlInputElement, HtmlTextAreaElement, KeyboardEvent,
};

const JOIN_TIMEOUT: i32 = 12_000;
/// Lets the goodbye reach the others before the connection closes.
const GOODBYE: i32 = 300;

struct Room {
    code: String,
    name: String,
    role: Role,
    peer: Rc<Peer>,
}
enum Role {
    Host { guests: Vec<Guest>, was_ready: bool },
    Guest { host: Option<Rc<Link>>, was_connected: bool },
}
struct Guest {
    link: Rc<Link>,
    /// None until they introduce themselves.
    name: Option<String>,
}

thread_local! {
    static ROOM: RefCell<Option<Room>> = const { RefCell::new(None) };
}

fn element(id: &str) -> HtmlElement {
    by_id(id)
}
fn input(id: &str) -> HtmlInputElement {
    by_id(id)
}
fn write(id: &str, text: &str) {
    element(id).set_text_content(Some(text));
}
fn toggle(element: &HtmlElement, class: &str, on: bool) {
    let _ = element.class_list().toggle_with_force(class, on);
}
fn screen(id: &str) {
    for screen in all(".screen") {
        toggle(&screen, "active", screen.id() == id);
    }
    style(&element("lang-toggle"), "display", if id == "chat" { "none" } else { "inline-flex" });
    // The account controls float over the page and would cover the room's name and buttons.
    for account in all(".google-login-chat") {
        style(&account, "display", if id == "chat" { "none" } else { "" });
    }
}
fn sheet(id: &str, open: bool) {
    toggle(&element(id), "active", open);
    if open {
        let first = within(&element(id), "input").into_iter().next();
        after(300, move || drop(first.map(|input| input.focus())));
    }
}
fn now() -> String {
    let options = js_sys::Object::new();
    for key in ["hour", "minute"] {
        let _ = js_sys::Reflect::set(&options, &key.into(), &"2-digit".into());
    }
    js_sys::Date::new_0().to_locale_time_string_with_options(if thai() { "th-TH" } else { "en-US" }, &options).into()
}
fn lost() -> &'static str {
    say("การเชื่อมต่อถูกตัด", "Connection lost")
}

pub fn start() {
    let click = |id: &str, run: fn()| on(&element(id), "click", move |_| run());
    let enter = |id: &str, run: fn()| {
        on(&element(id), "keydown", move |event| {
            if event.unchecked_ref::<KeyboardEvent>().key() == "Enter" {
                run();
            }
        });
    };
    for id in ["lang-toggle", "chat-lang-btn"] {
        click(id, || preferences::set("language", if thai() { "en" } else { "th" }));
    }
    click("btn-create", || sheet("sheet-create", true));
    click("btn-join", || sheet("sheet-join", true));
    for id in ["sheet-create", "sheet-join"] {
        on(&element(id), "click", move |event| {
            if event.target() == event.current_target() {
                sheet(id, false);
            }
        });
    }
    on(&document(), "keydown", |event| {
        if event.unchecked_ref::<KeyboardEvent>().key() == "Escape" {
            sheet("sheet-create", false);
            sheet("sheet-join", false);
            toggle(&element("lightbox"), "active", false);
            attach_menu(false);
        }
    });
    click("create-room-btn", create);
    enter("create-name", create);
    click("join-room-btn", join);
    enter("join-code", || drop(input("join-name").focus()));
    enter("join-name", join);
    on(&input("join-code"), "input", |_| {
        let (field, value) = (input("join-code"), input("join-code").value());
        if value != value.to_uppercase() {
            field.set_value(&value.to_uppercase());
        }
    });

    click("room-code-display", copy_code);
    on(&element("room-code-display"), "keydown", |event| {
        if ["Enter", " "].contains(&event.unchecked_ref::<KeyboardEvent>().key().as_str()) {
            event.prevent_default();
            copy_code();
        }
    });
    click("back-btn", leave);
    click("start-chat-btn", || {
        screen("chat");
        focus_message();
    });
    click("leave-btn", leave);

    click("send-btn", send_text);
    on(&element("chat-input"), "keydown", |event| {
        let key: &KeyboardEvent = event.unchecked_ref();
        // While a word is being composed, Enter belongs to the keyboard.
        if key.key() == "Enter" && !key.shift_key() && !key.is_composing() {
            event.prevent_default();
            send_text();
        }
    });
    on(&element("chat-input"), "input", |_| fit_message());
    on(&element("attach-btn"), "click", |event| {
        event.stop_propagation();
        attach_menu(!element("attach-menu").class_list().contains("open"));
    });
    on(&document(), "click", |_| attach_menu(false));
    for (button, field, image) in [("attach-image-label", "img-input", true), ("attach-file-label", "file-input", false)] {
        if let Some(button) = element(button).parent_element() {
            on(&button, "click", move |_| input(field).click());
        }
        on(&input(field), "change", move |_| {
            let field = input(field);
            if let Some(file) = field.files().and_then(|files| files.get(0)) {
                field.set_value("");
                send_file(file, image);
            }
        });
    }
    click("lightbox", || toggle(&element("lightbox"), "active", false));

    preferences::watch(describe);
    account::start_bar(|user| {
        let Some(user) = user else { return };
        for id in ["create-name", "join-name"] {
            if input(id).value().is_empty() {
                input(id).set_value(&user.label().chars().take(20).collect::<String>());
            }
        }
    });
}

/// Everything on the page that depends on both the language and the room.
fn describe() {
    input("create-name").set_placeholder(say("เช่น มินตรา", "e.g. Mint"));
    input("join-name").set_placeholder(say("เช่น พีท", "e.g. Pete"));
    by_id::<HtmlTextAreaElement>("chat-input").set_placeholder(say("พิมพ์ข้อความ...", "Type a message..."));
    ROOM.with_borrow(|room| {
        let Some(room) = room else { return };
        write("room-code-display", &room.code);
        write("chat-room-name", &format!("{}{}", say("ห้อง ", "Room "), room.code));
        let code = format!("{}{}", say("รหัส ", "Code "), room.code);
        match &room.role {
            Role::Host { guests, .. } => {
                let people = 1 + guests.iter().filter(|guest| guest.name.is_some()).count();
                write("chat-meta", &if thai() { format!("{code} · {people} คน") } else { format!("{code} · {people} people") });
                write("wait-status", &match (people, thai()) {
                    (1, true) => "รอเพื่อนเข้าร่วม...".into(),
                    (1, false) => "Waiting for someone to join...".into(),
                    (_, true) => format!("มี {people} คนอยู่ในห้องแล้ว"),
                    (_, false) => format!("{people} people are in the room"),
                });
            }
            Role::Guest { host: Some(_), .. } => write("chat-meta", &code),
            Role::Guest { was_connected: true, .. } => write("chat-meta", lost()),
            Role::Guest { .. } => write("chat-meta", say("กำลังเชื่อมต่อ...", "Connecting...")),
        }
    });
}

fn enter_room(code: String, name: String, role: Role, peer: Rc<Peer>) {
    let old = ROOM.replace(Some(Room { code, name, role, peer }));
    if let Some(old) = old {
        old.peer.close();
    }
    describe();
}

fn create() {
    let name = input("create-name").value().trim().to_owned();
    if name.is_empty() {
        let _ = input("create-name").focus();
        return;
    }
    let mut random = [0; CODE_LENGTH];
    if !window().crypto().is_ok_and(|crypto| crypto.get_random_values_with_u8_array(&mut random).is_ok()) {
        toast(say("เกิดข้อผิดพลาด ลองใหม่อีกครั้ง", "Something went wrong. Please try again."));
        return;
    }
    let code = room_code(random);
    let peer = Peer::open(Some(room_address(&code)), host_event);
    element("messages").set_text_content(None);
    enter_room(code, name, Role::Host { guests: Vec::new(), was_ready: false }, peer);
    sheet("sheet-create", false);
    screen("waiting");
}

fn host_event(event: Event) {
    /// Changes the guest list and returns the announcement for everyone else.
    fn guests<T>(change: impl FnOnce(&mut Vec<Guest>, &mut bool) -> T) -> Option<T> {
        ROOM.with_borrow_mut(|room| match room {
            Some(Room { role: Role::Host { guests, was_ready }, .. }) => Some(change(guests, was_ready)),
            _ => None,
        })
    }
    fn gone(link: &Rc<Link>) {
        let name = guests(|guests, _| {
            let at = guests.iter().position(|guest| guest.link.same(link))?;
            guests.remove(at).name
        });
        if let Some(name) = name.flatten() {
            announce(&if thai() { format!("{name} ออกจากห้อง") } else { format!("{name} left the room") }, link);
        }
    }
    match event {
        Event::Ready => drop(guests(|_, was_ready| *was_ready = true)),
        // An unused room can simply take another code. A reconnecting one waits for the server to forget the old line.
        Event::Taken if guests(|_, was_ready| *was_ready) == Some(false) => create(),
        Event::Offline if guests(|_, was_ready| *was_ready) == Some(false) => {
            toast(say("เกิดข้อผิดพลาด ลองใหม่อีกครั้ง", "Something went wrong. Please try again."));
        }
        Event::Taken | Event::Offline | Event::NotFound => {}
        Event::Opened(link) => drop(guests(|guests, _| guests.push(Guest { link, name: None }))),
        Event::Closed(link) => gone(&link),
        Event::Received(link, value) => match Message::read(&value) {
            Some(Message::Join { name }) => {
                let joined = guests(|guests, _| {
                    let guest = guests.iter_mut().find(|guest| guest.link.same(&link) && guest.name.is_none())?;
                    guest.name = Some(name.clone());
                    Some(())
                });
                if joined.flatten().is_some() {
                    announce(&if thai() { format!("{name} เข้าร่วมห้อง") } else { format!("{name} joined the room") }, &link);
                }
            }
            Some(Message::Leave { .. }) => gone(&link),
            Some(Message::Post(post)) => {
                show_post(&post, false);
                broadcast(&Message::Post(post), Some(&link));
            }
            Some(Message::Notice { .. }) | None => {}
        },
    }
}

fn announce(text: &str, about: &Rc<Link>) {
    describe();
    show_notice(text);
    broadcast(&Message::Notice { text: text.to_owned(), time: now() }, Some(about));
}

/// Sends to everyone this browser is connected to: the host to its guests, a guest to the host.
fn broadcast(message: &Message, except: Option<&Rc<Link>>) {
    ROOM.with_borrow(|room| {
        let Some(room) = room else { return };
        let links: Vec<Rc<Link>> = match &room.role {
            Role::Host { guests, .. } => guests.iter().map(|guest| guest.link.clone()).collect(),
            Role::Guest { host, .. } => host.iter().cloned().collect(),
        };
        let links: Vec<_> = links.into_iter().filter(|link| except.is_none_or(|except| !link.same(except))).collect();
        room.peer.send(&links, &message.write());
    });
}

fn join() {
    let name = input("join-name").value().trim().to_owned();
    let code = match parse_code(&input("join-code").value()) {
        None => return join_error(say("กรุณากรอกรหัส 6 หลักให้ครบ", "Please enter all 6 characters of the room code.")),
        Some(_) if name.is_empty() => return join_error(say("กรุณากรอกชื่อของคุณ", "Please enter your name.")),
        Some(code) => code,
    };
    join_error("");
    let peer = Peer::open(None, guest_event);
    let connecting: HtmlElement = make("div", "");
    connecting.set_class_name("connecting");
    let spinner: HtmlElement = make("div", "");
    spinner.set_class_name("spinner");
    let label: HtmlElement = make("div", say("กำลังเชื่อมต่อ...", "Connecting..."));
    set_attr(&label, "style", "font-size:14px;color:var(--gray)");
    let _ = connecting.append_with_node_2(&spinner, &label);
    element("messages").replace_children_with_node_1(&connecting);
    enter_room(code, name, Role::Guest { host: None, was_connected: false }, peer.clone());
    sheet("sheet-join", false);
    screen("chat");
    let peer = Rc::downgrade(&peer);
    after(JOIN_TIMEOUT, move || {
        let waiting = ROOM.with_borrow(|room| {
            room.as_ref().is_some_and(|room| {
                matches!(room.role, Role::Guest { was_connected: false, .. }) && peer.upgrade().is_some_and(|peer| Rc::ptr_eq(&peer, &room.peer))
            })
        });
        if waiting {
            not_found();
        }
    });
}
fn join_error(message: &str) {
    write("join-err", message);
    style(&element("join-err"), "display", if message.is_empty() { "none" } else { "block" });
}
fn not_found() {
    if let Some(room) = ROOM.take() {
        room.peer.close();
    }
    element("messages").set_text_content(None);
    screen("home");
    sheet("sheet-join", true);
    join_error(say("ไม่พบห้องนี้ ตรวจสอบรหัสแล้วลองใหม่", "Room not found. Please check the code and try again."));
}

fn guest_event(event: Event) {
    let connected = ROOM.with_borrow(|room| matches!(room, Some(Room { role: Role::Guest { was_connected: true, .. }, .. })));
    match event {
        Event::Ready => {
            let call = ROOM.with_borrow(|room| room.as_ref().map(|room| (room.peer.clone(), room_address(&room.code))));
            if let Some((peer, address)) = call {
                peer.call(&address);
            }
        }
        Event::Opened(link) => {
            let name = ROOM.with_borrow_mut(|room| {
                let room = room.as_mut()?;
                room.role = Role::Guest { host: Some(link), was_connected: true };
                Some(room.name.clone())
            });
            let Some(name) = name else { return };
            element("messages").set_text_content(None);
            show_notice(say("เชื่อมต่อสำเร็จ 🎉", "Connected 🎉"));
            describe();
            broadcast(&Message::Join { name }, None);
            focus_message();
        }
        Event::Received(_, value) => match Message::read(&value) {
            Some(Message::Notice { text, .. }) => show_notice(&text),
            Some(Message::Post(post)) => show_post(&post, false),
            _ => {}
        },
        Event::Closed(_) if connected => {
            ROOM.with_borrow_mut(|room| {
                if let Some(room) = room {
                    room.role = Role::Guest { host: None, was_connected: true };
                }
            });
            show_notice(lost());
            describe();
        }
        // The introduction server is no longer needed once connected.
        Event::Offline | Event::NotFound | Event::Taken if connected => {}
        Event::Offline | Event::NotFound | Event::Taken | Event::Closed(_) => not_found(),
    }
}

fn leave() {
    let guest = ROOM.with_borrow(|room| match room {
        Some(Room { role: Role::Guest { .. }, name, .. }) => Some(name.clone()),
        _ => None,
    });
    if let Some(name) = guest {
        broadcast(&Message::Leave { name }, None);
    }
    if let Some(room) = ROOM.take() {
        after(GOODBYE, move || room.peer.close());
    }
    element("messages").set_text_content(None);
    for id in ["join-code", "join-name", "create-name"] {
        input(id).set_value("");
    }
    join_error("");
    screen("home");
}

fn copy_code() {
    let Some(code) = ROOM.with_borrow(|room| room.as_ref().map(|room| room.code.clone())) else { return };
    let copied = window().navigator().clipboard().write_text(&code);
    spawn_local(async move {
        if JsFuture::from(copied).await.is_ok() {
            toast(say("คัดลอกรหัสแล้ว ✓", "Room code copied ✓"));
        }
    });
}

fn focus_message() {
    after(100, || drop(element("chat-input").focus()));
}
fn fit_message() {
    let field = element("chat-input");
    style(&field, "height", "auto");
    style(&field, "height", &format!("{}px", field.scroll_height().min(120)));
}
fn attach_menu(open: bool) {
    toggle(&element("attach-menu"), "open", open);
    set_attr(&element("attach-btn"), "aria-expanded", &open.to_string());
}

/// Shows and sends something from this person. False when nobody could receive it.
fn post(body: Body) -> bool {
    let name = ROOM.with_borrow(|room| match room {
        Some(Room { role: Role::Guest { host, .. }, name, .. }) if host.as_ref().is_some_and(|host| host.is_open()) => Some(name.clone()),
        Some(Room { role: Role::Host { .. }, name, .. }) => Some(name.clone()),
        _ => None,
    });
    let Some(name) = name else {
        toast(lost());
        return false;
    };
    let post = Post { name, time: now(), body };
    show_post(&post, true);
    broadcast(&Message::Post(post), None);
    true
}
fn send_text() {
    let field: HtmlTextAreaElement = by_id("chat-input");
    let text = field.value().trim().to_owned();
    if !text.is_empty() && post(Body::Text(text)) {
        field.set_value("");
        style(&field, "height", "auto");
    }
}
fn send_file(file: File, image: bool) {
    if file.size() > if image { MAX_IMAGE } else { MAX_FILE } {
        toast(if image {
            say("รูปใหญ่เกินไป (สูงสุด 5 MB)", "Image is too large (max 5 MB)")
        } else {
            say("ไฟล์ใหญ่เกินไป (สูงสุด 10 MB)", "File is too large (max 10 MB)")
        });
        return;
    }
    let failed = || toast(say("เกิดข้อผิดพลาด ลองใหม่อีกครั้ง", "Something went wrong. Please try again."));
    if image && !file.type_().starts_with("image/") {
        return failed();
    }
    let Ok(reader) = FileReader::new() else { return failed() };
    on(&reader, "error", move |_| failed());
    let (name, size) = (file.name(), file_size(file.size()));
    on(&reader.clone(), "load", {
        let reader = reader.clone();
        move |_| {
            let Some(url) = reader.result().ok().and_then(|url| url.as_string()) else { return };
            post(if image { Body::Image { url } } else { Body::File { url, name: name.clone(), size: size.clone() } });
        }
    });
    let _ = reader.read_as_data_url(&file);
}

fn block(class: &str, text: &str) -> HtmlElement {
    let block: HtmlElement = make("div", text);
    block.set_class_name(class);
    block
}
fn show(item: &HtmlElement) {
    let list = element("messages");
    let at_bottom = list.scroll_height() - list.scroll_top() - list.client_height() < 100;
    let _ = list.append_child(item);
    if at_bottom {
        list.set_scroll_top(list.scroll_height());
    }
}
fn show_notice(text: &str) {
    show(&block("sys-msg", text));
}

/// Text from other people is only ever added as text, never as markup.
fn show_post(post: &Post, mine: bool) {
    let group = block(if mine { "msg-group me" } else { "msg-group other" }, "");
    let row = block("msg-row", "");
    if !mine {
        let _ = group.append_child(&block("msg-sender", &post.name));
        let _ = row.append_child(&block("msg-av", avatar(&post.name)));
    }
    let bubble: HtmlElement = match &post.body {
        Body::Text(text) => {
            let bubble = block("bubble", "");
            for part in parts(text) {
                let _ = match part {
                    Part::Text(text) => bubble.append_with_str_1(text),
                    Part::Link(address) => {
                        let link: HtmlAnchorElement = make("a", address);
                        link.set_href(address);
                        link.set_target("_blank");
                        link.set_rel("noopener noreferrer");
                        bubble.append_with_node_1(&link)
                    }
                };
            }
            bubble
        }
        Body::Image { url } => {
            let bubble = block("img-bubble", "");
            let image: HtmlImageElement = make("img", "");
            image.set_alt(say("รูปภาพ", "Image"));
            image.set_src(url);
            on(&image, "click", |event| {
                if let Some(image) = event.current_target() {
                    by_id::<HtmlImageElement>("lightbox-img").set_src(&image.unchecked_into::<HtmlImageElement>().src());
                    toggle(&element("lightbox"), "active", true);
                }
            });
            // The height is known only now, so the list follows it.
            on(&image, "load", |_| {
                let list = element("messages");
                if list.scroll_height() - list.scroll_top() - list.client_height() < 400 {
                    list.set_scroll_top(list.scroll_height());
                }
            });
            let _ = bubble.append_child(&image);
            bubble
        }
        Body::File { url, name, size } => {
            let link: HtmlAnchorElement = make("a", "");
            link.set_class_name("file-bubble");
            link.set_href(url);
            link.set_download(name);
            let span = |class: &str, text: &str| {
                let span: HtmlElement = make("span", text);
                span.set_class_name(class);
                span
            };
            let details = block("", "");
            let _ = details.append_with_node_2(&span("file-name", name), &span("file-size", size));
            let _ = link.append_with_node_2(&span("file-icon", "📄"), &details);
            link.unchecked_into()
        }
    };
    let _ = row.append_child(&bubble);
    let _ = group.append_with_node_2(&row, &block("msg-time", &post.time));
    show(&group);
}
