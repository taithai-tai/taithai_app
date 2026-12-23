//! Movie Memory's collection: the saved shape, clean-up of older data, filters and account syncing.
//!
//! The JSON is shared with the original site, in the browser and in the account, so its field names must not change.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::cmp::Ordering;

/// The account keeps at most this many movies. Saving more would silently drop the rest.
pub const ACCOUNT_LIMIT: usize = 300;
pub const CINEMA: &str = "โรงภาพยนตร์";
pub const FORMATS: [&str; 5] = [CINEMA, "Streaming", "แผ่น / Digital", "เทศกาลหนัง", "อื่น ๆ"];
/// A ticket picture stored in the account whose temporary address could not be fetched.
const STORED_TICKET: &str = "taithai-ticket:";

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Viewing {
    pub id: String,
    pub watch_date: String,
    pub format: String,
    pub cinema: String,
    pub seat: String,
    pub companion: String,
    pub memory: String,
    pub ticket_img: String,
    pub created_at: String,
}

/// The viewing fields repeat the latest viewing, because older versions had only those.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Movie {
    pub id: String,
    pub tmdb_id: Option<u32>,
    pub title: String,
    pub watch_date: String,
    pub release_date: String,
    pub format: String,
    pub cinema: String,
    pub seat: String,
    pub companion: String,
    #[serde(serialize_with = "short_number")]
    pub rating: f64,
    pub note: String,
    pub poster_img: String,
    pub ticket_img: String,
    pub viewings: Vec<Viewing>,
    pub updated_at: String,
}

/// Writes 4 instead of 4.0, like the original.
fn short_number<S: serde::Serializer>(value: &f64, out: S) -> Result<S::Ok, S::Error> {
    if value.fract() == 0.0 { out.serialize_i64(*value as i64) } else { out.serialize_f64(*value) }
}

/// Today's date and a unique number, passed in because this crate has no clock.
#[derive(Clone, Debug)]
pub struct Now {
    pub today: String,
    pub stamp: u64,
}

