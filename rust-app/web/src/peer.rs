//! Direct browser-to-browser connections, compatible with PeerJS 1.5 on the original site.
//!
//! The public PeerJS server only introduces two browsers to each other. Messages then travel
//! between them over an encrypted WebRTC channel.
use crate::dom::{on, pause, window};
use serde_json::{Value as Json, json};
use std::{
    cell::{Cell, RefCell},
    collections::VecDeque,
    rc::{Rc, Weak},
};
use taithai_core::wire::{Inbox, Received, Value, packets};
use wasm_bindgen::{JsCast, JsValue};
use wasm_bindgen_futures::{JsFuture, spawn_local};
use web_sys::{
    MessageEvent, RtcConfiguration, RtcDataChannel, RtcDataChannelEvent, RtcDataChannelInit, RtcDataChannelState,
    RtcDataChannelType, RtcIceCandidateInit, RtcIceConnectionState, RtcPeerConnection, RtcPeerConnectionIceEvent, RtcSdpType,
    RtcSessionDescriptionInit, WebSocket,
};

const SERVER: &str = "wss://0.peerjs.com/peerjs?key=peerjs&version=1.5.4";
/// PeerJS's public defaults, including its shared relay for networks that block direct connections.
const NETWORK: &str = r#"{"iceServers":[{"urls":"stun:stun.l.google.com:19302"},{"urls":["turn:eu-0.turn.peerjs.com:3478","turn:us-0.turn.peerjs.com:3478"],"username":"peerjs","credential":"peerjsp"}]}"#;
const HEARTBEAT: i32 = 5000;
const RETRY: i32 = 3000;
/// The rest waits in our own queue, because browsers drop the channel when their buffer overflows.
const MAX_BUFFERED: u32 = 1024 * 1024;
const MAX_EARLY: usize = 200;

pub enum Event {
    /// The server knows this browser by its address.
    Ready,
    /// Someone else uses the address.
    Taken,
    /// The server cannot be reached. Existing connections keep working.
    Offline,
    /// The address being called does not exist.
    NotFound,
    Opened(Rc<Link>),
    Received(Rc<Link>, Value),
    Closed(Rc<Link>),
}

pub struct Peer {
    address: String,
    token: String,
    /// Keeps the address registered for new people when the server connection drops.
    stay: bool,
    events: Box<dyn Fn(Event)>,
    socket: RefCell<Option<WebSocket>>,
    links: RefCell<Vec<Rc<Link>>>,
    /// Network routes can arrive before the call they belong to.
    early: RefCell<VecDeque<(String, Json)>>,
    messages: Cell<u32>,
    closed: Cell<bool>,
}

/// A connection to one other browser.
pub struct Link {
    id: String,
    remote: String,
    connection: RtcPeerConnection,
    channel: RefCell<Option<RtcDataChannel>>,
    inbox: RefCell<Inbox>,
    outbox: RefCell<VecDeque<Rc<Vec<u8>>>>,
    closed: Cell<bool>,
}

fn random_id() -> String {
    window().crypto().map(|crypto| crypto.random_uuid()).unwrap_or_default()
}

impl Peer {
    /// `address` is what others call. None picks a private one, for calling only.
    pub fn open(address: Option<String>, events: impl Fn(Event) + 'static) -> Rc<Self> {
        let peer = Rc::new(Self {
            stay: address.is_some(),
            address: address.unwrap_or_else(random_id),
            token: random_id(),
            events: Box::new(events),
            socket: RefCell::default(),
            links: RefCell::default(),
            early: RefCell::default(),
            messages: Cell::new(1),
            closed: Cell::new(false),
        });
        // Events must not arrive before the caller has the peer.
        let weak = Rc::downgrade(&peer);
        spawn_local(async move {
            pause(0).await;
            if let Some(peer) = weak.upgrade() {
                peer.register();
            }
        });
        peer
    }

    fn emit(&self, event: Event) {
        if !self.closed.get() {
            (self.events)(event);
        }
    }

