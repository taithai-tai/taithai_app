//! The binary format PeerJS uses on its data channels, so both editions of the chat can share a room.

#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    Null,
    Bool(bool),
    Number(f64),
    Text(String),
    Bytes(Vec<u8>),
    List(Vec<Value>),
    Map(Vec<(String, Value)>),
}

/// Messages above this size are split.
const PIECE: usize = 16_300;
/// Room for a 10 MB file as a base64 data URL.
const MAX_MESSAGE: usize = 16 * 1024 * 1024;
const MAX_UNFINISHED: usize = 4;
const MAX_DEPTH: u8 = 8;

impl Value {
    pub fn get(&self, key: &str) -> Option<&Value> {
        match self {
            Value::Map(entries) => entries.iter().find(|(name, _)| name == key).map(|(_, value)| value),
            _ => None,
        }
    }
    pub fn text(&self, key: &str) -> Option<&str> {
        match self.get(key)? {
            Value::Text(text) => Some(text),
            _ => None,
        }
    }
    fn number(&self, key: &str) -> Option<usize> {
        match self.get(key)? {
            Value::Number(number) if *number >= 0.0 && number.fract() == 0.0 => Some(*number as usize),
            _ => None,
        }
    }

    pub fn pack(&self) -> Vec<u8> {
        let mut out = Vec::new();
        self.write(&mut out);
        out
    }
    fn write(&self, out: &mut Vec<u8>) {
        match self {
            Value::Null => out.push(0xc0),
            Value::Bool(value) => out.push(0xc2 + u8::from(*value)),
            Value::Number(value) if value.fract() == 0.0 && (0.0..=127.0).contains(value) => out.push(*value as u8),
            Value::Number(value) if value.fract() == 0.0 && (0.0..=f64::from(u32::MAX)).contains(value) => {
                out.push(0xce);
                out.extend((*value as u32).to_be_bytes());
            }
            Value::Number(value) => {
                out.push(0xcb);
                out.extend(value.to_be_bytes());
            }
            Value::Text(text) => {
                head(out, text.len(), 0xb0, 0xd8);
                out.extend(text.as_bytes());
            }
            Value::Bytes(bytes) => {
                head(out, bytes.len(), 0xa0, 0xda);
                out.extend(bytes);
            }
            Value::List(items) => {
                head(out, items.len(), 0x90, 0xdc);
                items.iter().for_each(|item| item.write(out));
            }
            Value::Map(entries) => {
                head(out, entries.len(), 0x80, 0xde);
                for (key, value) in entries {
                    head(out, key.len(), 0xb0, 0xd8);
                    out.extend(key.as_bytes());
                    value.write(out);
                }
            }
        }
    }

    /// None when the data is damaged.
    pub fn unpack(data: &[u8]) -> Option<Value> {
        Reader(data).value(0)
    }
}

/// Short lengths fit in the type byte. `wide` is the two-byte form, followed by the four-byte one.
fn head(out: &mut Vec<u8>, length: usize, short: u8, wide: u8) {
    if length <= 15 {
        out.push(short + length as u8);
    } else if let Ok(length) = u16::try_from(length) {
        out.push(wide);
        out.extend(length.to_be_bytes());
    } else {
        out.push(wide + 1);
        out.extend((length as u32).to_be_bytes());
    }
}

struct Reader<'a>(&'a [u8]);