pub fn clip(text: &str, length: usize) -> String {
    // Lengths follow JavaScript, which counts UTF-16 units.
    let mut used = 0;
    text.trim().chars().take_while(|c| { used += c.len_utf16(); used <= length }).collect()
}
fn text(value: &Value, key: &str, length: usize) -> String {
    clip(value[key].as_str().unwrap_or_default(), length)
}
pub fn is_date(date: &str) -> bool {
    date.len() == 10 && date.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() })
}
fn date(value: &Value, key: &str) -> Option<String> {
    value[key].as_str().filter(|date| is_date(date)).map(str::to_owned)
}
fn viewing_format(value: &Value) -> Option<String> {
    value["format"].as_str().filter(|format| FORMATS.contains(format)).map(str::to_owned)
}
pub fn half_stars(rating: f64) -> f64 {
    if rating.is_nan() { 0.0 } else { ((rating * 2.0).round() / 2.0).clamp(0.0, 5.0) }
}
fn number(value: &Value) -> f64 {
    value.as_f64().or_else(|| value.as_str()?.trim().parse().ok()).unwrap_or(0.0)
}
pub fn is_embedded(image: &str) -> bool {
    ["data:image/jpeg;base64,", "data:image/png;base64,", "data:image/webp;base64,"]
        .iter()
        .any(|kind| image.get(..kind.len()).is_some_and(|start| start.eq_ignore_ascii_case(kind)))
}
fn is_web(image: &str) -> bool {
    image.get(..8).is_some_and(|start| start.eq_ignore_ascii_case("https://"))
}
fn image(value: &Value, key: &str) -> String {
    let image = value[key].as_str().unwrap_or_default().trim();
    // Cutting an image short would break it, so an oversized one is dropped like the original does on display.
    if image.len() <= 1_500_000 && (is_web(image) || is_embedded(image) || image.starts_with(STORED_TICKET)) {
        image.to_owned()
    } else {
        String::new()
    }
}
/// The address to show, or an empty text when there is nothing the browser can load.
pub fn visible(image: &str) -> &str {
    if image.starts_with(STORED_TICKET) { "" } else { image }
}
fn id(value: &Value) -> Option<String> {
    let id = text(value, "id", 80);
    (!id.is_empty() && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')).then_some(id)
}

impl Viewing {
    /// `movie` supplies what a viewing saved by an older version lacks.
    fn read(value: &Value, movie: &Value, index: usize, now: &Now) -> Self {
        let either = |key, length| if value[key].is_null() { text(movie, key, length) } else { text(value, key, length) };
        Self {
            id: id(value).unwrap_or_else(|| format!("v_{}_{index}", now.stamp)),
            watch_date: date(value, "watchDate").or_else(|| date(movie, "watchDate")).unwrap_or_else(|| now.today.clone()),
            format: viewing_format(value).or_else(|| viewing_format(movie)).unwrap_or_else(|| CINEMA.into()),
            cinema: either("cinema", 80),
            seat: either("seat", 40),
            companion: either("companion", 80),
            memory: text(value, "memory", 800),
            ticket_img: image(value, "ticketImg"),
            created_at: text(value, "createdAt", 40),
        }
    }
    fn order(&self) -> (&str, &str, &str) {
        (&self.watch_date, &self.created_at, &self.id)
    }
}
impl Movie {
    fn read(value: &Value, index: usize, now: &Now) -> Self {
        let id = id(value).unwrap_or_else(|| format!("m_{}_{index}", now.stamp));
        let saved = value["viewings"].as_array().filter(|viewings| !viewings.is_empty());
        let mut viewings: Vec<Viewing> = match saved {
            Some(viewings) => viewings.iter().enumerate().map(|(index, viewing)| Viewing::read(viewing, value, index, now)).collect(),
            None => vec![Viewing {
                id: format!("v_legacy_{id}"),
                created_at: text(value, "updatedAt", 40),
                memory: String::new(),
                ..Viewing::read(value, value, 0, now)
            }],
        };
        // The movie's own ticket belongs to its latest viewing. The original copies it to every viewing without one.
        let ticket = image(value, "ticketImg");
        if !ticket.is_empty() && viewings.iter().all(|viewing| viewing.ticket_img.is_empty())
            && let Some(latest) = viewings.iter_mut().max_by(|a, b| a.order().cmp(&b.order()))
        {
            latest.ticket_img = ticket;
        }
        let tmdb = number(&value["tmdbId"]);
        let poster = image(value, "posterImg");
        let mut movie = Self {
            id,
            tmdb_id: (tmdb > 0.0 && tmdb.fract() == 0.0 && tmdb <= f64::from(u32::MAX)).then_some(tmdb as u32),
            title: Some(text(value, "title", 100)).filter(|title| !title.is_empty()).unwrap_or_else(|| "บันทึกความทรงจำภาพยนตร์".into()),
            release_date: date(value, "releaseDate").unwrap_or_default(),
            rating: half_stars(number(&value["rating"])),
            note: text(value, "note", 1000),
            poster_img: if poster.is_empty() { image(value, "image") } else { poster },
            updated_at: text(value, "updatedAt", 40),
            viewings,
            ..Self::default()
        };
        movie.refresh();
        movie
    }

    pub fn latest(&self) -> Option<&Viewing> {
        self.viewings.iter().max_by(|a, b| a.order().cmp(&b.order()))
    }
    /// Newest first.
    pub fn history(&self) -> Vec<&Viewing> {
        let mut viewings: Vec<_> = self.viewings.iter().collect();
        viewings.sort_by(|a, b| b.order().cmp(&a.order()));
        viewings
    }
    pub fn viewing(&self, id: &str) -> Option<&Viewing> {
        self.viewings.iter().find(|viewing| viewing.id == id)
    }
    /// Copies the latest viewing onto the movie. Call after changing viewings.
    pub fn refresh(&mut self) {
        if let Some(latest) = self.latest().cloned() {
            self.watch_date = latest.watch_date;
            self.format = latest.format;
            self.cinema = latest.cinema;
            self.seat = latest.seat;
            self.companion = latest.companion;
            self.ticket_img = latest.ticket_img;
        }
    }
    pub fn put_viewing(&mut self, viewing: Viewing) {
        match self.viewings.iter_mut().find(|other| other.id == viewing.id) {
            Some(other) => *other = viewing,
            None => self.viewings.push(viewing),
        }
        self.refresh();
    }
    pub fn times(&self) -> usize {
        self.viewings.len().max(1)
    }
    pub fn poster(&self) -> &str {
        visible(if self.poster_img.is_empty() { &self.ticket_img } else { &self.poster_img })
    }
    fn matches(&self, tmdb_id: Option<u32>, title: &str, release_date: &str) -> bool {
        if tmdb_id.is_some() && self.tmdb_id == tmdb_id {
            return true;
        }
        let year = |date: &str| date.get(..4).unwrap_or_default().to_owned();
        let title = title_key(title);
        let (ours, theirs) = (year(&self.release_date), year(release_date));
        !title.is_empty() && title_key(&self.title) == title && (ours.is_empty() || theirs.is_empty() || ours == theirs)
    }
}

pub fn read_collection(value: &Value, now: &Now) -> Vec<Movie> {
    let list = value.as_array().map(Vec::as_slice).unwrap_or_default();
    list.iter().enumerate().map(|(index, movie)| Movie::read(movie, index, now)).collect()
}
pub fn parse_collection(json: &str, now: &Now) -> Option<Vec<Movie>> {
    let value: Value = serde_json::from_str(json).ok()?;
    value.is_array().then(|| read_collection(&value, now))
}

/// Letters and digits, including the vowel and tone marks that tell Thai words apart.
pub fn is_word(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '\u{e31}' | '\u{e34}'..='\u{e3a}' | '\u{e47}'..='\u{e4e}')
}
pub fn title_key(title: &str) -> String {
    clip(title, 120).to_lowercase().chars().filter(|c| is_word(*c)).collect()
}
/// The saved movie that is the same film, other than `except`.
pub fn find_same<'a>(movies: &'a [Movie], tmdb_id: Option<u32>, title: &str, release_date: &str, except: &str) -> Option<&'a Movie> {
    movies.iter().filter(|movie| movie.id != except).find(|movie| movie.matches(tmdb_id, title, release_date))
}

