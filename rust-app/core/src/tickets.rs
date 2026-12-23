//! Finds which film a photographed ticket is for. Cinemas shorten titles and the reader makes mistakes,
//! so nothing is chosen unless one film is clearly the best match.
use crate::movies::{clip, is_date, is_word};
use serde::Deserialize;

const FORMAT_WORDS: [&str; 23] = [
    "2d", "3d", "4dx", "mx4d", "imax", "screenx", "laser", "digital", "atmos", "eng", "english", "en", "thai", "th", "sub",
    "subtitle", "dub", "soundtrack", "พากย์ไทย", "ซับไทย", "บรรยายไทย", "พากย์", "ซับ",
];
const FILLER: [&str; 5] = ["a", "an", "the", "movie", "film"];
const NUMBERS: [&[&str]; 4] = [
    &["one", "first", "p1", "pt1", "part1"],
    &["two", "second", "ii", "p2", "pt2", "part2"],
    &["three", "third", "iii", "p3", "pt3", "part3"],
    &["four", "fourth", "iv", "p4", "pt4", "part4"],
];

/// What the ticket reader found.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Ticket {
    pub is_movie_ticket: bool,
    pub title: String,
    pub original_title: String,
    pub title_candidates: Vec<String>,
    pub watch_date: String,
    pub showtime: String,
    pub cinema: String,
    pub screen: String,
    pub seat: String,
}

/// A film from the catalogue.
#[derive(Clone, Debug, Default)]
pub struct Candidate {
    pub id: u32,
    pub titles: Vec<String>,
    pub release_date: String,
    pub popularity: f64,
    /// Position in the search results.
    pub rank: usize,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Score {
    pub title: f64,
    pub total: f64,
}

/// Lower case words separated by single spaces.
pub fn normalize(title: &str) -> String {
    let title = clip(title, 140).to_lowercase().replace('&', " and ").replace(['’', '\''], "");
    let spaced: String = title.chars().map(|c| if is_word(c) { c } else { ' ' }).collect();
    spaced.split_whitespace().collect::<Vec<_>>().join(" ")
}
fn compact(title: &str) -> Vec<char> {
    normalize(title).chars().filter(|c| *c != ' ').collect()
}
fn words(title: &str) -> Vec<String> {
    let number = |word: &str| NUMBERS.iter().position(|names| names.contains(&word)).map(|n| (n + 1).to_string());
    let normal = normalize(title);
    normal.split(' ').map(|word| number(word).unwrap_or_else(|| word.to_owned())).filter(|word| !word.is_empty() && !FILLER.contains(&word.as_str())).collect()
}

fn is_dimension(word: &str) -> bool {
    word.strip_suffix('d').is_some_and(|digits| !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()))
}
fn is_room(word: &str) -> bool {
    ["screen", "cinema", "โรง"].iter().any(|room| word.strip_prefix(room).is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())))
}
/// Removes "(IMAX EN)", "cinema8" and similar from a title.
pub fn undecorated(title: &str) -> String {
    let title = clip(title, 140);
    let mut plain = String::new();
    let mut rest = title.as_str();
    while let Some(open) = rest.find(['[', '(']) {
        plain.push_str(&rest[..open]);
        let group = &rest[open + 1..];
        let Some(close) = group.find([']', ')']) else {
            rest = &rest[open..];
            break;
        };
        let inner = normalize(&group[..close]);
        let decoration = !inner.is_empty() && inner.split(' ').all(|word| FORMAT_WORDS.contains(&word) || is_dimension(word));
        plain.push(' ');
        if !decoration {
            plain.push_str(&group[..close]);
            plain.push(' ');
        }
        rest = &group[close + 1..];
    }
    plain.push_str(rest);
    normalize(&plain).split(' ').filter(|word| !FORMAT_WORDS.contains(word) && !is_room(word)).collect::<Vec<_>>().join(" ")
}
/// Undoes common reading mistakes: "tw0" is "two" and "p1" is "part one".
pub fn repaired(title: &str) -> String {
    let repair = |word: &str| {
        for (names, number) in NUMBERS.iter().zip(["one", "two", "three", "four"]) {
            if names[names.len() - 3..].contains(&word) {
                return format!("part {number}");
            }
        }
        let mixed = word.bytes().any(|b| b.is_ascii_lowercase()) && word.bytes().any(|b| b.is_ascii_digit());
        if mixed { word.replace('0', "o") } else { word.to_owned() }
    };
    undecorated(title).split(' ').map(repair).collect::<Vec<_>>().join(" ")
}

