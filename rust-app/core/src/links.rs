//! Checks for addresses received from the short link service.

/// `t-` plus 14 hex digits, or a `g-` code from the earlier service.
pub fn valid_code(code: &str) -> bool {
    if let Some(hex) = code.strip_prefix("t-") {
        return hex.len() == 14 && hex.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
    }
    code.strip_prefix("g-")
        .is_some_and(|rest| (5..=30).contains(&rest.len()) && rest.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_'))
}

pub fn valid_short_url(url: &str) -> bool {
    ["https://taith.app/S/", "https://taithai.app/S/"]
        .iter()
        .any(|prefix| url.strip_prefix(prefix).and_then(|rest| rest.strip_suffix('/')).is_some_and(valid_code))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_our_short_links() {
        assert!(valid_short_url("https://taith.app/S/t-0123456789abcd/"));
        assert!(valid_short_url("https://taithai.app/S/g-Ab_12/"));
        for bad in [
            "https://evil.example/S/t-0123456789abcd/",
            "https://taith.app.evil.example/S/t-0123456789abcd/",
            "https://taith.app/S/t-0123456789ABCD/",
            "https://taith.app/S/t-0123456789abcd",
            "https://taith.app/S/../admin/",
        ] {
            assert!(!valid_short_url(bad), "{bad}");
        }
    }
}
