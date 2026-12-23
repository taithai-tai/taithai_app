//! The smaller pages: dashboard, movie game, public profile and installing.
use super::*;
use crate::account::{self, User};
use serde_json::Value;
use std::cell::{Cell, RefCell};
use taithai_core::movies::{Movie, average_rating, count_by};
use wasm_bindgen_futures::spawn_local;

/// The account corner of pages that have only a sign-in button and a name.
pub fn corner(button: &'static str, badge: &'static str, avatar: &'static str, name: &'static str, changed: impl Fn(Option<&User>) + 'static) {
    click(button, move || {
        disable(button, true);
        spawn_local(async move {
            if account::open_sign_in().await.is_err() {
                let _ = window().location().assign("/account/");
            }
            disable(button, false);
        });
    });
    account::watch(move |user| {
        element(button).set_hidden(user.is_some());
        element(badge).set_hidden(user.is_none());
        if let Some(user) = &user {
            set_attr(&element(avatar), "src", &user.picture());
            write(name, user.label());
        }
        store::signed(user.as_ref());
        changed(user.as_ref());
    });
}

pub fn dashboard() {
    thread_local! {
        static NOTE: Cell<&'static str> = const { Cell::new("กำลังตรวจสอบบัญชีและข้อมูลล่าสุด…") };
    }
    fn note(text: &'static str) {
        NOTE.set(text);
        write("dashboardSyncNote", text);
    }
    store::start();
    store::watch(|| {
        store::with(show_statistics);
        if store::is_loaded() {
            NOTE.set("อัปเดตข้อมูลจากบัญชีของคุณแบบอัตโนมัติ");
        }
        write("dashboardSyncNote", NOTE.get());
    });
    corner("dashboardLoginBtn", "dashboardAccount", "dashboardAvatar", "dashboardUserName", |user| {
        note(match user {
            Some(_) if store::is_loaded() => "อัปเดตข้อมูลจากบัญชีของคุณแบบอัตโนมัติ",
            Some(_) => "กำลังโหลดคอลเลกชันล่าสุดจากบัญชี…",
            None => "แสดงข้อมูลที่บันทึกไว้ในอุปกรณ์นี้ · เข้าสู่ระบบเพื่อดูข้อมูลของบัญชี",
        });
    });
}
fn show_statistics(movies: &[Movie]) {
    let viewings = || movies.iter().flat_map(|movie| &movie.viewings);
    let years = count_by(viewings().filter_map(|viewing| viewing.watch_date.get(..4)));
    let formats = count_by(viewings().map(|viewing| viewing.format.as_str()));
    let this_year = js_sys::Date::new_0().get_full_year().to_string();
    write("dashMovieCount", &movies.len().to_string());
    write("dashWatchCount", &viewings().count().to_string());
    write("dashYearCount", &years.iter().find(|year| year.0 == this_year).map_or(0, |year| year.1).to_string());
    write("dashCurrentYear", &show_year(&this_year));
    write("dashAverage", &average_rating(movies.iter().map(|movie| movie.rating)));
    write("dashTopFormat", formats.first().map_or("—", |format| &format.0));
    let rows = |counts: &[(String, usize)], label: fn(&str) -> String| -> String {
        let most = counts.first().map_or(1, |count| count.1) as f64;
        counts
            .iter()
            .map(|(name, count)| {
                format!(
                    r#"<div class="breakdown-row"><span class="breakdown-label">{}</span><span class="breakdown-track"><i style="--bar-size:{}%"></i></span><strong class="breakdown-count">{count}</strong></div>"#,
                    esc(&label(name)),
                    (*count as f64 / most * 100.0).max(6.0)
                )
            })
            .collect()
    };
    fill("yearBreakdown", &rows(&years, show_year));
    fill("formatBreakdown", &rows(&formats, str::to_owned));
    element("dashboardStats").set_hidden(movies.is_empty());
    element("dashboardPanels").set_hidden(movies.is_empty());
    element("dashboardEmpty").set_hidden(!movies.is_empty());
    toggle(&element("dashboardSyncNote"), "ready", !movies.is_empty());
}