impl Reader<'_> {
    fn take(&mut self, count: usize) -> Option<&[u8]> {
        let (taken, rest) = self.0.split_at_checked(count)?;
        self.0 = rest;
        Some(taken)
    }
    fn uint(&mut self, bytes: usize) -> Option<u64> {
        Some(self.take(bytes)?.iter().fold(0, |total, byte| total << 8 | u64::from(*byte)))
    }
    fn int(&mut self, bytes: usize) -> Option<Value> {
        let unused = 64 - 8 * bytes as u32;
        Some(Value::Number(((self.uint(bytes)? << unused) as i64 >> unused) as f64))
    }
    fn value(&mut self, depth: u8) -> Option<Value> {
        if depth > MAX_DEPTH {
            return None;
        }
        let kind = self.uint(1)? as u8;
        let short = usize::from(kind & 15);
        let mut wide = |bytes: usize| self.uint(bytes).map(|size| size as usize);
        Some(match kind {
            0..=0x7f => Value::Number(f64::from(kind)),
            0xe0..=0xff => Value::Number(f64::from(kind as i8)),
            0x80..=0x8f => self.map(short, depth)?,
            0x90..=0x9f => self.list(short, depth)?,
            0xa0..=0xaf => Value::Bytes(self.take(short)?.to_vec()),
            0xb0..=0xbf => self.string(short)?,
            0xc2 | 0xc3 => Value::Bool(kind == 0xc3),
            0xca => Value::Number(f64::from(f32::from_bits(self.uint(4)? as u32))),
            0xcb => Value::Number(f64::from_bits(self.uint(8)?)),
            0xcc..=0xcf => Value::Number(self.uint(1 << (kind - 0xcc))? as f64),
            0xd0..=0xd3 => self.int(1 << (kind - 0xd0))?,
            0xd8 | 0xd9 => {
                let size = wide(if kind == 0xd8 { 2 } else { 4 })?;
                self.string(size)?
            }
            0xda | 0xdb => {
                let size = wide(if kind == 0xda { 2 } else { 4 })?;
                Value::Bytes(self.take(size)?.to_vec())
            }
            0xdc | 0xdd => {
                let size = wide(if kind == 0xdc { 2 } else { 4 })?;
                self.list(size, depth)?
            }
            0xde | 0xdf => {
                let size = wide(if kind == 0xde { 2 } else { 4 })?;
                self.map(size, depth)?
            }
            _ => Value::Null,
        })
    }
    fn string(&mut self, size: usize) -> Option<Value> {
        Some(Value::Text(String::from_utf8_lossy(self.take(size)?).into_owned()))
    }
    // Sizes come from the other side, so nothing is reserved before the items really arrive.
    fn list(&mut self, size: usize, depth: u8) -> Option<Value> {
        let mut items = Vec::new();
        for _ in 0..size {
            items.push(self.value(depth + 1)?);
        }
        Some(Value::List(items))
    }
    fn map(&mut self, size: usize, depth: u8) -> Option<Value> {
        let mut entries = Vec::new();
        for _ in 0..size {
            let Value::Text(key) = self.value(depth + 1)? else { return None };
            entries.push((key, self.value(depth + 1)?));
        }
        Some(Value::Map(entries))
    }
}

/// The packets for one message. `id` tells split messages on the same connection apart.
pub fn packets(message: &Value, id: u32) -> Vec<Vec<u8>> {
    let whole = message.pack();
    if whole.len() <= PIECE {
        return vec![whole];
    }
    let pieces = whole.chunks(PIECE);
    let total = pieces.len();
    let number = |value: usize| Value::Number(value as f64);
    pieces
        .enumerate()
        .map(|(index, piece)| {
            Value::Map(vec![
                ("__peerData".into(), number(id as usize)),
                ("n".into(), number(index)),
                ("data".into(), Value::Bytes(piece.to_vec())),
                ("total".into(), number(total)),
            ])
            .pack()
        })
        .collect()
}

/// Puts split messages back together.
#[derive(Default)]
pub struct Inbox(Vec<Unfinished>);

struct Unfinished {
    id: usize,
    pieces: Vec<Option<Vec<u8>>>,
}

#[derive(Debug, PartialEq)]
pub enum Received {
    Message(Value),
    Partial,
    Close,
    /// Damaged or unreasonable data.
    Invalid,
}

