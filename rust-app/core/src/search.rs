//! Matching for the header search.
use crate::catalog::Settings;
use serde::Deserialize;

pub struct App {
    pub id: &'static str,
    pub th: &'static str,
    pub en: &'static str,
    /// Path on the original site.
    pub href: &'static str,
    words: &'static str,
}

const fn app(id: &'static str, th: &'static str, en: &'static str, href: &'static str, words: &'static str) -> App {
    App { id, th, en, href, words }
}

const APPS: &[App] = &[
    app("meemon", "มีมนต์ 16 บิต", "Meemon 16-bit", "/meemon/", "ตอกบัตรไลฟ์|livestream clock"),
    app("linktree", "Linktree", "Linktree", "/linktree/", "รวมลิงก์|link in bio|profile links|สร้างลิงก์โปรไฟล์|linktree studio|ลิงที|ลิงก์ที|ลิงก์ทรี|ลิงค์ทรี|ลิงก์ไบโอ"),
    app("freshdeck", "FreshDeck สำหรับ Windows", "FreshDeck for Windows", "/freshdeck/", "windows"),
    app("temporary-chat", "Taithai Temporary Chat", "Taithai Temporary Chat", "/temporary%20chat/", "temporary-chat|ห้องแชต|แชทชั่วคราว"),
    app("qr-generator", "ตัวสร้างคิวอาร์โค้ด", "QR Code Generator", "/QR%20Code%20Generator%20/", "qr-code-generator|สร้างคิวอาร์|ทำคิวอาร์|คิวอาร์โค้ด"),
    app("qr-reader", "ตัวอ่านคิวอาร์โค้ด", "QR Code Reader", "/QR%20Code%20Reader/", "qr-code-reader|ยิงคิวอาร์|อ่านคิวอาร์|สแกนรูป|สแกนคิวอาร์"),
    app("shortlinks", "URL Shortener", "URL Shortener", "/S/", "url-shortener|ย่อลิงก์|ย่อลิงค์"),
    app("bu-degree-plan", "ตัวอ่าน Degree Plan BU", "BU Degree Plan Explorer", "/Bangkok%20Doctor%20Plan/", "bangkok doctor plan|ใบเกรด|แผนการเรียน|ตารางเรียน"),
    app("movie-memory", "Movie Memory", "Movie Memory", "/Movie-Memory/", "movie-memory|ตั๋วหนัง|บันทึกหนัง"),
    app("public-drive", "Taithai Public Drive", "Taithai Public Drive", "/Public%20Drive/", "public-drive|ฝากไฟล์"),
    app("chordly", "Chordly", "Chordly", "/Chordly/", "คอร์ดเพลง"),
    app("ace", "ACE", "ACE", "/ACE/", ""),
];

pub fn normalize(value: &str) -> String {
    value.split_whitespace().collect::<Vec<_>>().join(" ").to_lowercase().chars().take(80).collect()
}

pub fn apps(settings: &Settings, query: &str, owner: bool) -> Vec<&'static App> {
    let term = normalize(query);
    if term.is_empty() || term.starts_with('@') {
        return Vec::new();
    }
    APPS.iter()
        .filter(|app| settings.listed_on_home(app.id, owner))
        .filter(|app| [app.id, app.th, app.en].into_iter().chain(app.words.split('|')).any(|text| text.to_lowercase().contains(&term)))
        .take(8)
        .collect()
}

/// The part of the query that names an account, when it is long enough to look up.
pub fn account_query(query: &str) -> Option<String> {
    let term = normalize(query);
    let term = term.strip_prefix('@').unwrap_or(&term);
    (2..=48).contains(&term.chars().count()).then(|| term.to_owned())
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub uid: String,
    pub handle: String,
    pub display_name: String,
}

/// Skips malformed and repeated entries rather than failing the whole list.
pub fn profiles(json: &str) -> Option<Vec<Profile>> {
    let body: serde_json::Value = serde_json::from_str(json).ok()?;
    let mut found: Vec<Profile> = Vec::new();
    for item in body["items"].as_array().into_iter().flatten() {
        let Ok(profile) = Profile::deserialize(item) else { continue };
        let uid = (1..=128).contains(&profile.uid.len())
            && profile.uid.bytes().all(|b| b.is_ascii_alphanumeric() || b"_.:-".contains(&b));
        let handle = (3..=24).contains(&profile.handle.len())
            && profile.handle.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"._".contains(&b));
        if uid && handle && profile.display_name.chars().count() <= 80 && found.iter().all(|other| other.uid != profile.uid) {
            found.push(profile);
        }
    }
    found.truncate(8);
    Some(found)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::catalog::APP_IDS;

    fn settings() -> Settings {
        let apps: Vec<String> = APP_IDS
            .iter()
            .map(|id| format!(r#""{id}":{{"visibility":"{}"}}"#, if matches!(*id, "private-drive" | "ace") { "private" } else { "public" }))
            .collect();
        Settings::parse(&format!(r#"{{"valid":true,"apps":{{{}}}}}"#, apps.join(","))).unwrap()
    }

    #[test]
    fn finds_apps_by_name_or_common_words() {
        let ids = |query: &str| apps(&settings(), query, false).iter().map(|app| app.id).collect::<Vec<_>>();
        assert_eq!(ids("ย่อลิงก์"), ["shortlinks"]);
        assert_eq!(ids("  QR   code "), ["qr-generator", "qr-reader"]);
        assert!(ids("ace").is_empty() && ids("meemon").is_empty() && ids("@qr").is_empty() && ids(" ").is_empty());
    }

    #[test]
    fn account_lookup_needs_two_characters() {
        assert_eq!(account_query("@Tai").as_deref(), Some("tai"));
        assert_eq!(account_query("@t"), None);
        assert_eq!(account_query(&"x".repeat(60)), None);
    }

    #[test]
    fn drops_malformed_profiles() {
        let json = r#"{"items":[{"uid":"a1","handle":"tai","displayName":"Tai"},{"uid":"a1","handle":"tai","displayName":"Tai"},{"uid":"<b>","handle":"tai","displayName":"x"},{"uid":"b","handle":"NO","displayName":"x"},{"uid":3}]}"#;
        assert_eq!(profiles(json).unwrap().len(), 1);
        assert_eq!(profiles("{}").unwrap().len(), 0);
        assert!(profiles("oops").is_none());
    }
}