fn push_new(list: &mut Vec<String>, title: &str) {
    let title = clip(title, 140);
    let key = normalize(&title);
    if !key.is_empty() && list.iter().all(|other| normalize(other) != key) {
        list.push(title);
    }
}
impl Ticket {
    pub fn best_title(&self) -> &str {
        if self.title.is_empty() { &self.original_title } else { &self.title }
    }
    fn titles(&self) -> Vec<String> {
        let raw = || [&self.title, &self.original_title].into_iter().chain(&self.title_candidates);
        let mut titles = Vec::new();
        raw().for_each(|title| push_new(&mut titles, title));
        for title in raw() {
            push_new(&mut titles, &undecorated(title));
            push_new(&mut titles, &repaired(title));
        }
        titles.truncate(12);
        titles
    }
    /// What to look up in the catalogue, most exact first.
    pub fn queries(&self) -> Vec<String> {
        let titles = self.titles();
        let mut queries = titles.clone();
        for title in &titles {
            for divider in [" | ", " / ", " • ", " · ", " -- "] {
                for part in title.split(divider).map(undecorated).filter(|part| compact(part).len() >= 4) {
                    push_new(&mut queries, &part);
                }
            }
            let repaired = repaired(title);
            let words: Vec<&str> = repaired.split(' ').filter(|word| !word.is_empty()).collect();
            if words.len() >= 3 && words[0].chars().count() <= 2 {
                push_new(&mut queries, &words[1..].join(" "));
            }
            let telling: Vec<&str> =
                words.iter().copied().filter(|word| word.chars().count() >= 3 && !["part", "one", "two", "three", "four"].contains(word)).collect();
            if telling.len() >= 2 && telling.len() < words.len() {
                push_new(&mut queries, &telling.join(" "));
            }
        }
        queries.truncate(8);
        queries
    }
    /// "โรง 8 · ที่นั่ง G12 · รอบ 19:30"
    pub fn seat_line(&self) -> String {
        let without = |text: &str, labels: &[&str]| {
            let text = text.trim();
            let label = labels.iter().find(|label| text.get(..label.len()).is_some_and(|start| start.eq_ignore_ascii_case(label)));
            text[label.map_or(0, |label| label.len())..].trim_start().to_owned()
        };
        let parts = [
            ("โรง", without(&self.screen, &["โรง", "cinema", "screen", "theatre"])),
            ("ที่นั่ง", without(&self.seat, &["ที่นั่ง", "seat"])),
            ("รอบ", self.showtime.trim().to_owned()),
        ];
        let line: Vec<_> = parts.into_iter().filter(|part| !part.1.is_empty()).map(|(label, text)| format!("{label} {text}")).collect();
        // The account keeps 40 characters of a seat.
        clip(&line.join(" · "), 40)
    }
}

fn similarity(a: &[char], b: &[char]) -> f64 {
    let (a, b) = (&a[..a.len().min(90)], &b[..b.len().min(90)]);
    let mut previous: Vec<usize> = (0..=b.len()).collect();
    for (row, left) in a.iter().enumerate() {
        let mut current = vec![row + 1];
        for (column, right) in b.iter().enumerate() {
            let change = previous[column] + usize::from(left != right);
            current.push(change.min(previous[column + 1] + 1).min(current[column] + 1));
        }
        previous = current;
    }
    1.0 - previous[b.len()] as f64 / a.len().max(b.len()) as f64
}