    fn register(self: &Rc<Self>) {
        if self.closed.get() {
            return;
        }
        let Ok(socket) = WebSocket::new(&format!("{SERVER}&id={}&token={}", self.address, self.token)) else {
            self.emit(Event::Offline);
            return;
        };
        let weak = Rc::downgrade(self);
        on(&socket, "message", {
            let weak = weak.clone();
            move |event| {
                let data = event.unchecked_ref::<MessageEvent>().data().as_string();
                if let (Some(peer), Some(message)) = (weak.upgrade(), data.and_then(|data| serde_json::from_str(&data).ok())) {
                    peer.server_says(message);
                }
            }
        });
        on(&socket, "close", {
            let weak = weak.clone();
            move |_| {
                let Some(peer) = weak.upgrade() else { return };
                peer.socket.replace(None);
                peer.emit(Event::Offline);
                if peer.stay && !peer.closed.get() {
                    spawn_local(async move {
                        pause(RETRY).await;
                        peer.register();
                    });
                }
            }
        });
        self.socket.replace(Some(socket.clone()));
        spawn_local(async move {
            loop {
                pause(HEARTBEAT).await;
                let current = weak.upgrade().is_some_and(|peer| peer.socket.borrow().as_ref() == Some(&socket));
                if !current {
                    return;
                }
                if socket.ready_state() == WebSocket::OPEN {
                    let _ = socket.send_with_str(r#"{"type":"HEARTBEAT"}"#);
                }
            }
        });
    }

    fn tell(&self, kind: &str, link: &Link, mut payload: Json) {
        payload["type"] = "data".into();
        payload["connectionId"] = link.id.as_str().into();
        let message = json!({ "type": kind, "dst": link.remote, "payload": payload }).to_string();
        if let Some(socket) = self.socket.borrow().as_ref().filter(|socket| socket.ready_state() == WebSocket::OPEN) {
            let _ = socket.send_with_str(&message);
        }
    }

    fn find(&self, id: &str, remote: &str) -> Option<Rc<Link>> {
        self.links.borrow().iter().find(|link| link.id == id && link.remote == remote).cloned()
    }

    fn server_says(self: &Rc<Self>, message: Json) {
        let from = message["src"].as_str().unwrap_or_default();
        let payload = &message["payload"];
        let id = payload["connectionId"].as_str().unwrap_or_default();
        match message["type"].as_str().unwrap_or_default() {
            "OPEN" => self.emit(Event::Ready),
            "ID-TAKEN" => {
                self.emit(Event::Taken);
            }
            "EXPIRE" => self.emit(Event::NotFound),
            "OFFER" => {
                if payload["type"] != "data" || payload["serialization"] != "binary" || self.find(id, from).is_some() {
                    return;
                }
                let Some(link) = self.link(id.to_owned(), from.to_owned()) else { return };
                let weak = Rc::downgrade(self);
                on(&link.connection, "datachannel", {
                    let link = Rc::downgrade(&link);
                    move |event| {
                        if let (Some(peer), Some(link)) = (weak.upgrade(), link.upgrade()) {
                            peer.use_channel(&link, event.unchecked_ref::<RtcDataChannelEvent>().channel());
                        }
                    }
                });
                self.answer(link, payload["sdp"]["sdp"].as_str().unwrap_or_default().to_owned());
            }
            "ANSWER" => {
                if let (Some(link), Some(sdp)) = (self.find(id, from), payload["sdp"]["sdp"].as_str()) {
                    let answer = description(RtcSdpType::Answer, sdp);
                    let (peer, done) = (Rc::downgrade(self), link.connection.set_remote_description(&answer));
                    spawn_local(async move {
                        if JsFuture::from(done).await.is_err() {
                            drop_link(&peer, &link);
                        }
                    });
                }
            }
            "CANDIDATE" => match self.find(id, from) {
                Some(link) => link.add_route(&payload["candidate"]),
                None => {
                    let mut early = self.early.borrow_mut();
                    if early.len() == MAX_EARLY {
                        early.pop_front();
                    }
                    early.push_back((id.to_owned(), payload["candidate"].clone()));
                }
            },
            _ => {}
        }
    }

    fn link(self: &Rc<Self>, id: String, remote: String) -> Option<Rc<Link>> {
        let network: RtcConfiguration = js_sys::JSON::parse(NETWORK).ok()?.unchecked_into();
        let link = Rc::new(Link {
            id,
            remote,
            connection: RtcPeerConnection::new_with_configuration(&network).ok()?,
            channel: RefCell::default(),
            inbox: RefCell::default(),
            outbox: RefCell::default(),
            closed: Cell::new(false),
        });
        on(&link.connection, "icecandidate", {
            let (peer, link) = (Rc::downgrade(self), Rc::downgrade(&link));
            move |event| {
                let Some(route) = event.unchecked_ref::<RtcPeerConnectionIceEvent>().candidate() else { return };
                let route = js_sys::JSON::stringify(&route).ok().and_then(|json| json.as_string());
                let route: Option<Json> = route.and_then(|json| serde_json::from_str(&json).ok());
                if let (Some(peer), Some(link), Some(route)) = (peer.upgrade(), link.upgrade(), route)
                    && route["candidate"].as_str().is_some_and(|text| !text.is_empty())
                {
                    peer.tell("CANDIDATE", &link, json!({ "candidate": route }));
                }
            }
        });
        on(&link.connection, "iceconnectionstatechange", {
            let (peer, link) = (Rc::downgrade(self), Rc::downgrade(&link));
            move |_| {
                if let Some(link) = link.upgrade()
                    && link.connection.ice_connection_state() == RtcIceConnectionState::Failed
                {
                    drop_link(&peer, &link);
                }
            }
        });
        self.links.borrow_mut().push(link.clone());
        Some(link)
    }

    /// Calls another browser. The result arrives as an event.
    pub fn call(self: &Rc<Self>, address: &str) {
        let Some(link) = self.link(format!("dc_{}", random_id()), address.to_owned()) else {
            self.emit(Event::NotFound);
            return;
        };
        let options = RtcDataChannelInit::new();
        options.set_ordered(true);
        self.use_channel(&link, link.connection.create_data_channel_with_data_channel_dict(&link.id, &options));
        let peer = Rc::downgrade(self);
        spawn_local(async move {
            let made = JsFuture::from(link.connection.create_offer()).await;
            match link.keep_description(made).await {
                Ok(sdp) => {
                    if let Some(peer) = peer.upgrade() {
                        let offer = json!({
                            "sdp": { "type": "offer", "sdp": sdp }, "label": link.id, "reliable": true, "serialization": "binary",
                        });
                        peer.tell("OFFER", &link, offer);
                    }
                }
                Err(_) => drop_link(&peer, &link),
            }
        });
    }

    fn answer(self: &Rc<Self>, link: Rc<Link>, sdp: String) {
        let peer = Rc::downgrade(self);
        let accepted = link.connection.set_remote_description(&description(RtcSdpType::Offer, &sdp));
        // Browsers apply routes after the description that was set just before them.
        self.early.borrow_mut().retain(|(id, route)| {
            let ours = *id == link.id;
            if ours {
                link.add_route(route);
            }
            !ours
        });
        spawn_local(async move {
            let answered = async {
                JsFuture::from(accepted).await?;
                let made = JsFuture::from(link.connection.create_answer()).await;
                link.keep_description(made).await
            }
            .await;
            match answered {
                Ok(sdp) => {
                    if let Some(peer) = peer.upgrade() {
                        peer.tell("ANSWER", &link, json!({ "sdp": { "type": "answer", "sdp": sdp } }));
                    }
                }
                Err(_) => drop_link(&peer, &link),
            }
        });
    }

    fn use_channel(self: &Rc<Self>, link: &Rc<Link>, channel: RtcDataChannel) {
        channel.set_binary_type(RtcDataChannelType::Arraybuffer);
        channel.set_buffered_amount_low_threshold(MAX_BUFFERED / 4);
        let bind = |name: &str, run: fn(&Rc<Peer>, &Rc<Link>, &web_sys::Event)| {
            let (peer, link) = (Rc::downgrade(self), Rc::downgrade(link));
            on(&channel, name, move |event| {
                if let (Some(peer), Some(link)) = (peer.upgrade(), link.upgrade()) {
                    run(&peer, &link, &event);
                }
            });
        };
        bind("open", |peer, link, _| peer.emit(Event::Opened(link.clone())));
        bind("bufferedamountlow", |_, link, _| link.flush());
        bind("close", |peer, link, _| drop_link(&Rc::downgrade(peer), link));
        bind("message", |peer, link, event| {
            let data = js_sys::Uint8Array::new(&event.unchecked_ref::<MessageEvent>().data()).to_vec();
            let received = link.inbox.borrow_mut().receive(&data);
            match received {
                Received::Message(value) => peer.emit(Event::Received(link.clone(), value)),
                Received::Close => drop_link(&Rc::downgrade(peer), link),
                Received::Partial | Received::Invalid => {}
            }
        });
        link.channel.replace(Some(channel));
    }

    pub fn send(&self, links: &[Rc<Link>], message: &Value) {
        let id = self.messages.get();
        self.messages.set(id.wrapping_add(1).max(1));
        let packets: Vec<_> = packets(message, id).into_iter().map(Rc::new).collect();
        for link in links {
            link.outbox.borrow_mut().extend(packets.iter().cloned());
            link.flush();
        }
    }

    pub fn close(&self) {
        if self.closed.replace(true) {
            return;
        }
        if let Some(socket) = self.socket.take() {
            let _ = socket.close();
        }
        for link in self.links.take() {
            link.closed.set(true);
            link.connection.close();
        }
    }
}

impl Link {
    pub fn same(&self, other: &Link) -> bool {
        std::ptr::eq(self, other)
    }