/// A knock-out tournament between saved movies.
#[derive(Default)]
struct Game {
    round: Vec<Movie>,
    winners: Vec<Movie>,
    number: usize,
    choices: usize,
    total: usize,
}
thread_local! {
    static GAME: RefCell<Game> = RefCell::default();
}
pub fn game() {
    store::start();
    store::watch(|| {
        let count = store::with(<[Movie]>::len);
        write("introCount", &if count > 0 { format!("มีหนัง {count} เรื่องพร้อมเข้าแข่งขัน") } else { "ยังไม่มีหนังในคอลเลกชัน".into() });
        element("startGameBtn").set_hidden(count < 2);
        element("addMovieLink").set_hidden(count >= 2);
    });
    account::watch(|user| store::signed(user.as_ref()));
    for id in ["startGameBtn", "restartBtn", "restartHeaderBtn"] {
        click(id, || {
            let movies = store::with(|movies| shuffled(movies.to_vec()));
            GAME.set(Game { total: movies.len(), round: movies, number: 1, ..Game::default() });
            element("restartHeaderBtn").set_hidden(false);
            view("battleView");
            next_pair();
        });
    }
    for (id, side) in [("leftChoice", 0), ("rightChoice", 1)] {
        click(id, move || {
            GAME.with_borrow_mut(|game| {
                if game.round.len() >= 2 {
                    let chosen = game.round.swap_remove(side);
                    // The other one of the pair is now first.
                    game.round.remove(0);
                    game.winners.push(chosen);
                    game.choices += 1;
                }
            });
            next_pair();
        });
    }
    click("shareStoryBtn", || {
        spawn_local(async {
            disable("shareStoryBtn", true);
            write("shareStoryBtn", "กำลังสร้างภาพ...");
            match share_winner().await {
                Some(true) => {}
                Some(false) => write("shareHelp", "บันทึกภาพแล้ว นำไปเพิ่มใน Instagram Story ได้เลย"),
                None => write("shareHelp", "สร้างภาพไม่สำเร็จ กรุณาลองใหม่อีกครั้ง"),
            }
            disable("shareStoryBtn", false);
            write("shareStoryBtn", "แชร์ลง IG Story");
        });
    });
}
fn view(shown: &str) {
    for id in ["introView", "battleView", "resultView"] {
        element(id).set_hidden(id != shown);
    }
}
fn shuffled(mut movies: Vec<Movie>) -> Vec<Movie> {
    for last in (1..movies.len()).rev() {
        movies.swap(last, (js_sys::Math::random() * (last + 1) as f64) as usize);
    }
    movies
}
fn show_movie(title: &str, poster: &str, movie: &Movie) {
    write(title, &movie.title);
    let image = element(poster);
    if movie.poster().is_empty() {
        let _ = image.remove_attribute("src");
    } else {
        set_attr(&image, "src", movie.poster());
    }
    style(&image, "display", if movie.poster().is_empty() { "none" } else { "block" });
}
fn next_pair() {
    GAME.with_borrow_mut(|game| {
        if game.round.len() == 1 {
            // Without an opponent, a movie goes on to the next round.
            game.winners.append(&mut game.round);
        }
        if game.round.is_empty() && game.winners.len() > 1 {
            game.round = shuffled(std::mem::take(&mut game.winners));
            game.number += 1;
        }
        let rounds = game.total.saturating_sub(1).max(1);
        style(&element("progressBar"), "width", &format!("{}%", game.choices * 100 / rounds));
        match (game.round.as_slice(), game.winners.first()) {
            ([left, right, ..], _) => {
                show_movie("leftTitle", "leftPoster", left);
                show_movie("rightTitle", "rightPoster", right);
                write("roundLabel", &format!("รอบที่ {}", game.number));
                write("progressLabel", &format!("เลือกแล้ว {} / {rounds}", game.choices));
            }
            (_, Some(winner)) => {
                show_movie("winnerTitle", "winnerPoster", winner);
                view("resultView");
            }
            _ => {}
        }
    });
}
async fn share_winner() -> Option<bool> {
    let winner = GAME.with_borrow(|game| game.winners.first().cloned())?;
    let image = story::load_picture(winner.poster()).await;
    let (canvas, context) = tickets::canvas(1080.0, 1920.0)?;
    let shade = |from: f64, colors: [(f32, &str); 3]| {
        let shade = context.create_linear_gradient(0.0, from, if from > 0.0 { 0.0 } else { 1080.0 }, 1920.0);
        for (at, color) in colors {
            let _ = shade.add_color_stop(at, color);
        }
        context.set_fill_style_canvas_gradient(&shade);
        context.fill_rect(0.0, 0.0, 1080.0, 1920.0);
    };
    shade(0.0, [(0.0, "#2d170d"), (0.55, "#0d0a08"), (1.0, "#160e09")]);
    if let Some(image) = &image {
        story::cover(&context, image, [0.0, 0.0, 1080.0, 1450.0], true).ok()?;
    }
    shade(600.0, [(0.0, "rgba(13,10,8,0)"), (0.55, "rgba(13,10,8,.78)"), (1.0, "#0d0a08")]);
    context.set_text_align("center");
    story::words(&context, "🏆  MY FAVORITE MOVIE", "700 34px", "#ffb547", 540.0, 1370.0);
    context.set_font("700 82px sans-serif");
    for (line, y) in wrap(&winner.title, |text| context.measure_text(text).is_ok_and(|size| size.width() <= 880.0)).iter().zip([1485.0, 1577.0, 1669.0]) {
        story::words(&context, line, "700 82px", "#f8f1e7", 540.0, y);
    }
    story::words(&context, "Movie Memory · taithai.app", "500 28px", "#a69788", 540.0, 1810.0);
    let blob = story::to_blob(&canvas).await?;
    story::offer(&blob, "movie-memory-story.png", &format!("หนังเรื่องโปรดของฉันคือ {}", winner.title), "", "").await
}
/// Breaks at spaces, or anywhere in a title without them.
fn wrap(text: &str, fits: impl Fn(&str) -> bool) -> Vec<String> {
    let pieces: Vec<String> = if text.contains(' ') {
        text.split_inclusive(' ').map(str::to_owned).collect()
    } else {
        // Thai vowel and tone marks stay with the letter before them.
        let mut letters: Vec<String> = Vec::new();
        for c in text.chars() {
            match letters.last_mut() {
                Some(last) if matches!(c, '\u{e31}' | '\u{e33}'..='\u{e3a}' | '\u{e47}'..='\u{e4e}') => last.push(c),
                _ => letters.push(c.into()),
            }
        }
        letters
    };
    let mut lines = vec![String::new()];
    for piece in pieces {
        let line = lines.last_mut().expect("never empty");
        if line.is_empty() || fits(&format!("{line}{}", piece.trim_end())) {
            line.push_str(&piece);
        } else {
            lines.push(piece);
        }
    }
    lines
}