/// 150 for the same title, 0 for unrelated ones.
pub fn compare(wanted: &str, available: &str) -> f64 {
    let (a, b) = (compact(wanted), compact(available));
    if a.is_empty() || b.is_empty() {
        return 0.0;
    }
    if normalize(wanted) == normalize(available) {
        return 150.0;
    }
    if a == b {
        return 146.0;
    }
    let (short, long) = if a.len() <= b.len() { (&a, &b) } else { (&b, &a) };
    let ratio = short.len() as f64 / long.len() as f64;
    if short.len() >= 5 && ratio >= 0.6 && long.starts_with(short) {
        return 116.0;
    }
    if short.len() >= 7 && ratio >= 0.65 && long.windows(short.len()).any(|part| part == short.as_slice()) {
        return 104.0;
    }
    let near = match similarity(&a, &b) {
        s if short.len() >= 5 && s >= 0.9 => 114.0,
        s if short.len() >= 5 && s >= 0.82 => 96.0,
        s if short.len() >= 6 && s >= 0.74 => 82.0,
        _ => 0.0,
    };
    let (wanted, available) = (words(wanted), words(available));
    let mut common: Vec<_> = wanted.iter().filter(|word| available.contains(word)).collect();
    common.sort();
    common.dedup();
    let cover = |total: usize| common.len() as f64 / total.max(1) as f64;
    let shared = if common.len() >= 2 && cover(wanted.len()) >= 0.5 {
        70.0 + cover(wanted.len()) * 22.0 + cover(available.len()) * 10.0
    } else if common.len() == 1 && wanted.len() == 1 && available.len() == 1 {
        72.0
    } else {
        0.0
    };
    f64::max(near, shared).round()
}

/// Days since 1970 (Howard Hinnant's method).
fn day_number(date: &str) -> Option<i64> {
    let part = |range: std::ops::Range<usize>| date.get(range)?.parse::<i64>().ok();
    let (year, month, day) = is_date(date).then(|| Some((part(0..4)?, part(5..7)?, part(8..10)?)))??;
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let of_era = year - era * 400;
    let of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    Some(era * 146_097 + of_era * 365 + of_era / 4 - of_era / 100 + of_year - 719_468)
}

pub fn score(film: &Candidate, ticket: &Ticket) -> Score {
    let wanted = ticket.titles();
    let title = film.titles.iter().flat_map(|title| wanted.iter().map(move |wanted| compare(wanted, title))).fold(0.0, f64::max);
    let popular = if title >= 60.0 { (film.popularity.max(1.0).log10() * 2.5).min(7.0) } else { 0.0 };
    let release = match day_number(&film.release_date).zip(day_number(&ticket.watch_date)).map(|(release, watch)| watch - release) {
        // Not out yet when the ticket was used.
        Some(days) if days < -45 => -38.0,
        Some(days) if days <= 550 => 6.0,
        _ => 0.0,
    };
    let total = title + 10_usize.saturating_sub(film.rank) as f64 + popular + release;
    Score { title, total: (total * 10.0).round() / 10.0 }
}

/// Best first.
pub fn rank<'a>(films: &'a [Candidate], ticket: &Ticket) -> Vec<(&'a Candidate, Score)> {
    let mut ranked: Vec<_> = films.iter().map(|film| (film, score(film, ticket))).collect();
    ranked.sort_by(|(a, x), (b, y)| y.total.total_cmp(&x.total).then(y.title.total_cmp(&x.title)).then(b.popularity.total_cmp(&a.popularity)));
    ranked
}

