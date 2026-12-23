//! Appearance preferences. The storage format is shared with the original site.
use serde::{Deserialize, Serialize};

pub const STORAGE_KEY: &str = "taithai.preferences.v1";
pub const LANGUAGE_KEY: &str = "taithaiLang";

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Preferences {
    pub theme: String,
    pub accent: String,
    pub font_size: String,
    pub reduce_motion: String,
    pub language: String,
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct Backup {
    version: u32,
    preferences: Preferences,
}

fn options(key: &str) -> &'static [&'static str] {
    match key {
        "theme" => &["system", "light", "dark"],
        "accent" => &["terracotta", "blue", "green"],
        "fontSize" => &["default", "large"],
        "reduceMotion" => &["system", "reduce"],
        "language" => &["en", "th"],
        _ => &[],
    }
}

impl Preferences {
    pub fn defaults(thai: bool) -> Self {
        Self {
            theme: "system".into(),
            accent: "terracotta".into(),
            font_size: "default".into(),
            reduce_motion: "system".into(),
            language: if thai { "th" } else { "en" }.into(),
        }
    }

    pub fn get(&self, key: &str) -> Option<&str> {
        Some(match key {
            "theme" => &self.theme,
            "accent" => &self.accent,
            "fontSize" => &self.font_size,
            "reduceMotion" => &self.reduce_motion,
            "language" => &self.language,
            _ => return None,
        })
    }

    /// Returns false and changes nothing when the key or value is unknown.
    pub fn set(&mut self, key: &str, value: &str) -> bool {
        if !options(key).contains(&value) {
            return false;
        }
        let field = match key {
            "theme" => &mut self.theme,
            "accent" => &mut self.accent,
            "fontSize" => &mut self.font_size,
            "reduceMotion" => &mut self.reduce_motion,
            _ => &mut self.language,
        };
        *field = value.to_owned();
        true
    }

    pub fn from_backup(json: &str) -> Option<Self> {
        let backup: Backup = serde_json::from_str(json).ok()?;
        let preferences = backup.preferences;
        let valid = ["theme", "accent", "fontSize", "reduceMotion", "language"]
            .iter()
            .all(|key| preferences.get(key).is_some_and(|value| options(key).contains(&value)));
        (backup.version == 1 && valid).then_some(preferences)
    }

    pub fn to_backup(&self, pretty: bool) -> String {
        let backup = Backup { version: 1, preferences: self.clone() };
        let json = if pretty { serde_json::to_string_pretty(&backup) } else { serde_json::to_string(&backup) };
        json.expect("preferences are plain strings")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_what_the_original_site_writes() {
        let saved = r#"{"version":1,"preferences":{"theme":"dark","accent":"blue","fontSize":"large","reduceMotion":"reduce","language":"th"}}"#;
        let preferences = Preferences::from_backup(saved).unwrap();
        assert_eq!(preferences.theme, "dark");
        assert_eq!(preferences.to_backup(false), saved);
    }

    #[test]
    fn rejects_other_files() {
        let good = Preferences::defaults(true).to_backup(true);
        assert!(Preferences::from_backup(&good).is_some());
        assert!(Preferences::from_backup(&good.replace("system", "neon")).is_none());
        assert!(Preferences::from_backup(&good.replace("\"version\": 1", "\"version\": 2")).is_none());
        assert!(Preferences::from_backup(&good.replace("accent", "color")).is_none());
        assert!(Preferences::from_backup("[]").is_none());
    }

    #[test]
    fn ignores_unknown_values() {
        let mut preferences = Preferences::defaults(false);
        assert!(preferences.set("theme", "dark"));
        assert!(!preferences.set("theme", "neon"));
        assert!(!preferences.set("password", "x"));
        assert_eq!(preferences.theme, "dark");
    }
}