pub fn stars(rating: f64) -> String {
    let rating = half_stars(rating);
    let half = rating.fract() != 0.0;
    format!("{}{}{}", "★".repeat(rating as usize), if half { "½" } else { "" }, "☆".repeat(5 - rating.ceil() as usize))
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Filter {
    pub search: String,
    pub year: String,
    pub format: String,
    pub sort: String,
}
impl Default for Filter {
    fn default() -> Self {
        Self { search: String::new(), year: "all".into(), format: "all".into(), sort: "newest".into() }
    }
}
impl Filter {
    /// Filters hidden behind the button on small screens.
    pub fn advanced(&self) -> usize {
        usize::from(self.year != "all") + usize::from(self.format != "all") + usize::from(self.sort != "newest")
    }
    pub fn active(&self) -> bool {
        !self.search.trim().is_empty() || self.advanced() > 0
    }

    /// `compare_titles` is the browser's language-aware comparison.
    pub fn apply<'a>(&self, movies: &'a [Movie], compare_titles: impl Fn(&str, &str) -> Ordering) -> Vec<&'a Movie> {
        let query = self.search.trim().to_lowercase();
        let mut list: Vec<&Movie> = movies
            .iter()
            .filter(|movie| {
                let mut words = vec![&movie.title, &movie.note];
                words.extend(movie.viewings.iter().flat_map(|v| [&v.cinema, &v.seat, &v.companion, &v.memory, &v.format]));
                (query.is_empty() || words.iter().any(|word| word.to_lowercase().contains(&query)))
                    && (self.year == "all" || movie.viewings.iter().any(|v| v.watch_date.starts_with(&self.year)))
                    && (self.format == "all" || movie.viewings.iter().any(|v| v.format == self.format))
            })
            .collect();
        let released = |a: &Movie, b: &Movie, newest: bool| match (a.release_date.is_empty(), b.release_date.is_empty()) {
            (false, false) if newest => b.release_date.cmp(&a.release_date),
            (false, false) => a.release_date.cmp(&b.release_date),
            // Movies without a date always come last.
            (a, b) => a.cmp(&b),
        };
        list.sort_by(|a, b| match self.sort.as_str() {
            "oldest" => a.watch_date.cmp(&b.watch_date),
            "release-newest" => released(a, b, true),
            "release-oldest" => released(a, b, false),
            "rating" => b.rating.total_cmp(&a.rating),
            "title" => compare_titles(&a.title, &b.title),
            _ => b.watch_date.cmp(&a.watch_date),
        });
        list
    }
}