/// The film on the ticket, or None when it is not certain.
pub fn choose<'a>(films: &'a [Candidate], ticket: &Ticket) -> Option<(&'a Candidate, Score)> {
    let ranked = rank(films, ticket);
    let (film, best) = *ranked.first()?;
    if best.title < 72.0 || best.total < 88.0 {
        return None;
    }
    let rival = ranked.iter().find(|(other, _)| other.id != film.id).map(|(_, score)| score);
    let unsure = rival.is_some_and(|rival| best.title < 140.0 && rival.title >= 72.0 && best.total - rival.total < 11.0);
    (!unsure).then_some((film, best))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn film(id: u32, titles: &[&str], date: &str, popularity: f64, rank: usize) -> Candidate {
        Candidate { id, titles: titles.iter().map(|title| title.to_string()).collect(), release_date: date.into(), popularity, rank }
    }
    fn ticket(title: &str, date: &str) -> Ticket {
        Ticket { title: title.into(), watch_date: date.into(), ..Ticket::default() }
    }
    fn chosen(films: &[Candidate], ticket: &Ticket) -> Option<u32> {
        choose(films, ticket).map(|(film, _)| film.id)
    }

    // The cases of the original's scripts/test-ticket-scanner.mjs.
    #[test]
    fn misread_title() {
        let dune = ticket("DUNE: PART TW0 (IMAX EN)", "2024-03-02");
        assert_eq!(dune.queries(), ["DUNE: PART TW0 (IMAX EN)", "dune part tw0", "dune part two"]);
        let films = [film(10, &["Dune: Part Two"], "2024-02-27", 120.0, 0), film(11, &["Dune"], "2021-09-15", 100.0, 1)];
        assert_eq!(chosen(&films, &dune), Some(10));
    }

    #[test]
    fn shortened_title() {
        let mut mission = ticket("MI DEAD RECKONING P1", "2023-07-20");
        let queries = mission.queries();
        assert!(queries.iter().any(|q| q == "mi dead reckoning part one") && queries.iter().any(|q| q == "dead reckoning part one"));
        mission.title_candidates = vec!["Mission: Impossible - Dead Reckoning Part One".into()];
        let films = [
            film(15, &["มิชชั่น:อิมพอสซิเบิ้ล ล่าพิกัดมรณะ ตอนที่หนึ่ง", "Mission: Impossible - Dead Reckoning Part One"], "2023-07-08", 80.0, 0),
            film(16, &["Dead Reckoning"], "1947-01-23", 10.0, 1),
        ];
        assert_eq!(chosen(&films, &mission), Some(15));
    }

    #[test]
    fn other_names_and_dates() {
        let films = [film(20, &["Edge of Tomorrow", "All You Need Is Kill"], "2014-05-27", 60.0, 0)];
        assert_eq!(chosen(&films, &ticket("ALL YOU NEED IS KILL", "2026-07-20")), Some(20));
        let films = [film(40, &["The House"], "2023-01-01", 20.0, 1), film(41, &["The House"], "2027-01-01", 100.0, 0)];
        assert_eq!(chosen(&films, &ticket("THE HOUSE", "2023-02-01")), Some(40));
    }

    #[test]
    fn does_not_guess() {
        let films = [film(30, &["Dune: Part One"], "2021-09-15", 50.0, 0), film(31, &["Dune: Part Two"], "2024-02-27", 50.0, 1)];
        assert_eq!(chosen(&films, &ticket("DUNE PART", "2026-07-20")), None);
        assert_eq!(chosen(&films, &ticket("หลานม่า", "2026-07-20")), None);
        assert_eq!(chosen(&[], &ticket("Dune", "")), None);
    }

    #[test]
    fn thai_titles() {
        let films = [film(1, &["หลานม่า", "How to Make Millions Before Grandma Dies"], "2024-04-04", 30.0, 0), film(2, &["หลานรัก"], "2020-01-01", 1.0, 1)];
        assert_eq!(chosen(&films, &ticket("หลานม่า (พากย์ไทย)", "2024-04-10")), Some(1));
    }

    #[test]
    fn seats_and_days() {
        let seat = Ticket { screen: "Cinema 8".into(), seat: "SEAT G12".into(), showtime: "19:30".into(), ..Ticket::default() };
        assert_eq!(seat.seat_line(), "โรง 8 · ที่นั่ง G12 · รอบ 19:30");
        assert_eq!((day_number("1970-01-01"), day_number("2024-03-01"), day_number("x")), (Some(0), Some(19_783), None));
        // Unfinished brackets and mixed alphabets must not crash.
        for title in ["((", "[(IMAX", "ก(", "😀0a", ")("] {
            ticket(title, "").queries();
        }
    }
}