    pub fn is_open(&self) -> bool {
        self.channel.borrow().as_ref().is_some_and(|channel| channel.ready_state() == RtcDataChannelState::Open)
    }

    fn flush(&self) {
        let channel = self.channel.borrow();
        let Some(channel) = channel.as_ref().filter(|_| self.is_open()) else { return };
        let mut outbox = self.outbox.borrow_mut();
        while channel.buffered_amount() < MAX_BUFFERED {
            let Some(packet) = outbox.pop_front() else { return };
            if channel.send_with_u8_array(&packet).is_err() {
                outbox.push_front(packet);
                return;
            }
        }
    }

    fn add_route(&self, route: &Json) {
        let Ok(route) = js_sys::JSON::parse(&route.to_string()) else { return };
        let added = self.connection.add_ice_candidate_with_opt_rtc_ice_candidate_init(Some(route.unchecked_ref::<RtcIceCandidateInit>()));
        // One unusable route is normal. The connection reports when none work.
        spawn_local(async move { drop(JsFuture::from(added).await) });
    }

    async fn keep_description(&self, made: Result<JsValue, JsValue>) -> Result<String, JsValue> {
        let made: RtcSessionDescriptionInit = made?.unchecked_into();
        JsFuture::from(self.connection.set_local_description(&made)).await?;
        Ok(self.connection.local_description().ok_or(JsValue::NULL)?.sdp())
    }
}

fn description(kind: RtcSdpType, sdp: &str) -> RtcSessionDescriptionInit {
    let description = RtcSessionDescriptionInit::new(kind);
    description.set_sdp(sdp);
    description
}

fn drop_link(peer: &Weak<Peer>, link: &Rc<Link>) {
    if link.closed.replace(true) {
        return;
    }
    link.connection.close();
    if let Some(peer) = peer.upgrade() {
        peer.links.borrow_mut().retain(|other| !other.same(link));
        peer.emit(Event::Closed(link.clone()));
    }
}
