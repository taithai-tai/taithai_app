//! Which films to recommend from the ratings someone gave.
use serde::Deserialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    Favorite,
    Taste,
    New,
    Popular,
    Upcoming,
}

/// A film as the catalogue lists it.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default)]
pub struct Film {
    pub id: u32,
    #[serde(deserialize_with = "or_default")]
    pub title: String,
    #[serde(deserialize_with = "or_default")]
    pub original_title: String,
    #[serde(deserialize_with = "or_default")]
    pub release_date: String,
    #[serde(deserialize_with = "or_default")]
    pub poster_path: String,
    #[serde(deserialize_with = "or_default")]
    pub genre_ids: Vec<u32>,
    #[serde(deserialize_with = "or_default")]
    pub vote_average: f64,
    #[serde(deserialize_with = "or_default")]
    pub vote_count: f64,
    #[serde(deserialize_with = "or_default")]
    pub popularity: f64,
}
/// The catalogue sends null for what it does not know.
pub fn or_default<'de, D: serde::Deserializer<'de>, T: Default + Deserialize<'de>>(input: D) -> Result<T, D::Error> {
    Ok(Option::deserialize(input)?.unwrap_or_default())
}

#[derive(Clone, Debug)]
pub struct Pick {
    pub film: Film,
    pub sources: Vec<Source>,
    /// A film they liked that led to this one.
    pub because_of: Option<String>,
}
pub fn add(picks: &mut Vec<Pick>, films: Vec<Film>, source: Source, because_of: Option<&str>) {
    for film in films.into_iter().filter(|film| film.id > 0 && !film.title.is_empty()) {
        let index = picks.iter().position(|pick| pick.film.id == film.id).unwrap_or_else(|| {
            picks.push(Pick { film, sources: Vec::new(), because_of: None });
            picks.len() - 1
        });
        let pick = &mut picks[index];
        pick.sources.push(source);
        if pick.because_of.is_none() {
            pick.because_of = because_of.map(str::to_owned);
        }
    }
}

/// How much each genre is liked, best first. Each entry is a rating, how often it was seen, and its genres.
pub fn taste(rated: &[(f64, usize, Vec<u32>)]) -> Vec<(u32, f64)> {
    let mut genres: Vec<(u32, f64)> = Vec::new();
    for (rating, times, ids) in rated {
        let liked = if *rating >= 3.5 { 0.8 + (rating - 3.5) * 1.4 } else { (rating - 3.0) * 0.45 };
        let points = liked * (1.0 + times.saturating_sub(1).min(3) as f64 * 0.12);
        for id in ids {
            match genres.iter_mut().find(|genre| genre.0 == *id) {
                Some(genre) => genre.1 += points,
                None => genres.push((*id, points)),
            }
        }
    }
    genres.retain(|genre| genre.1 > 0.0);
    genres.sort_by(|a, b| b.1.total_cmp(&a.1));
    genres
}

/// Between 0 and 1. The same film gets another number in each round, so a new round looks different.
fn shuffle(id: u32, round: u32) -> f64 {
    let value = ((f64::from(id) + 17.0) * (f64::from(round) + 3.0) * 12.9898).sin() * 43_758.545_3;
    value - value.floor()
}

pub fn score(pick: &Pick, taste: &[(u32, f64)], personal: bool, round: u32) -> f64 {
    let film = &pick.film;
    let votes = film.vote_count.max(1.0).log10();
    let popular = film.popularity.max(0.0).ln_1p();
    if !personal {
        return (film.vote_average * 2.6).min(26.0) + (votes * 2.8).min(10.0) + (popular * 2.0).min(14.0) + shuffle(film.id, round) * 18.0;
    }
    let genres: f64 = taste.iter().filter(|genre| film.genre_ids.contains(&genre.0)).map(|genre| genre.1).sum();
    let from = [(Source::Favorite, 28.0), (Source::Taste, 18.0), (Source::New, 8.0)];
    let source = from.iter().find(|(source, _)| pick.sources.contains(source)).map_or(3.0, |from| from.1);
    source + genres * 4.4 + (film.vote_average * 2.4).min(24.0) + (votes * 2.4).min(9.0) + (popular * 1.6).min(10.0) + shuffle(film.id, round) * 4.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn liked_genres_lead() {
        let taste = taste(&[(5.0, 2, vec![1, 2]), (4.0, 1, vec![2]), (1.0, 1, vec![3])]);
        assert_eq!(taste.iter().map(|genre| genre.0).collect::<Vec<_>>(), [2, 1]);
        let pick = |genre| Pick { film: Film { id: 5, genre_ids: vec![genre], ..Film::default() }, sources: vec![Source::New], because_of: None };
        assert!(score(&pick(2), &taste, true, 0) > score(&pick(3), &taste, true, 0));
        assert_ne!(score(&pick(2), &taste, false, 0), score(&pick(2), &taste, false, 1));
    }

    #[test]
    fn same_film_is_listed_once() {
        let films: Vec<Film> = serde_json::from_str(r#"[{"id":1,"title":"A","poster_path":null},{"id":0,"title":"x"},{"id":2,"title":null}]"#).unwrap();
        let mut picks = Vec::new();
        add(&mut picks, films.clone(), Source::New, None);
        add(&mut picks, films, Source::Favorite, Some("B"));
        assert_eq!(picks.len(), 1);
        assert_eq!((picks[0].sources.len(), picks[0].because_of.as_deref()), (2, Some("B")));
    }
}
