//! Temporary chat rooms: codes, messages and what is accepted from other people.
use crate::wire::Value;

pub const CODE_LENGTH: usize = 6;
/// No I, O, 0 or 1, which are easily confused.
const CODE_LETTERS: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const AVATARS: [&str; 8] = ["🌸", "🍑", "🌼", "🍀", "💙", "🌙", "🌟", "🍓"];
const MAX_NAME: usize = 60;
pub const MAX_IMAGE: f64 = 5.0 * 1024.0 * 1024.0;
pub const MAX_FILE: f64 = 10.0 * 1024.0 * 1024.0;

pub fn room_code(random: [u8; CODE_LENGTH]) -> String {
    random.iter().map(|byte| char::from(CODE_LETTERS[usize::from(byte % 32)])).collect()
}
/// The code as typed by a person, or None when it cannot be a room.
pub fn parse_code(typed: &str) -> Option<String> {
    let code = typed.trim().to_ascii_uppercase();
    (code.len() == CODE_LENGTH && code.bytes().all(|c| c.is_ascii_alphanumeric())).then_some(code)
}
/// The name of a room on the connection service, shared with the original site.
pub fn room_address(code: &str) -> String {
    format!("bubbles-{code}")
}
pub fn avatar(name: &str) -> &'static str {
    let first = name.encode_utf16().next().unwrap_or(0);
    AVATARS[usize::from(first) % AVATARS.len()]
}
pub fn file_size(bytes: f64) -> String {
    if bytes < 1_048_576.0 { format!("{:.1} KB", bytes / 1024.0) } else { format!("{:.1} MB", bytes / 1_048_576.0) }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Message {
    Join { name: String },
    Leave { name: String },
    /// Announcements from the host.
    Notice { text: String, time: String },
    Post(Post),
}
#[derive(Clone, Debug, PartialEq)]
pub struct Post {
    pub name: String,
    pub time: String,
    pub body: Body,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Body {
    Text(String),
    Image { url: String },
    File { url: String, name: String, size: String },
}

impl Message {
    /// Reads a message from someone else. Anything unexpected is dropped.
    pub fn read(value: &Value) -> Option<Self> {
        let short = |key: &str| value.text(key).map(|text| text.trim().chars().take(MAX_NAME).collect::<String>());
        let name = || short("name").filter(|name| !name.is_empty());
        let time = || short("time").unwrap_or_default();
        // Only embedded content: any other address could run code or reveal who opened it.
        let embedded = |prefix: &str| value.text("dataUrl").filter(|url| url.starts_with(prefix)).map(str::to_owned);
        Some(match value.text("type")? {
            "join" => Message::Join { name: name()? },
            "leave" => Message::Leave { name: name()? },
            "sys" => Message::Notice { text: value.text("text")?.to_owned(), time: time() },
            "msg" => {
                let body = match value.text("kind") {
                    Some("image") => Body::Image { url: embedded("data:image/")? },
                    Some("file") => Body::File {
                        url: embedded("data:")?,
                        name: value.text("fileName").unwrap_or("file").chars().take(200).collect(),
                        size: short("fileSize").unwrap_or_default(),
                    },
                    _ => Body::Text(value.text("text")?.to_owned()),
                };
                Message::Post(Post { name: name()?, time: time(), body })
            }
            _ => return None,
        })
    }

    pub fn write(&self) -> Value {
        let mut entries: Vec<(&str, &str)> = Vec::new();
        match self {
            Message::Join { name } => entries.extend([("type", "join"), ("name", name)]),
            Message::Leave { name } => entries.extend([("type", "leave"), ("name", name)]),
            Message::Notice { text, time } => entries.extend([("type", "sys"), ("text", text), ("time", time)]),
            Message::Post(Post { name, time, body }) => {
                entries.extend([("type", "msg"), ("name", name), ("time", time)]);
                match body {
                    Body::Text(text) => entries.extend([("kind", "text"), ("text", text)]),
                    Body::Image { url } => entries.extend([("kind", "image"), ("dataUrl", url)]),
                    Body::File { url, name, size } => {
                        entries.extend([("kind", "file"), ("dataUrl", url), ("fileName", name), ("fileSize", size)]);
                    }
                }
            }
        }
        Value::Map(entries.into_iter().map(|(key, value)| (key.to_owned(), Value::Text(value.to_owned()))).collect())
    }
}

#[derive(Debug, PartialEq)]
pub enum Part<'a> {
    Text(&'a str),
    Link(&'a str),
}
/// Splits a message into plain text and web addresses.
pub fn parts(text: &str) -> Vec<Part<'_>> {
    let mut found = Vec::new();
    let mut rest = text;
    while let Some(start) = ["https://", "http://"].iter().filter_map(|scheme| rest.find(scheme)).min() {
        let link = &rest[start..];
        let end = link.find(|c: char| c.is_whitespace() || "<>\"".contains(c)).unwrap_or(link.len());
        if start > 0 {
            found.push(Part::Text(&rest[..start]));
        }
        let bare = link[..end].ends_with("://");
        found.push(if bare { Part::Text(&link[..end]) } else { Part::Link(&link[..end]) });
        rest = &link[end..];
    }
    if !rest.is_empty() {
        found.push(Part::Text(rest));
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn value(entries: &[(&str, &str)]) -> Value {
        Value::Map(entries.iter().map(|(key, value)| ((*key).into(), Value::Text((*value).into()))).collect())
    }

    #[test]
    fn codes() {
        assert_eq!(room_code([0, 31, 32, 255, 7, 8]), "A9A9HJ");
        assert_eq!(parse_code(" abc234 ").as_deref(), Some("ABC234"));
        for bad in ["", "ABC23", "ABC2345", "AB/234", "กขค"] {
            assert_eq!(parse_code(bad), None);
        }
    }

    #[test]
    fn messages_round_trip() {
        let post = |body| Message::Post(Post { name: "มินต์".into(), time: "10:30".into(), body });
        for message in [
            Message::Join { name: "พีท".into() },
            Message::Leave { name: "พีท".into() },
            Message::Notice { text: "hello".into(), time: "1".into() },
            post(Body::Text("  สวัสดี\nครับ ".into())),
            post(Body::Image { url: "data:image/png;base64,AA==".into() }),
            post(Body::File { url: "data:text/plain;base64,AA==".into(), name: "a.txt".into(), size: "0.1 KB".into() }),
        ] {
            assert_eq!(Message::read(&message.write()), Some(message));
        }
    }

    #[test]
    fn unsafe_or_broken_messages_are_dropped() {
        for url in ["javascript:alert(1)", "https://example.com/track.png", ""] {
            for kind in ["image", "file"] {
                assert_eq!(Message::read(&value(&[("type", "msg"), ("kind", kind), ("name", "x"), ("dataUrl", url)])), None);
            }
        }
        assert_eq!(Message::read(&value(&[("type", "msg"), ("name", ""), ("text", "x")])), None);
        assert_eq!(Message::read(&value(&[("type", "join")])), None);
        assert_eq!(Message::read(&Value::Null), None);
        let long = "ก".repeat(500);
        assert_eq!(Message::read(&value(&[("type", "join"), ("name", &long)])), Some(Message::Join { name: "ก".repeat(MAX_NAME) }));
    }

    #[test]
    fn finds_links() {
        assert_eq!(
            parts("ดู https://a.co/x?y=1 และ\nhttp://b.co<"),
            [Part::Text("ดู "), Part::Link("https://a.co/x?y=1"), Part::Text(" และ\n"), Part::Link("http://b.co"), Part::Text("<")]
        );
        assert_eq!(parts("javascript:alert(1)"), [Part::Text("javascript:alert(1)")]);
        assert_eq!(parts("https:// x"), [Part::Text("https://"), Part::Text(" x")]);
        assert!(parts("").is_empty());
    }

    #[test]
    fn sizes() {
        assert_eq!(file_size(1536.0), "1.5 KB");
        assert_eq!(file_size(MAX_FILE), "10.0 MB");
    }
}
