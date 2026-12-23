//! What to watch next, from the ratings in the collection.
use super::*;
use serde::Deserialize;
use std::cell::{Cell, RefCell};
use taithai_core::{
    movie_picks::{Film, Pick, Source, add, score, taste},
    movies::{Movie, clip, title_key},
};
use wasm_bindgen_futures::spawn_local;

thread_local! {
    static ROUND: Cell<u32> = const { Cell::new(0) };
    /// Goes up with every search, so an earlier one cannot replace a later one.
    static TURN: Cell<u32> = const { Cell::new(0) };
    static GENRES: RefCell<Vec<tmdb::Genre>> = const { RefCell::new(Vec::new()) };
    /// The ratings the shown list is based on.
    static BASIS: RefCell<Option<String>> = const { RefCell::new(None) };
}

pub fn start() {
    store::start();
    store::watch(|| refresh(false));
    pages::corner("recommendationLoginBtn", "recommendationAccount", "recommendationAvatar", "recommendationUserName", |_| ());
    for id in ["refreshRecommendationsBtn", "retryRecommendationsBtn"] {
        click(id, || {
            ROUND.set(ROUND.get() + 1);
            refresh(true);
        });
    }
}
fn refresh(again: bool) {
    let basis = store::with(|movies| {
        let mut parts: Vec<String> = movies.iter().map(|movie| format!("{:?}{}{}", movie.tmdb_id, movie.title, movie.rating)).collect();
        parts.sort();
        format!("{}{}", prefs::thai(), parts.join("|"))
    });
    if BASIS.replace(Some(basis.clone())).is_some_and(|old| old == basis) && !again {
        return;
    }
    let turn = TURN.get().wrapping_add(1);
    TURN.set(turn);
    disable("refreshRecommendationsBtn", true);
    element("recommendationError").set_hidden(true);
    element("recommendationGrid").set_hidden(false);
    fill("recommendationGrid", &r#"<article class="recommendation-skeleton"></article>"#.repeat(4));
    write("recommendationSource", "กำลังคัดหนังชุดใหม่…");
    spawn_local(async move {
        let movies = store::with(<[Movie]>::to_vec);
        let found = recommend(&movies, ROUND.get()).await;
        if TURN.get() != turn {
            return;
        }
        disable("refreshRecommendationsBtn", false);
        match found {
            Some(found) => show(&found, movies.is_empty()),
            None => {
                BASIS.set(None);
                element("recommendationGrid").set_hidden(true);
                element("recommendationError").set_hidden(false);
                write("recommendationSource", "เชื่อมต่อ TMDB ไม่สำเร็จ");
            }
        }
    });
}

struct Found {
    picks: Vec<Pick>,
    taste: Vec<(u32, f64)>,
    rated: usize,
    personal: bool,
}
#[derive(Default, Deserialize)]
#[serde(default)]
struct Genres {
    genres: Vec<tmdb::Genre>,
}
async fn recommend(movies: &[Movie], round: u32) -> Option<Found> {
    let genres: Genres = tmdb::get("/genre/movie/list", &[]).await?;
    GENRES.set(genres.genres);

    let mut rated: Vec<&Movie> = movies.iter().filter(|movie| movie.rating > 0.0).collect();
    rated.sort_by(|a, b| b.rating.total_cmp(&a.rating).then(b.times().cmp(&a.times())));
    rated.truncate(8);
    let mut known: Vec<(&Movie, u32)> = Vec::new();
    let mut ratings = Vec::new();
    for movie in &rated {
        let Some(Some(id)) = tmdb::identify(movie.tmdb_id, &movie.title, &movie.release_date).await else { continue };
        let detail: Option<Genres> = tmdb::get(&format!("/movie/{id}"), &[]).await;
        known.push((movie, id));
        ratings.push((movie.rating, movie.times(), detail.unwrap_or_default().genres.iter().map(|genre| genre.id).collect()));
    }
    let mut taste = taste(&ratings);
    let favorites: Vec<_> = known.iter().filter(|(movie, _)| movie.rating >= 3.5).take(3).collect();
    let personal = !favorites.is_empty() && !taste.is_empty();

    let page = (round % 3 + 1).to_string();
    let mut picks = Vec::new();
    for (path, source) in [("/movie/now_playing", Source::New), ("/movie/popular", Source::Popular), ("/movie/upcoming", Source::Upcoming)] {
        let found: tmdb::Page = tmdb::get(path, &[("page", &page), ("region", "TH")]).await.unwrap_or_default();
        add(&mut picks, found.results, source, None);
    }
    if personal {
        for (movie, id) in favorites {
            let found: tmdb::Page = tmdb::get(&format!("/movie/{id}/recommendations"), &[("page", &page)]).await.unwrap_or_default();
            add(&mut picks, found.results, Source::Favorite, Some(&movie.title));
        }
        let genres = taste.iter().take(3).map(|genre| genre.0.to_string()).collect::<Vec<_>>().join("|");
        let search = [("sort_by", "popularity.desc"), ("include_adult", "false"), ("page", &page), ("vote_count.gte", "80"), ("with_genres", &genres)];
        let found: tmdb::Page = tmdb::get("/discover/movie", &search).await.unwrap_or_default();
        add(&mut picks, found.results, Source::Taste, None);
    }
    let titles: Vec<String> = movies.iter().map(|movie| title_key(&movie.title)).collect();
    picks.retain(|pick| {
        let id = pick.film.id;
        !known.iter().any(|movie| movie.1 == id) && !movies.iter().any(|movie| movie.tmdb_id == Some(id)) && !titles.contains(&title_key(&pick.film.title))
    });
    picks.sort_by(|a, b| score(b, &taste, personal, round).total_cmp(&score(a, &taste, personal, round)));
    picks.truncate(20);
    taste.truncate(4);
    (!picks.is_empty()).then_some(Found { picks, taste, rated: rated.len(), personal })
}

fn genre(id: u32) -> Option<String> {
    GENRES.with_borrow(|genres| genres.iter().find(|genre| genre.id == id).map(|genre| genre.name.clone()))
}
fn show(found: &Found, empty: bool) {
    let names: Vec<String> = found.taste.iter().filter_map(|(id, _)| genre(*id)).collect();
    element("tastePanel").set_hidden(!found.personal || names.is_empty());
    fill("tasteGenres", &names.iter().map(|name| format!(r#"<span class="taste-genre">{}</span>"#, esc(name))).collect::<String>());
    write("tasteExplanation", &format!("วิเคราะห์จาก {} เรื่องที่คุณให้คะแนน โดยให้น้ำหนักกับเรื่องที่ได้ 3.5 ดาวขึ้นไปมากที่สุด", found.rated));
    let place = if store::is_loaded() { "คอลเลกชันล่าสุดจากบัญชี" } else { "ข้อมูลในอุปกรณ์นี้" };
    let (heading, basis) = if found.personal {
        ("คัดมาให้จากรสนิยมของคุณ", "ปรับจากคะแนนของคุณ")
    } else {
        ("หนังน่าดูช่วงนี้", "หนังใหม่และหนังยอดนิยม")
    };
    write("recommendationHeading", heading);
    write("recommendationSource", &format!("{basis} · {place}"));
    toggle(&element("recommendationSummary"), "ready", true);
    let summary = if found.personal {
        format!("✓ ใช้คะแนน {} เรื่องเพื่อจัดคำแนะนำนี้", found.rated)
    } else if empty {
        "ยังไม่มีคอลเลกชัน จึงเริ่มจากหนังใหม่และหนังยอดนิยม".into()
    } else {
        "ยังไม่มีคะแนนเพียงพอ จึงแนะนำจากหนังใหม่และหนังยอดนิยม".into()
    };
    fill("recommendationSummary", &format!("<span>{summary}</span>"));
    fill("recommendationGrid", &found.picks.iter().enumerate().map(|(index, pick)| card(pick, index + 1, found, &names)).collect::<String>());
}
fn reason(pick: &Pick, found: &Found, names: &[String]) -> String {
    let has = |source| pick.sources.contains(&source);
    if found.personal
        && let Some(title) = &pick.because_of
    {
        return format!("เพราะคุณชอบ “{}”", clip(title, 100));
    }
    if found.personal && has(Source::Taste) {
        let liked = found.taste.iter().find(|genre| pick.film.genre_ids.contains(&genre.0)).and_then(|liked| genre(liked.0));
        return liked.map_or("ตรงกับรสนิยมการดูหนังของคุณ".into(), |name| format!("ตรงกับแนว {name} ที่คุณให้คะแนนดี"));
    }
    match (has(Source::New), has(Source::Upcoming), names.first()) {
        (true, ..) => "หนังใหม่ที่กำลังเข้าฉาย".into(),
        (_, true, _) => "หนังที่กำลังจะเข้าฉาย".into(),
        (.., Some(name)) if found.personal => format!("ใกล้เคียงกับแนว {name}"),
        _ => "เรื่องน่าสนใจที่กำลังได้รับความนิยม".into(),
    }
}
fn card(pick: &Pick, rank: usize, found: &Found, names: &[String]) -> String {
    let film: &Film = &pick.film;
    let title = esc(&film.title);
    let poster = tmdb::poster(&film.poster_path);
    let poster = if poster.is_empty() { r#"<span class="recommendation-poster-placeholder">🎬</span>"#.into() } else { picture(&poster, &film.title) };
    let genres: String =
        film.genre_ids.iter().filter_map(|id| genre(*id)).take(2).map(|name| format!(r#"<span class="recommendation-genre">{}</span>"#, esc(&name))).collect();
    let vote = if film.vote_average > 0.0 { format!("{:.1}", film.vote_average) } else { "—".into() };
    format!(
        r#"<article class="recommendation-card"><a class="recommendation-poster" href="https://www.themoviedb.org/movie/{id}" target="_blank" rel="noopener noreferrer" aria-label="ดูข้อมูล {title} บน TMDB">{poster}<span class="recommendation-rank">#{rank}</span></a>
<div class="recommendation-copy"><small class="recommendation-reason">{reason}</small><h3>{title}</h3><div class="recommendation-meta"><strong>{year}</strong><span>★ {vote}</span></div><div class="recommendation-genres">{genres}</div>
<div class="recommendation-actions"><a class="primary" href="{HOME}add/?tmdb={id}">＋ บันทึกหลังดู</a><a href="https://www.themoviedb.org/movie/{id}" target="_blank" rel="noopener noreferrer" aria-label="รายละเอียดบน TMDB">↗</a></div></div></article>"#,
        id = film.id,
        reason = esc(&reason(pick, found, names)),
        year = esc(film.release_date.get(..4).unwrap_or("—")),
    )
}