impl Inbox {
    pub fn receive(&mut self, packet: &[u8]) -> Received {
        self.accept(packet).unwrap_or(Received::Invalid)
    }
    fn accept(&mut self, packet: &[u8]) -> Option<Received> {
        let value = Value::unpack(packet)?;
        match value.get("__peerData") {
            None => return Some(Received::Message(value)),
            Some(control @ Value::Map(_)) => {
                return (control.text("type") == Some("close")).then_some(Received::Close);
            }
            Some(_) => {}
        }
        let (id, index, total) = (value.number("__peerData")?, value.number("n")?, value.number("total")?);
        let Some(Value::Bytes(data)) = value.get("data") else { return None };
        if index >= total || total > MAX_MESSAGE / PIECE + 1 || data.len() > PIECE {
            return None;
        }
        if !self.0.iter().any(|message| message.id == id) {
            if self.0.len() == MAX_UNFINISHED {
                self.0.remove(0);
            }
            self.0.push(Unfinished { id, pieces: vec![None; total] });
        }
        let at = self.0.iter().position(|message| message.id == id)?;
        *self.0[at].pieces.get_mut(index)? = Some(data.clone());
        if self.0[at].pieces.iter().any(Option::is_none) {
            return Some(Received::Partial);
        }
        let whole = self.0.remove(at).pieces.into_iter().flatten().collect::<Vec<_>>().concat();
        Some(Received::Message(Value::unpack(&whole)?))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(value: &str) -> Value {
        Value::Text(value.into())
    }
    fn sample() -> Value {
        Value::Map(vec![
            ("type".into(), text("msg")),
            ("text".into(), text("สวัสดี 🌸 แชตนี้ยาวเกินสิบห้าไบต์")),
            ("n".into(), Value::Number(70_000.0)),
            ("small".into(), Value::Number(-1.5)),
            ("list".into(), Value::List(vec![Value::Null, Value::Bool(true), Value::Bytes(vec![1, 2])])),
        ])
    }

    #[test]
    fn matches_peerjs_bytes() {
        // Made with peerjs-js-binarypack 2.1.0: pack({ type: 'join', name: 'พีท', n: 300, ok: true, x: -5 })
        let made = [
            0x85, 0xb4, 0x74, 0x79, 0x70, 0x65, 0xb4, 0x6a, 0x6f, 0x69, 0x6e, 0xb4, 0x6e, 0x61, 0x6d, 0x65, 0xb9, 0xe0, 0xb8, 0x9e,
            0xe0, 0xb8, 0xb5, 0xe0, 0xb8, 0x97, 0xb1, 0x6e, 0xcd, 0x01, 0x2c, 0xb2, 0x6f, 0x6b, 0xc3, 0xb1, 0x78, 0xfb,
        ];
        let value = Value::unpack(&made).unwrap();
        assert_eq!((value.text("type"), value.text("name")), (Some("join"), Some("พีท")));
        assert_eq!((value.number("n"), value.get("x")), (Some(300), Some(&Value::Number(-5.0))));
        assert_eq!(value.get("ok"), Some(&Value::Bool(true)));
        let join = Value::Map(vec![("type".into(), text("join")), ("name".into(), text("พีท"))]);
        assert_eq!(join.pack()[1..], made[1..26]);
    }

    #[test]
    fn round_trips() {
        assert_eq!(Value::unpack(&sample().pack()), Some(sample()));
        for length in [0, 15, 16, 65_535, 65_536] {
            let value = text(&"x".repeat(length));
            assert_eq!(Value::unpack(&value.pack()), Some(value));
        }
    }

    #[test]
    fn damaged_data_is_refused() {
        let good = sample().pack();
        for end in 0..good.len() {
            assert_eq!(Value::unpack(&good[..end]), None);
        }
        assert_eq!(Value::unpack(&[0xdd, 0xff, 0xff, 0xff, 0xff]), None, "claims four billion items");
        assert_eq!(Value::unpack(&[0x91; 100]), None, "nested too deeply");
    }

    #[test]
    fn long_messages_travel_in_pieces() {
        let (first, second) = (text(&"ก".repeat(20_000)), text(&"b".repeat(40_000)));
        let (a, b) = (packets(&first, 1), packets(&second, 2));
        assert!(a.len() == 4 && b.len() == 3);
        let mut inbox = Inbox::default();
        let mut done = Vec::new();
        // Interleaved and out of order.
        for packet in b.iter().rev().zip(&a).flat_map(|(b, a)| [b, a]).chain(&a[3..]) {
            match inbox.receive(packet) {
                Received::Message(value) => done.push(value),
                other => assert_eq!(other, Received::Partial),
            }
        }
        assert_eq!(done, [second, first]);
        assert!(inbox.0.is_empty());
    }

    #[test]
    fn pieces_cannot_ask_for_endless_memory() {
        let piece = |id: usize, n: usize, total: usize| {
            let number = |value: usize| Value::Number(value as f64);
            Value::Map(vec![
                ("__peerData".into(), number(id)), ("n".into(), number(n)),
                ("total".into(), number(total)), ("data".into(), Value::Bytes(vec![0; 10])),
            ])
            .pack()
        };
        let mut inbox = Inbox::default();
        assert_eq!(inbox.receive(&piece(1, 0, 4_000_000_000)), Received::Invalid);
        assert_eq!(inbox.receive(&piece(1, 5, 5)), Received::Invalid);
        for id in 0..50 {
            assert_eq!(inbox.receive(&piece(id, 0, 2)), Received::Partial);
        }
        assert_eq!(inbox.0.len(), MAX_UNFINISHED);
        let close = Value::Map(vec![("__peerData".into(), Value::Map(vec![("type".into(), text("close"))]))]);
        assert_eq!(inbox.receive(&close.pack()), Received::Close);
    }
}