/// Counts in order of size, then by name.
pub fn count_by<'a>(keys: impl Iterator<Item = &'a str>) -> Vec<(String, usize)> {
    let mut counts: Vec<(String, usize)> = Vec::new();
    for key in keys.filter(|key| !key.is_empty()) {
        match counts.iter_mut().find(|count| count.0 == key) {
            Some(count) => count.1 += 1,
            None => counts.push((key.to_owned(), 1)),
        }
    }
    counts.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| b.0.cmp(&a.0)));
    counts
}
pub fn average_rating(ratings: impl Iterator<Item = f64>) -> String {
    let rated: Vec<f64> = ratings.filter(|rating| *rating > 0.0).collect();
    if rated.is_empty() { "—".into() } else { format!("{:.1}", rated.iter().sum::<f64>() / rated.len() as f64) }
}

/// Changes whenever something worth uploading does. Temporary picture addresses are left out.
pub fn fingerprint(movies: &[Movie]) -> String {
    let short = |image: &str| {
        if is_web(image) {
            image.split('?').next().unwrap_or_default().to_owned()
        } else if is_embedded(image) {
            format!("local-image:{}:{}", image.len(), &image[image.len().saturating_sub(48)..])
        } else {
            image.to_owned()
        }
    };
    let mut movies = movies.to_vec();
    for movie in &mut movies {
        movie.ticket_img = short(&movie.ticket_img);
        movie.poster_img = short(&movie.poster_img);
        for viewing in &mut movie.viewings {
            viewing.ticket_img = short(&viewing.ticket_img);
        }
    }
    serde_json::to_string(&movies).unwrap_or_default()
}

/// The account's collection, keeping pictures that exist only in this browser.
pub fn with_local_pictures(mut account: Vec<Movie>, local: &[Movie]) -> Vec<Movie> {
    let keep = |target: &mut String, local: &str| {
        if visible(target).is_empty() && is_embedded(local) {
            local.clone_into(target);
        }
    };
    for movie in &mut account {
        let Some(local) = local.iter().find(|local| local.id == movie.id) else { continue };
        keep(&mut movie.poster_img, &local.poster_img);
        for viewing in &mut movie.viewings {
            if let Some(local) = local.viewing(&viewing.id) {
                keep(&mut viewing.ticket_img, &local.ticket_img);
            }
        }
        movie.refresh();
    }
    account
}

