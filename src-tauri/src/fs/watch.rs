//! Watches the folders open in the panes and emits `fs-changed` with the
//! folders whose contents changed, at most every 150 ms.

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::sync::mpsc::{Receiver, RecvTimeoutError, channel};
use std::time::{Duration, Instant};

use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use tauri::{AppHandle, Emitter};

const DEBOUNCE: Duration = Duration::from_millis(150);

#[derive(Default)]
pub struct FolderWatcher {
    inner: Mutex<Option<Inner>>,
}

struct Inner {
    watcher: RecommendedWatcher,
    watched: HashSet<PathBuf>,
}

impl FolderWatcher {
    /// Replaces the watched set with `folders`.
    pub fn watch(&self, app: &AppHandle, folders: &[String]) -> Result<(), String> {
        let mut guard = self.inner.lock().map_err(|_| "The watcher is busy.")?;
        if guard.is_none() {
            let (sender, receiver) = channel::<notify::Result<Event>>();
            let watcher = notify::recommended_watcher(move |event| {
                let _ = sender.send(event);
            })
            .map_err(|error| format!("Couldn't watch folders: {error}"))?;
            let app = app.clone();
            std::thread::Builder::new()
                .name("ce-file-explorer-watch".into())
                .spawn(move || pump(app, receiver))
                .map_err(|error| error.to_string())?;
            *guard = Some(Inner {
                watcher,
                watched: HashSet::new(),
            });
        }
        let inner = guard.as_mut().expect("watcher was just created");
        let wanted: HashSet<PathBuf> = folders
            .iter()
            .map(|folder| PathBuf::from(super::list::normalize_path(folder)))
            .filter(|path| !path.as_os_str().is_empty())
            .collect();
        let stale: Vec<PathBuf> = inner.watched.difference(&wanted).cloned().collect();
        for path in stale {
            let _ = inner.watcher.unwatch(&path);
            inner.watched.remove(&path);
        }
        for path in wanted {
            if inner.watched.contains(&path) {
                continue;
            }
            // A folder that can't be watched still lists; it just won't refresh itself.
            if inner
                .watcher
                .watch(&path, RecursiveMode::NonRecursive)
                .is_ok()
            {
                inner.watched.insert(path);
            }
        }
        Ok(())
    }
}

fn folder_of(path: &Path) -> Option<String> {
    path.parent()
        .map(|parent| super::list::normalize_path(&parent.to_string_lossy()))
}

fn pump(app: AppHandle, receiver: Receiver<notify::Result<Event>>) {
    let mut pending: HashSet<String> = HashSet::new();
    let mut first_at: Option<Instant> = None;
    loop {
        let wait = match first_at {
            Some(start) => DEBOUNCE.saturating_sub(start.elapsed()),
            None => Duration::from_secs(3600),
        };
        match receiver.recv_timeout(wait) {
            Ok(Ok(event)) => {
                for path in &event.paths {
                    if let Some(folder) = folder_of(path) {
                        pending.insert(folder);
                    }
                    // A watched folder that is itself renamed or removed.
                    pending.insert(super::list::normalize_path(&path.to_string_lossy()));
                }
                first_at.get_or_insert_with(Instant::now);
            }
            Ok(Err(_)) => {}
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
        if first_at.is_some_and(|start| start.elapsed() >= DEBOUNCE) {
            let folders: Vec<String> = pending.drain().collect();
            first_at = None;
            if !folders.is_empty() {
                let _ = app.emit("fs-changed", folders);
            }
        }
    }
}
