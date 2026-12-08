//! Watches the folders open in the panes and emits `fs-changed` with the
//! folders whose contents changed, at most every 150 ms.
//!
//! Each window keeps its own folder list. The watcher follows the union, so
//! closing one window does not stop another window from refreshing.

use std::collections::{HashMap, HashSet};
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
    by_owner: HashMap<String, HashSet<PathBuf>>,
    watched: HashSet<PathBuf>,
}

impl FolderWatcher {
    /// Replaces the folders `owner` (a window label) is watching.
    pub fn watch(&self, app: &AppHandle, owner: &str, folders: &[String]) -> Result<(), String> {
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
                by_owner: HashMap::new(),
                watched: HashSet::new(),
            });
        }
        let inner = guard.as_mut().expect("watcher was just created");
        inner
            .by_owner
            .insert(owner.to_string(), wanted_paths(folders));
        apply_watches(inner);
        Ok(())
    }

    /// Drops a window's folders. A folder still open in another window stays watched.
    pub fn release(&self, owner: &str) {
        let Ok(mut guard) = self.inner.lock() else {
            return;
        };
        let Some(inner) = guard.as_mut() else {
            return;
        };
        if inner.by_owner.remove(owner).is_none() {
            return;
        }
        apply_watches(inner);
    }
}

fn wanted_paths(folders: &[String]) -> HashSet<PathBuf> {
    folders
        .iter()
        .map(|folder| PathBuf::from(super::list::normalize_path(folder)))
        .filter(|path| !path.as_os_str().is_empty())
        .collect()
}

fn union_paths(by_owner: &HashMap<String, HashSet<PathBuf>>) -> HashSet<PathBuf> {
    by_owner.values().flatten().cloned().collect()
}

fn apply_watches(inner: &mut Inner) {
    let wanted = union_paths(&inner.by_owner);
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_closed_window_does_not_drop_another_windows_folder() {
        let mut by_owner = HashMap::new();
        by_owner.insert("main".into(), HashSet::from([PathBuf::from(r"C:\one")]));
        by_owner.insert(
            "explorer-2".into(),
            HashSet::from([PathBuf::from(r"C:\two"), PathBuf::from(r"C:\one")]),
        );
        assert_eq!(union_paths(&by_owner).len(), 2);
        by_owner.remove("explorer-2");
        assert_eq!(
            union_paths(&by_owner),
            HashSet::from([PathBuf::from(r"C:\one")])
        );
    }
}
