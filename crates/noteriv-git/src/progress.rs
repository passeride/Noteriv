use serde::Serialize;
use std::{
    collections::HashMap,
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Snapshot {
    phase: &'static str,
    received_bytes: usize,
    completed: usize,
    total: usize,
}

struct State {
    snapshot: Snapshot,
    updated: Instant,
}
type Shared = Arc<Mutex<State>>;
static JOBS: OnceLock<Mutex<HashMap<String, Shared>>> = OnceLock::new();

fn jobs() -> &'static Mutex<HashMap<String, Shared>> {
    JOBS.get_or_init(Mutex::default)
}

pub(crate) struct Progress {
    id: String,
    state: Shared,
}

impl Progress {
    pub(crate) fn start(id: &str) -> Option<Self> {
        if id.is_empty()
            || id.len() > 100
            || !id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-')
        {
            return None;
        }
        let id = id.to_owned();
        let state = Arc::new(Mutex::new(State {
            snapshot: Snapshot {
                phase: "preparing",
                received_bytes: 0,
                completed: 0,
                total: 0,
            },
            updated: Instant::now(),
        }));
        let mut jobs = jobs().lock().ok()?;
        if jobs.contains_key(&id) {
            return None;
        }
        jobs.insert(id.clone(), state.clone());
        Some(Self { id, state })
    }

    pub(crate) fn phase(&self, phase: &'static str) {
        if let Ok(mut state) = self.state.lock() {
            state.snapshot = Snapshot {
                phase,
                received_bytes: 0,
                completed: 0,
                total: 0,
            };
            state.updated = Instant::now() - Duration::from_millis(200);
        }
    }

    pub(crate) fn update(&self, bytes: usize, completed: usize, total: usize) {
        if let Ok(mut state) = self.state.lock() {
            if state.updated.elapsed() >= Duration::from_millis(200)
                || (total > 0 && completed == total)
            {
                state.snapshot.received_bytes = bytes;
                state.snapshot.completed = completed;
                state.snapshot.total = total;
                state.updated = Instant::now();
            }
        }
    }
}

impl Drop for Progress {
    fn drop(&mut self) {
        if let Ok(mut jobs) = jobs().lock() {
            jobs.remove(&self.id);
        }
    }
}

pub(crate) fn read(id: &str) -> Option<Snapshot> {
    let state = jobs().lock().ok()?.get(id)?.clone();
    let snapshot = state.lock().ok()?.snapshot.clone();
    Some(snapshot)
}