/// Everything known when someone signs in.
#[derive(Default)]
pub struct SignIn {
    /// None when the account has never saved movies.
    pub account: Option<Vec<Movie>>,
    /// This account's copy in this browser.
    pub copy: Vec<Movie>,
    /// What this browser shows now. Empty when it belongs to another account.
    pub shown: Vec<Movie>,
    /// The copy has changes that never reached the account.
    pub unsent: bool,
    /// What is shown has changes the account does not know about.
    pub changed: bool,
    /// Movies deleted here since the account was last updated.
    pub deleted: Vec<String>,
}
impl SignIn {
    /// The original lets one side replace the other, which can lose movies added on another device.
    /// Here both sides are kept, and the newer version wins where a movie is in both.
    pub fn collection(self) -> Vec<Movie> {
        let nothing_to_send = !self.unsent && !self.changed;
        let start = match self.account {
            Some(account) => with_local_pictures(account, &self.copy),
            None if nothing_to_send && self.copy.is_empty() => self.shown.clone(),
            None => self.copy.clone(),
        };
        let mut all = if self.unsent { together(start, self.copy) } else { start };
        if self.changed {
            all = together(all, self.shown);
        }
        all.retain(|movie| !self.deleted.contains(&movie.id));
        all
    }
}
fn together(first: Vec<Movie>, second: Vec<Movie>) -> Vec<Movie> {
    let mut all = with_local_pictures(first, &second);
    for movie in second {
        match all.iter_mut().find(|other| other.id == movie.id) {
            Some(other) if movie.updated_at > other.updated_at => *other = movie,
            Some(_) => {}
            None => all.push(movie),
        }
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn now() -> Now {
        Now { today: "2026-12-24".into(), stamp: 7 }
    }
    fn read(value: Value) -> Vec<Movie> {
        read_collection(&value, &now())
    }
    fn movie(id: &str, title: &str) -> Value {
        json!({ "id": id, "title": title, "viewings": [{ "id": "v1", "watchDate": "2026-01-01", "format": CINEMA }] })
    }
    const PICTURE: &str = "data:image/jpeg;base64,AAAA";

    #[test]
    fn oldest_format_becomes_one_viewing() {
        let movies = read(json!([{ "id": "a", "title": " Dune ", "watchDate": "2024-03-02", "seat": "G12", "rating": "4.3", "image": "https://x/p.jpg", "ticketImg": PICTURE }]));
        let dune = &movies[0];
        assert_eq!((dune.title.as_str(), dune.rating, dune.poster_img.as_str()), ("Dune", 4.5, "https://x/p.jpg"));
        assert_eq!(dune.viewings.len(), 1);
        assert_eq!((dune.viewings[0].id.as_str(), dune.viewings[0].seat.as_str()), ("v_legacy_a", "G12"));
        assert_eq!(dune.viewings[0].ticket_img, PICTURE);
    }

    #[test]
    fn saving_and_reading_again_changes_nothing() {
        let first = read(json!([movie("a", "One"), { "title": "ไม่มีรหัส", "rating": 9, "tmdbId": "12" }, 5, null]));
        assert_eq!(first.len(), 4);
        assert_eq!((first[1].id.as_str(), first[1].rating, first[1].tmdb_id), ("m_7_1", 5.0, Some(12)));
        let json = serde_json::to_string(&first).unwrap();
        assert!(json.contains(r#""tmdbId":12"#) && json.contains(r#""rating":5,"#) && json.contains(r#""watchDate""#));
        assert_eq!(parse_collection(&json, &now()).unwrap(), first);
        assert!(parse_collection("{}", &now()).is_none());
    }

    #[test]
    fn a_ticket_stays_with_its_own_viewing() {
        let movies = read(json!([{ "id": "a", "ticketImg": PICTURE, "viewings": [
            { "id": "old", "watchDate": "2020-01-01" }, { "id": "new", "watchDate": "2021-01-01", "ticketImg": PICTURE }] }]));
        assert_eq!(movies[0].viewing("old").unwrap().ticket_img, "");
        // Found only on the movie, it goes to the latest viewing.
        let movies = read(json!([{ "id": "a", "ticketImg": PICTURE, "viewings": [
            { "id": "new", "watchDate": "2021-01-01" }, { "id": "old", "watchDate": "2020-01-01" }] }]));
        assert_eq!(movies[0].viewing("new").unwrap().ticket_img, PICTURE);
        assert_eq!(movies[0].viewing("old").unwrap().ticket_img, "");
    }

    #[test]
    fn pictures_must_be_safe() {
        for bad in ["javascript:alert(1)", "http://x/a.jpg", "data:text/html;base64,AAAA", "data:image/svg+xml;base64,AAAA"] {
            assert_eq!(read(json!([{ "posterImg": bad }]))[0].poster_img, "", "{bad}");
        }
        let stored = &read(json!([{ "ticketImg": "taithai-ticket:u/m/v" }]))[0];
        assert_eq!((stored.ticket_img.as_str(), stored.poster()), ("taithai-ticket:u/m/v", ""));
    }

    #[test]
    fn same_film_is_found() {
        let movies = read(json!([{ "id": "a", "title": "หลานม่า", "releaseDate": "2024-04-04" }, { "id": "b", "title": "Dune: Part Two", "tmdbId": 9 }]));
        let find = |tmdb, title, date| find_same(&movies, tmdb, title, date, "").map(|movie| movie.id.as_str());
        assert_eq!(find(None, "หลานม่า!", ""), Some("a"));
        assert_eq!(find(None, "หลานม่า", "1999-01-01"), None);
        assert_eq!(find(None, "หลานมา", ""), None);
        assert_eq!(find(Some(9), "x", ""), Some("b"));
        assert_eq!(find(None, "!!", ""), None);
        assert!(find_same(&movies, Some(9), "", "", "b").is_none());
    }

    #[test]
    fn filters_and_order() {
        let movies = read(json!([
            { "id": "a", "title": "B", "rating": 3, "releaseDate": "2001-01-01", "viewings": [{ "id": "1", "watchDate": "2024-01-01", "cinema": "SF" }, { "id": "2", "watchDate": "2026-01-01", "format": "Streaming" }] },
            { "id": "b", "title": "A", "rating": 5, "viewings": [{ "id": "1", "watchDate": "2025-01-01" }] },
            { "id": "c", "title": "C", "releaseDate": "2009-01-01", "viewings": [{ "id": "1", "watchDate": "2023-01-01" }] }]));
        let ids = |change: fn(&mut Filter)| {
            let mut filter = Filter::default();
            change(&mut filter);
            filter.apply(&movies, |a, b| a.cmp(b)).iter().map(|movie| movie.id.as_str()).collect::<String>()
        };
        assert_eq!(ids(|_| ()), "abc");
        assert_eq!(ids(|f| f.sort = "oldest".into()), "cba");
        assert_eq!(ids(|f| f.sort = "release-newest".into()), "cab");
        assert_eq!(ids(|f| f.sort = "release-oldest".into()), "acb");
        assert_eq!(ids(|f| f.sort = "rating".into()), "bac");
        assert_eq!(ids(|f| f.sort = "title".into()), "bac");
        assert_eq!(ids(|f| f.year = "2024".into()), "a");
        assert_eq!(ids(|f| f.format = "Streaming".into()), "a");
        assert_eq!(ids(|f| f.search = " sf ".into()), "a");
        assert_eq!(stars(3.5), "★★★½☆");
        assert_eq!(stars(9.0), "★★★★★");
        assert_eq!(average_rating([4.0, 0.0, 5.0].into_iter()), "4.5");
    }

    #[test]
    fn sign_in_never_loses_movies() {
        let one = |title: &str| read(json!([movie(title, title)]));
        let titles = |sign_in: SignIn| sign_in.collection().iter().map(|movie| movie.title.as_str()).collect::<String>();
        let known = || SignIn { account: Some(one("A")), copy: one("C"), shown: one("B"), ..SignIn::default() };
        assert_eq!(titles(known()), "A");
        assert_eq!(titles(SignIn { unsent: true, ..known() }), "AC");
        assert_eq!(titles(SignIn { changed: true, ..known() }), "AB");
        assert_eq!(titles(SignIn { changed: true, unsent: true, deleted: vec!["A".into()], ..known() }), "CB");
        // First sign-in of an account without movies.
        assert_eq!(titles(SignIn { account: None, ..known() }), "C");
        assert_eq!(titles(SignIn { account: None, copy: Vec::new(), ..known() }), "B");
        assert_eq!(titles(SignIn { account: None, copy: Vec::new(), changed: true, ..known() }), "B");
        // Signing out empties the page. That is not a change to send.
        assert_eq!(titles(SignIn { shown: Vec::new(), changed: true, unsent: true, ..known() }), "AC");
    }

    #[test]
    fn newer_version_wins() {
        let version = |title: &str, time: &str| read(json!([{ "id": "a", "title": title, "updatedAt": time }]));
        assert_eq!(together(version("old", "2025"), version("new", "2026"))[0].title, "new");
        assert_eq!(together(version("new", "2026"), version("old", "2025"))[0].title, "new");
    }

    #[test]
    fn local_pictures_survive_a_refresh() {
        let with = |image: &str| read(json!([{ "id": "a", "viewings": [{ "id": "v", "watchDate": "2026-01-01", "ticketImg": image }] }]));
        assert_eq!(with_local_pictures(with(""), &with(PICTURE))[0].ticket_img, PICTURE);
        assert_eq!(with_local_pictures(with("taithai-ticket:x"), &with(PICTURE))[0].ticket_img, PICTURE);
        assert_eq!(with_local_pictures(with("https://x/a"), &with(PICTURE))[0].ticket_img, "https://x/a");
        assert_eq!(fingerprint(&with("https://x/a?token=1")), fingerprint(&with("https://x/a?token=2")));
        assert_ne!(fingerprint(&with("")), fingerprint(&with(PICTURE)));
    }

    #[test]
    fn counts() {
        assert_eq!(count_by(["a", "b", "", "b"].into_iter()), [("b".to_owned(), 2), ("a".to_owned(), 1)]);
        assert_eq!(clip(" กข😀ค ", 4), "กข😀");
    }
}
