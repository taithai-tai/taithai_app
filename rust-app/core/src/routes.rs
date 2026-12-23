//! Which pages exist in the Rust edition, and how links to the original site map onto them.

pub struct Page {
    /// File name in `pages/`.
    pub source: &'static str,
    /// Path on the original site.
    pub original: &'static str,
    /// Path in the Rust edition.
    pub path: &'static str,
}

pub const PAGES: &[Page] = &[
    Page { source: "home", original: "/", path: "/rust/" },
    Page { source: "settings", original: "/settings/", path: "/rust/settings/" },
    Page { source: "help", original: "/help/", path: "/rust/help/" },
    Page { source: "privacy", original: "/privacy/", path: "/rust/privacy/" },
    Page { source: "about", original: "/about/", path: "/rust/about/" },
    Page { source: "qr-generator", original: "/QR%20Code%20Generator%20/", path: "/rust/QR-Code-Generator/" },
    Page { source: "qr-reader", original: "/QR%20Code%20Reader/", path: "/rust/QR-Code-Reader/" },
    Page { source: "chat", original: "/temporary%20chat/", path: "/rust/temporary-chat/" },
    Page { source: "movies", original: "/Movie-Memory/", path: "/rust/Movie-Memory/" },
    Page { source: "movies", original: "/Movie-Memory/add/", path: "/rust/Movie-Memory/add/" },
    Page { source: "movies", original: "/Movie-Memory/movie/", path: "/rust/Movie-Memory/movie/" },
    Page { source: "movies", original: "/Movie-Memory/posters/", path: "/rust/Movie-Memory/posters/" },
    Page { source: "movies", original: "/Movie-Memory/rewatch/", path: "/rust/Movie-Memory/rewatch/" },
    Page { source: "movies", original: "/Movie-Memory/review/", path: "/rust/Movie-Memory/review/" },
    Page { source: "movies", original: "/Movie-Memory/account/", path: "/rust/Movie-Memory/account/" },
    Page { source: "movie-profile", original: "/Movie-Memory/profile/", path: "/rust/Movie-Memory/profile/" },
    Page { source: "movie-dashboard", original: "/Movie-Memory/dashboard/", path: "/rust/Movie-Memory/dashboard/" },
    Page { source: "movie-game", original: "/Movie-Memory/game/", path: "/rust/Movie-Memory/game/" },
    Page { source: "movie-recommendations", original: "/Movie-Memory/recommendations/", path: "/rust/Movie-Memory/recommendations/" },
    Page { source: "movie-settings", original: "/Movie-Memory/settings/", path: "/rust/Movie-Memory/settings/" },
    Page { source: "movie-tutorial", original: "/Movie-Memory/tutorial/", path: "/rust/Movie-Memory/tutorial/" },
    Page { source: "movie-install", original: "/Movie-Memory/install/", path: "/rust/Movie-Memory/install/" },
    Page { source: "shortlinks", original: "/S/", path: "/rust/S/" },
];

/// Returns the Rust page for a link, or the link unchanged when that page has not been ported.
pub fn rust_href(href: &str) -> String {
    let split = href.find(['?', '#']).unwrap_or(href.len());
    let (path, rest) = href.split_at(split);
    match PAGES.iter().find(|page| page.original == path) {
        Some(page) => format!("{}{rest}", page.path),
        None => href.to_owned(),
    }
}

/// The reverse of [`rust_href`] for a path, so saved history means the same on both editions.
pub fn original_path(path: &str) -> &str {
    PAGES.iter().find(|page| page.path == path).map_or(path, |page| page.original)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ported_pages_stay_inside_rust() {
        assert_eq!(rust_href("/"), "/rust/");
        assert_eq!(rust_href("/#apps"), "/rust/#apps");
        assert_eq!(rust_href("/S/"), "/rust/S/");
        assert_eq!(rust_href("/QR%20Code%20Generator%20/#url=x"), "/rust/QR-Code-Generator/#url=x");
    }

    #[test]
    fn saved_history_uses_original_paths() {
        assert_eq!(original_path("/rust/S/"), "/S/");
        assert_eq!(original_path("/ACE/"), "/ACE/");
    }

    #[test]
    fn everything_else_opens_the_original() {
        for href in ["/ACE/", "/support/?type=privacy", "https://example.com/", "#main", "/rust/"] {
            assert_eq!(rust_href(href), href);
        }
    }
}
