// MIT License. Copyright (c) 2026 doginals.lol contributors. Free to use, change and ship, with or without credit.
//! ARCADE ID mailboxes: a relay between websites and a person's ARCADE app. Standalone axum module.
//!
//! Site and app never talk directly: each leaves sealed messages in a box and the other takes them. This
//! answers the way ARCADE's own nodes do (arcade-v1 `sitesign.rs` `id.box_put` / `id.box_take`), so the app
//! needs no change.
//!
//! - `POST <mount>/box_put {box, msg}`: leave a message. `box` is 32 hex characters only the two ends know.
//! - `POST <mount>/box_take {box}`: everything waiting, oldest first; the box is emptied.
//!
//! Mount it twice: once where your pages reach it (e.g. `/v1/id`, with CORS open for your sites), and once at
//! `/api/v1/id` on a bare https origin, because the app posts to `<a=origin>/api/v1/id/box_*`:
//!
//!     Router::new().nest("/v1/id", id_box::routes()).nest("/api/v1/id", id_box::routes())
//!
//! Both nests share one in-memory store. Nothing here can read a message: both ends seal them (X25519 +
//! AES-256-GCM). ARCADE's limits: 16 waiting per box, 1,500,000 characters each, 64 MB across all boxes,
//! ten minutes each. Needs axum, serde, serde_json.

use axum::{Json, Router, http::StatusCode, response::IntoResponse, routing::post};
use serde::Deserialize;
use serde_json::{Value, json};
use std::collections::{HashMap, VecDeque};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};



const MOST_WAITING: usize = 16;
const MSG_MOST: usize = 1_500_000;
const ALL_MOST: usize = 64 * 1024 * 1024;
const TTL: Duration = Duration::from_secs(600);

struct Boxes {
    boxes: HashMap<String, VecDeque<(Instant, String)>>,
    bytes: usize,
}

fn store() -> &'static Mutex<Boxes> {
    static S: OnceLock<Mutex<Boxes>> = OnceLock::new();
    S.get_or_init(|| Mutex::new(Boxes { boxes: HashMap::new(), bytes: 0 }))
}

fn sweep(s: &mut Boxes) {
    let now = Instant::now();
    let mut freed = 0;
    s.boxes.retain(|_, q| {
        while q.front().is_some_and(|(t, _)| now.duration_since(*t) > TTL) {
            if let Some((_, m)) = q.pop_front() {
                freed += m.len();
            }
        }
        !q.is_empty()
    });
    s.bytes = s.bytes.saturating_sub(freed);
}

fn box_name(b: &str) -> Option<String> {
    let b = b.trim().to_ascii_lowercase();
    (b.len() == 32 && b.chars().all(|c| c.is_ascii_hexdigit())).then_some(b)
}

fn ok(result: Value) -> axum::response::Response {
    Json(json!({ "ok": true, "result": result })).into_response()
}

fn no(status: StatusCode, error: &str) -> axum::response::Response {
    (status, Json(json!({ "ok": false, "error": error }))).into_response()
}

#[derive(Deserialize)]
struct PutBody {
    #[serde(rename = "box")]
    name: String,
    msg: String,
}

#[derive(Deserialize)]
struct TakeBody {
    #[serde(rename = "box")]
    name: String,
}

async fn box_put(Json(b): Json<PutBody>) -> axum::response::Response {
    let Some(name) = box_name(&b.name) else {
        return no(StatusCode::BAD_REQUEST, "box: 32 hex characters");
    };
    if b.msg.is_empty() || b.msg.len() > MSG_MOST {
        return no(StatusCode::BAD_REQUEST, "msg: a sealed message, up to 1,500,000 characters");
    }
    let Ok(mut s) = store().lock() else {
        return no(StatusCode::SERVICE_UNAVAILABLE, "relay busy");
    };
    sweep(&mut s);
    if s.bytes + b.msg.len() > ALL_MOST {
        return no(StatusCode::SERVICE_UNAVAILABLE, "the relay is full; try again in a few minutes");
    }
    let q = s.boxes.entry(name).or_default();
    if q.len() >= MOST_WAITING {
        return no(StatusCode::TOO_MANY_REQUESTS, "this box is full (16 waiting)");
    }
    let len = b.msg.len();
    q.push_back((Instant::now(), b.msg));
    let waiting = q.len();
    s.bytes += len;
    ok(json!({ "waiting": waiting }))
}

async fn box_take(Json(b): Json<TakeBody>) -> axum::response::Response {
    let Some(name) = box_name(&b.name) else {
        return no(StatusCode::BAD_REQUEST, "box: 32 hex characters");
    };
    let Ok(mut s) = store().lock() else {
        return no(StatusCode::SERVICE_UNAVAILABLE, "relay busy");
    };
    sweep(&mut s);
    let msgs: Vec<String> = s.boxes.remove(&name).map(|q| q.into_iter().map(|(_, m)| m).collect()).unwrap_or_default();
    let freed: usize = msgs.iter().map(String::len).sum();
    s.bytes = s.bytes.saturating_sub(freed);
    ok(json!({ "msgs": msgs }))
}

pub fn routes<S: Clone + Send + Sync + 'static>() -> Router<S> {
    Router::new()
        .route("/box_put", post(box_put))
        .route("/box_take", post(box_take))
}
