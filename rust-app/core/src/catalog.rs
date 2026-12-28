//! App visibility policy, matching assets/site-app-catalog.js on the original site.
use serde::Deserialize;
use std::collections::BTreeMap;

pub const APP_IDS: [&str; 10] = [
    "temporary-chat", "qr-generator", "qr-reader", "shortlinks", "bu-degree-plan", "movie-memory", "public-drive",
    "chordly", "ace", "private-drive",
];
const OWNER_EMAIL: &str = "taithai5002@gmail.com";

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Visibility {
    Public,
    Unlisted,
    Private,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct Entry {
    visibility: Visibility,
}

#[derive(Deserialize)]
struct Raw {
    valid: bool,
    apps: BTreeMap<String, Entry>,
}

#[derive(Clone, Debug)]
pub struct Settings {
    apps: BTreeMap<String, Entry>,
}

impl Settings {
    /// Anything incomplete or unknown is rejected, so a damaged response never reveals an app.
    pub fn parse(json: &str) -> Option<Self> {
        let raw: Raw = serde_json::from_str(json).ok()?;
        let complete = raw.apps.len() == APP_IDS.len() && APP_IDS.iter().all(|id| raw.apps.contains_key(*id));
        let locked = raw.apps.get("private-drive")?.visibility == Visibility::Private;
        (raw.valid && complete && locked).then_some(Self { apps: raw.apps })
    }

    /// The home directory lists public apps. Fixed launchers do not depend on saved settings.
    pub fn listed_on_home(&self, id: &str, owner: bool) -> bool {
        match id {
            "linktree" => true,
            "ace" | "bu-degree-plan" | "freshdeck" => false,
            "meemon" => owner,
            _ => self.is_public(id),
        }
    }

    /// Help guides and app settings also show every app to the owner.
    pub fn discoverable(&self, id: &str, owner: bool) -> bool {
        !matches!(id, "ace" | "bu-degree-plan" | "freshdeck") && self.apps.contains_key(id) && (owner || self.is_public(id))
    }

    fn is_public(&self, id: &str) -> bool {
        self.apps.get(id).is_some_and(|entry| entry.visibility == Visibility::Public)
    }
}

/// Only changes what is listed. The server still checks access to private apps.
pub fn is_owner(email: &str, verified: bool) -> bool {
    verified && email.trim().eq_ignore_ascii_case(OWNER_EMAIL)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn json(change: Option<(&str, &str)>) -> String {
        let apps: Vec<String> = APP_IDS
            .iter()
            .map(|id| {
                let default = if *id == "private-drive" { "private" } else { "public" };
                let value = change.filter(|(key, _)| key == id).map_or(default, |(_, value)| value);
                format!(r#""{id}":{{"visibility":"{value}"}}"#)
            })
            .collect();
        format!(r#"{{"schemaVersion":1,"valid":true,"apps":{{{}}}}}"#, apps.join(","))
    }

    #[test]
    fn hides_private_and_unlisted_apps() {
        let settings = Settings::parse(&json(Some(("ace", "unlisted")))).unwrap();
        assert!(!settings.listed_on_home("ace", true));
        assert!(!settings.discoverable("ace", false));
        assert!(!settings.discoverable("ace", true));
        assert!(!settings.listed_on_home("private-drive", false));
        assert!(!settings.listed_on_home("meemon", false));
        assert!(settings.listed_on_home("meemon", true));
        assert!(settings.listed_on_home("linktree", false));
        assert!(!settings.discoverable("unknown", true));
    }

    #[test]
    fn rejects_damaged_settings() {
        assert!(Settings::parse(&json(None)).is_some());
        assert!(Settings::parse(&json(Some(("private-drive", "public")))).is_none());
        assert!(Settings::parse(&json(Some(("ace", "open")))).is_none());
        assert!(Settings::parse(&json(None).replace("\"valid\":true", "\"valid\":false")).is_none());
        assert!(Settings::parse(r#"{"valid":true,"apps":{}}"#).is_none());
        assert!(Settings::parse("oops").is_none());
    }

    #[test]
    fn owner_needs_a_verified_address() {
        assert!(is_owner(" Taithai5002@gmail.com ", true));
        assert!(!is_owner("taithai5002@gmail.com", false));
        assert!(!is_owner("someone@example.com", true));
    }
}