/// `/profile/?uid=<account>` or `/profile/?username=<name>`.
pub fn profile() {
    for id in ["loginBtn", "guestLoginBtn"] {
        click(id, || {
            spawn_local(async {
                match account::open_sign_in().await {
                    Ok(true) => go(""),
                    Ok(false) => {}
                    Err(_) => drop(window().location().assign("/account/")),
                }
            });
        });
    }
    account::watch(|user| {
        element("loginBtn").set_hidden(user.is_some());
        element("guestInvite").set_hidden(user.is_some());
    });
    on(&element("content"), "click", |event| {
        if clicked(&event, "#retryProfileBtn").is_some() {
            fill("content", r#"<div class="loading">กำลังโหลดข้อมูลอีกครั้ง...</div>"#);
            spawn_local(show_profile());
        }
    });
    spawn_local(show_profile());
}
async fn show_profile() {
    let (uid, name) = (query("uid").unwrap_or_default(), query("username").unwrap_or_default());
    let answer = store::public_profile(&uid, &name).await;
    let missing = answer.as_ref().is_err_and(|error| {
        let message = js_sys::Reflect::get(error, &"message".into()).ok().and_then(|message| message.as_string());
        message.is_some_and(|message| message == "PROFILE_NOT_FOUND")
    });
    let Some(answer) = store::json(answer) else {
        let (title, copy) = if missing {
            ("ไม่พบโปรไฟล์นี้", "ไอดีอาจถูกเปลี่ยน หรือยังไม่ได้สร้างโปรไฟล์")
        } else {
            ("โหลดข้อมูลไม่สำเร็จ", "การเชื่อมต่อขัดข้องหรือใช้เวลานานเกินไป กรุณาลองใหม่อีกครั้ง")
        };
        return fill(
            "content",
            &format!(
                r#"<div class="error"><div class="icon">🎞️</div><h1>{title}</h1><p>{copy}</p><button class="button primary" id="retryProfileBtn">ลองโหลดอีกครั้ง</button> <a class="button secondary" href="{HOME}">กลับ</a></div>"#
            ),
        );
    };
    let person = &answer["profile"];
    let text = |value: &Value, key: &str| value[key].as_str().unwrap_or_default().to_owned();
    let username = text(person, "username");
    let label = Some(text(person, "displayName")).filter(|name| !name.is_empty()).unwrap_or_else(|| username.clone());
    let movies = answer["movies"].as_array().cloned().unwrap_or_default();
    let times = |movie: &Value| movie["watchCount"].as_u64().unwrap_or(1).max(1);
    let rating = |movie: &Value| movie["rating"].as_f64().unwrap_or(0.0);
    document().set_title(&format!("@{username} — Movie Memory"));
    let cards: String = movies
        .iter()
        .map(|movie| {
            let title = Some(text(movie, "title")).filter(|title| !title.is_empty()).unwrap_or_else(|| "ไม่มีชื่อหนัง".into());
            let poster = text(movie, "posterImg");
            let poster = if poster.starts_with("https://") {
                picture(&poster, &title).replacen("<img ", r#"<img class="poster" "#, 1)
            } else {
                r#"<div class="placeholder">🎬</div>"#.into()
            };
            let note = esc(&text(movie, "note"));
            let review = if note.is_empty() {
                String::new()
            } else {
                format!(r#"<details class="public-review"><summary><span>รีวิวของเจ้าของโปรไฟล์</span><q>{note}</q></summary><p>{note}</p></details>"#)
            };
            format!(
                r#"<article class="movie">{poster}<div class="info"><h3>{}</h3><div class="meta">{} · ดู {} ครั้ง</div><div class="stars">{}</div>{review}</div></article>"#,
                esc(&title),
                esc(&show_date(&text(movie, "watchDate"))),
                times(movie),
                stars(rating(movie))
            )
        })
        .collect();
    let count = movies.len();
    fill(
        "content",
        &format!(
            r#"<section class="profile-head"><img class="avatar" src="{}" alt="" decoding="async"><div><h1>{}</h1><div class="handle">@{}</div></div></section>
<section class="stats"><div class="stat"><strong>{count}</strong><span>เรื่องที่ดูทั้งหมด</span></div><div class="stat"><strong>{}</strong><span>จำนวนครั้งที่รับชม</span></div><div class="stat"><strong>{}</strong><span>คะแนนเฉลี่ยจาก 5</span></div></section>
<div class="section-title"><h2>คอลเลกชันภาพยนตร์</h2><span>{count} เรื่อง</span></div>
<section class="grid">{}</section>"#,
            esc(&home::photo(person)),
            esc(&label),
            esc(&username),
            movies.iter().map(times).sum::<u64>(),
            average_rating(movies.iter().map(rating)),
            if cards.is_empty() { r#"<div class="empty">บัญชีนี้ยังไม่มีภาพยนตร์ในคอลเลกชัน</div>"# } else { &cards },
        ),
    );
}

pub fn install() {
    let agent = window().navigator().user_agent().unwrap_or_default();
    let standalone = window().match_media("(display-mode: standalone)").ok().flatten().is_some_and(|list| list.matches());
    element("installStatus").set_hidden(!standalone);
    toggle(&element("iosGuide"), "recommended", ["iPad", "iPhone", "iPod"].iter().any(|name| agent.contains(name)));
    toggle(&element("androidGuide"), "recommended", agent.contains("Android"));
}
