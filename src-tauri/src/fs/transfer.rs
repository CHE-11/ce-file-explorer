//! In-app transfer queue with pause/resume, parallel/sequential toggle, and
//! smart visual conflict resolution. Shared across copy, move, extract, and compress.

use std::collections::{HashMap, VecDeque};
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Condvar, Mutex, mpsc};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

use super::list::{normalize_path, parent_of};
use super::ops::{self, MovedPair, OpResult, Transfer, copy_name, free_name};
use super::progress;
use crate::storage::walk;

const PROGRESS_EVENT: &str = "transfer-progress";
const CONFLICT_EVENT: &str = "transfer-conflict";
const EMIT_EVERY: Duration = Duration::from_millis(80);
const CHUNK_SIZE: usize = 256 * 1024;
const SPEED_MIN_DT: f64 = 0.05;
const SPEED_GAP: f64 = 1.5;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferConflict {
    pub job_id: u64,
    pub kind: String,
    pub source_path: String,
    pub dest_path: String,
    pub source_size: u64,
    pub dest_size: u64,
    pub source_modified: u32,
    pub dest_modified: u32,
    pub is_dir: bool,
    pub remaining: usize,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ConflictPolicy {
    Replace,
    KeepNewer,
    Rename,
    Skip,
    Cancel,
}

impl ConflictPolicy {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "replace" => Some(Self::Replace),
            "keep-newer" | "keepnewer" => Some(Self::KeepNewer),
            "rename" => Some(Self::Rename),
            "skip" => Some(Self::Skip),
            "cancel" => Some(Self::Cancel),
            _ => None,
        }
    }
}

struct QueueState {
    next_id: u64,
    parallel: bool,
    active: usize,
    waiting: VecDeque<u64>,
    jobs: HashMap<u64, Arc<JobControl>>,
    conflicts: HashMap<u64, mpsc::Sender<(String, bool)>>,
}

impl Default for QueueState {
    fn default() -> Self {
        Self {
            next_id: 1,
            parallel: false,
            active: 0,
            waiting: VecDeque::new(),
            jobs: HashMap::new(),
            conflicts: HashMap::new(),
        }
    }
}

pub struct TransferManager {
    queue: Mutex<QueueState>,
    queue_cv: Condvar,
}

impl Default for TransferManager {
    fn default() -> Self {
        Self {
            queue: Mutex::new(QueueState::default()),
            queue_cv: Condvar::new(),
        }
    }
}

struct JobLive {
    reported_fraction: Option<f64>,
    current: String,
    files_done: u64,
    files_total: u64,
    bytes_done: u64,
    bytes_total: u64,
    speed: f64,
    last_bytes: u64,
    last_at: Instant,
    last_emit: Instant,
    phase: String,
}

impl Default for JobLive {
    fn default() -> Self {
        let now = Instant::now();
        Self {
            reported_fraction: None,
            current: String::new(),
            files_done: 0,
            files_total: 0,
            bytes_done: 0,
            bytes_total: 0,
            speed: 0.0,
            last_bytes: 0,
            last_at: now,
            last_emit: now.checked_sub(Duration::from_secs(1)).unwrap_or(now),
            phase: "queued".to_string(),
        }
    }
}

pub struct JobControl {
    pub id: u64,
    pub kind: String,
    pub dest: String,
    app: Option<AppHandle>,
    paused: AtomicBool,
    cancelled: AtomicBool,
    state_lock: Mutex<()>,
    state_cv: Condvar,
    live: Mutex<JobLive>,
}

impl JobControl {
    fn emit_snapshot(&self, force: bool, aborted: bool, failed: bool, error: Option<String>) {
        let Some(app) = &self.app else {
            return;
        };
        let payload = {
            let mut live = self.live.lock().unwrap_or_else(|e| e.into_inner());
            if !force && live.last_emit.elapsed() < EMIT_EVERY {
                return;
            }
            live.last_emit = Instant::now();
            let fraction = if live.bytes_total > 0 {
                (live.bytes_done as f64 / live.bytes_total as f64).clamp(0.0, 1.0)
            } else if live.files_total > 0 {
                (live.files_done as f64 / live.files_total as f64).clamp(0.0, 1.0)
            } else {
                0.0
            };
            progress::TransferProgress {
                id: self.id,
                phase: live.phase.clone(),
                kind: self.kind.clone(),
                dest: self.dest.clone(),
                current: live.current.clone(),
                files_done: live.files_done,
                files_total: live.files_total,
                bytes_done: live.bytes_done,
                bytes_total: live.bytes_total,
                bytes_per_second: live.speed,
                fraction: live.reported_fraction.unwrap_or(fraction),
                aborted,
                failed,
                paused: self.paused.load(Ordering::Relaxed),
                error,
            }
        };
        let _ = app.emit(PROGRESS_EVENT, payload);
    }

    pub fn is_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Relaxed)
    }

    pub fn wait_if_paused(&self) -> bool {
        if self.is_cancelled() {
            return false;
        }
        if !self.paused.load(Ordering::Relaxed) {
            return true;
        }
        self.emit_snapshot(true, false, false, None);
        let mut guard = self.state_lock.lock().unwrap_or_else(|e| e.into_inner());
        while self.paused.load(Ordering::Relaxed) && !self.cancelled.load(Ordering::Relaxed) {
            guard = self.state_cv.wait(guard).unwrap_or_else(|e| e.into_inner());
        }
        if self.is_cancelled() {
            return false;
        }
        {
            let mut live = self.live.lock().unwrap_or_else(|e| e.into_inner());
            live.last_at = Instant::now();
            live.last_bytes = live.bytes_done;
        }
        self.emit_snapshot(true, false, false, None);
        true
    }

    pub fn set_phase(&self, phase: &str, current: Option<String>, force: bool) {
        {
            let mut live = self.live.lock().unwrap_or_else(|e| e.into_inner());
            live.phase = phase.to_string();
            if let Some(c) = current {
                live.current = c;
            }
        }
        self.emit_snapshot(force, false, false, None);
    }

    pub fn set_totals(&self, files_total: u64, bytes_total: u64, force: bool) {
        {
            let mut live = self.live.lock().unwrap_or_else(|e| e.into_inner());
            live.files_total = files_total;
            live.bytes_total = bytes_total;
        }
        self.emit_snapshot(force, false, false, None);
    }

    pub fn add_progress(&self, delta_bytes: u64, delta_files: u64, current: Option<&str>) {
        {
            let mut live = self.live.lock().unwrap_or_else(|e| e.into_inner());
            live.bytes_done = live.bytes_done.saturating_add(delta_bytes);
            live.files_done = live.files_done.saturating_add(delta_files);
            if let Some(c) = current {
                live.current = c.to_string();
            }
            let now = Instant::now();
            let dt = now.saturating_duration_since(live.last_at).as_secs_f64();
            if dt >= SPEED_MIN_DT {
                if dt > SPEED_GAP {
                    live.last_bytes = live.bytes_done;
                    live.last_at = now;
                } else {
                    let instant = live.bytes_done.saturating_sub(live.last_bytes) as f64 / dt;
                    live.speed = if live.speed == 0.0 {
                        instant
                    } else {
                        live.speed * 0.62 + instant * 0.38
                    };
                    live.last_bytes = live.bytes_done;
                    live.last_at = now;
                }
            }
        }
        self.emit_snapshot(false, false, false, None);
    }

    #[cfg(test)]
    pub fn archive_snapshot(&self) -> (Option<f64>, u64, String) {
        let live = self.live.lock().unwrap();
        (live.reported_fraction, live.bytes_total, live.current.clone())
    }

    // 7-Zip reports whole percentages, sometimes seconds apart. Use the
    // elapsed time since compression began instead of instantaneous spikes.
    pub fn archive_progress(&self, percent: u8, files: u64, current: &str, elapsed: Duration) {
        {
            let mut live = self.live.lock().unwrap_or_else(|e| e.into_inner());
            let fraction = f64::from(percent) / 100.0;
            live.reported_fraction = Some(fraction);
            live.bytes_done = (live.bytes_total as f64 * fraction) as u64;
            live.files_done = files.min(live.files_total);
            live.speed = live.bytes_done as f64 / elapsed.as_secs_f64().max(0.1);
            if !current.is_empty() {
                live.current = current.to_owned();
            }
        }
        self.emit_snapshot(false, false, false, None);
    }

    pub fn finish(&self, aborted: bool, failed: bool, error: Option<String>) {
        {
            let mut live = self.live.lock().unwrap_or_else(|e| e.into_inner());
            live.phase = "done".to_string();
            if !aborted && !failed {
                if self.kind == "sevenZip" {
                    live.reported_fraction = Some(1.0);
                }
                if live.bytes_total > 0 {
                    live.bytes_done = live.bytes_total;
                }
                if live.files_total > 0 {
                    live.files_done = live.files_total;
                }
            }
        }
        self.emit_snapshot(true, aborted, failed, error);
    }
}

pub struct JobHandle<'a> {
    manager: &'a TransferManager,
    pub control: Arc<JobControl>,
    slot_acquired: bool,
    finished: bool,
}

impl<'a> JobHandle<'a> {
    pub fn acquire_slot(&mut self) -> bool {
        if self.slot_acquired {
            return !self.control.is_cancelled();
        }
        self.control
            .set_phase("queued", Some("Waiting in queue".into()), true);
        let mut queue = self.manager.queue.lock().unwrap_or_else(|e| e.into_inner());
        loop {
            if self.control.is_cancelled() {
                queue.waiting.retain(|id| *id != self.control.id);
                return false;
            }
            let max_slots = if queue.parallel { 3 } else { 1 };
            let is_next = queue.waiting.front().copied() == Some(self.control.id);
            if queue.active < max_slots && (queue.parallel || is_next) {
                queue.waiting.retain(|id| *id != self.control.id);
                queue.active += 1;
                self.slot_acquired = true;
                return true;
            }
            queue = self
                .manager
                .queue_cv
                .wait(queue)
                .unwrap_or_else(|e| e.into_inner());
        }
    }

    pub fn complete(&mut self, aborted: bool, failed: bool, error: Option<String>) {
        if !self.finished {
            self.finished = true;
            self.control.finish(aborted, failed, error);
        }
    }
}

impl Drop for JobHandle<'_> {
    fn drop(&mut self) {
        if !self.finished {
            self.control
                .finish(self.control.is_cancelled(), false, None);
        }
        let mut queue = self.manager.queue.lock().unwrap_or_else(|e| e.into_inner());
        if self.slot_acquired && queue.active > 0 {
            queue.active -= 1;
        }
        queue.waiting.retain(|id| *id != self.control.id);
        queue.jobs.remove(&self.control.id);
        queue.conflicts.remove(&self.control.id);
        self.manager.queue_cv.notify_all();
    }
}

impl TransferManager {
    pub fn begin_job(&self, app: Option<&AppHandle>, kind: &str, dest: &str) -> JobHandle<'_> {
        let mut queue = self.queue.lock().unwrap_or_else(|e| e.into_inner());
        let id = queue.next_id;
        queue.next_id = queue.next_id.saturating_add(1);
        let control = Arc::new(JobControl {
            id,
            kind: kind.to_string(),
            dest: dest.to_string(),
            app: app.cloned(),
            paused: AtomicBool::new(false),
            cancelled: AtomicBool::new(false),
            state_lock: Mutex::new(()),
            state_cv: Condvar::new(),
            live: Mutex::new(JobLive::default()),
        });
        queue.waiting.push_back(id);
        queue.jobs.insert(id, Arc::clone(&control));
        JobHandle {
            manager: self,
            control,
            slot_acquired: false,
            finished: false,
        }
    }

    pub fn pause(&self, id: u64) {
        let job = {
            let queue = self.queue.lock().unwrap_or_else(|e| e.into_inner());
            queue.jobs.get(&id).cloned()
        };
        if let Some(job) = job {
            job.paused.store(true, Ordering::Relaxed);
            job.set_phase("paused", None, true);
        }
    }

    pub fn resume(&self, id: u64) {
        let job = {
            let queue = self.queue.lock().unwrap_or_else(|e| e.into_inner());
            queue.jobs.get(&id).cloned()
        };
        if let Some(job) = job {
            job.paused.store(false, Ordering::Relaxed);
            job.set_phase("running", None, true);
            job.state_cv.notify_all();
        }
    }

    pub fn cancel_job(&self, id: u64) {
        let (job, conflict_tx) = {
            let mut queue = self.queue.lock().unwrap_or_else(|e| e.into_inner());
            let job = queue.jobs.get(&id).cloned();
            let tx = queue.conflicts.remove(&id);
            (job, tx)
        };
        if let Some(tx) = conflict_tx {
            let _ = tx.send(("cancel".to_string(), false));
        }
        if let Some(job) = job {
            job.cancelled.store(true, Ordering::Relaxed);
            job.paused.store(false, Ordering::Relaxed);
            job.state_cv.notify_all();
        }
        self.queue_cv.notify_all();
    }

    pub fn cancel_all(&self) {
        let (jobs, txs): (Vec<Arc<JobControl>>, Vec<mpsc::Sender<(String, bool)>>) = {
            let mut queue = self.queue.lock().unwrap_or_else(|e| e.into_inner());
            let jobs = queue.jobs.values().cloned().collect();
            let txs = queue.conflicts.drain().map(|(_, tx)| tx).collect();
            (jobs, txs)
        };
        for tx in txs {
            let _ = tx.send(("cancel".to_string(), false));
        }
        for job in jobs {
            job.cancelled.store(true, Ordering::Relaxed);
            job.paused.store(false, Ordering::Relaxed);
            job.state_cv.notify_all();
        }
        self.queue_cv.notify_all();
    }

    pub fn set_parallel(&self, parallel: bool) {
        {
            let mut queue = self.queue.lock().unwrap_or_else(|e| e.into_inner());
            queue.parallel = parallel;
        }
        self.queue_cv.notify_all();
    }

    pub fn resolve_conflict(
        &self,
        job_id: u64,
        resolution: String,
        apply_all: bool,
    ) -> Result<(), String> {
        let tx = {
            let mut queue = self.queue.lock().unwrap_or_else(|e| e.into_inner());
            queue.conflicts.remove(&job_id)
        };
        if let Some(tx) = tx {
            let _ = tx.send((resolution, apply_all));
        }
        Ok(())
    }

    pub fn ask_conflict(
        &self,
        job: &JobControl,
        conflict: TransferConflict,
    ) -> Result<(ConflictPolicy, bool), String> {
        let Some(app) = &job.app else {
            return Ok((ConflictPolicy::Rename, false));
        };
        let (tx, rx) = mpsc::channel::<(String, bool)>();
        {
            let mut queue = self.queue.lock().unwrap_or_else(|e| e.into_inner());
            queue.conflicts.insert(job.id, tx);
        }
        job.set_phase("conflict", Some(conflict.dest_path.clone()), true);
        let _ = app.emit(CONFLICT_EVENT, conflict);
        let answer = rx.recv().unwrap_or_else(|_| ("cancel".to_string(), false));
        let policy = ConflictPolicy::parse(&answer.0).unwrap_or(ConflictPolicy::Cancel);
        if policy != ConflictPolicy::Cancel && !job.is_cancelled() {
            job.set_phase("running", None, true);
        }
        Ok((policy, answer.1))
    }
}

#[derive(Clone)]
struct PlannedFile {
    src: String,
    dest: String,
    size: u64,
    modified: u32,
}

pub fn run_transfer(
    manager: &TransferManager,
    app: &AppHandle,
    sources: &[String],
    dest: &str,
    copy: bool,
    use_in_app: bool,
    owner: Option<isize>,
) -> Result<OpResult, String> {
    if !use_in_app {
        return ops::transfer(
            app,
            sources,
            dest,
            if copy { Transfer::Copy } else { Transfer::Move },
            owner,
        );
    }
    transfer_core(manager, Some(app), sources, dest, copy, None)
}

pub(crate) fn transfer_core(
    manager: &TransferManager,
    app: Option<&AppHandle>,
    sources: &[String],
    dest: &str,
    copy: bool,
    default_conflict_policy: Option<ConflictPolicy>,
) -> Result<OpResult, String> {
    let dest = normalize_path(dest);
    let kind = if copy { Transfer::Copy } else { Transfer::Move };
    let wanted = ops::plan(sources, &dest, kind)?;
    if wanted.is_empty() {
        return Ok(OpResult::default());
    }

    let mut handle = manager.begin_job(app, if copy { "copy" } else { "move" }, &dest);
    if !handle.acquire_slot() {
        handle.complete(true, false, None);
        return Ok(OpResult {
            created: Vec::new(),
            aborted: true,
            moved_pairs: Vec::new(),
        });
    }

    let control = Arc::clone(&handle.control);
    control.set_phase("measuring", Some("Counting files".into()), true);

    let mut files: Vec<PlannedFile> = Vec::new();
    let mut dirs_to_create: Vec<String> = Vec::new();
    let mut total_bytes = 0u64;
    let mut top_level_sources: Vec<(String, String, bool)> = Vec::new();
    let mut reserved_targets: Vec<String> = Vec::new();

    for source in &wanted {
        if !control.wait_if_paused() {
            handle.complete(true, false, None);
            return Ok(OpResult {
                created: Vec::new(),
                aborted: true,
                moved_pairs: Vec::new(),
            });
        }
        let Some(entry) = walk::stat(source) else {
            continue;
        };
        let name = item_name(source);
        let mut target_root = walk::join(&dest, name);
        // Pasting into the folder an item already lives in makes "name - Copy".
        let same_folder =
            parent_of(source).is_some_and(|parent| parent.eq_ignore_ascii_case(&dest));
        if copy && same_folder {
            target_root = copy_name(&dest, name, &reserved_targets);
        }
        reserved_targets.push(target_root.clone());
        top_level_sources.push((source.clone(), target_root.clone(), entry.is_dir()));
        if entry.is_dir() {
            collect_dir(
                source,
                &target_root,
                &control,
                &mut dirs_to_create,
                &mut files,
                &mut total_bytes,
            );
        } else {
            total_bytes = total_bytes.saturating_add(entry.size);
            files.push(PlannedFile {
                src: source.clone(),
                dest: target_root,
                size: entry.size,
                modified: entry.modified,
            });
        }
    }

    if control.is_cancelled() {
        handle.complete(true, false, None);
        return Ok(OpResult {
            created: Vec::new(),
            aborted: true,
            moved_pairs: Vec::new(),
        });
    }

    control.set_totals(files.len() as u64, total_bytes, true);
    control.set_phase("running", None, true);

    for dir in &dirs_to_create {
        if !control.wait_if_paused() {
            handle.complete(true, false, None);
            return Ok(OpResult {
                created: Vec::new(),
                aborted: true,
                moved_pairs: Vec::new(),
            });
        }
        std::fs::create_dir_all(walk::long_path(dir)).map_err(|e| e.to_string())?;
    }

    let mut sticky = default_conflict_policy;
    let mut created_top: HashMap<String, String> = HashMap::new();
    let mut moved_pairs: Vec<MovedPair> = Vec::new();
    let mut aborted = false;

    // Fast path: same-volume directory move when no conflicts exist inside target_root
    let mut skip_dir_sources: Vec<String> = Vec::new();
    if !copy {
        for (src_root, dst_root, is_dir) in &top_level_sources {
            if *is_dir && same_volume(src_root, dst_root) && walk::stat(dst_root).is_none() {
                if std::fs::rename(walk::long_path(src_root), walk::long_path(dst_root)).is_ok() {
                    skip_dir_sources.push(src_root.clone());
                    created_top.insert(src_root.clone(), dst_root.clone());
                    moved_pairs.push(MovedPair {
                        from: src_root.clone(),
                        to: dst_root.clone(),
                    });
                }
            }
        }
    }

    let total_files = files.len();
    for (idx, item) in files.into_iter().enumerate() {
        if !control.wait_if_paused() {
            aborted = true;
            break;
        }
        if skip_dir_sources
            .iter()
            .any(|root| is_same_or_under(&item.src, root))
        {
            control.add_progress(item.size, 1, Some(&item.dest));
            continue;
        }

        let mut target_dest = item.dest.clone();
        if let Some(existing) = walk::stat(&target_dest) {
            if !existing.is_dir() {
                let policy = match sticky {
                    Some(p) => p,
                    None => {
                        let conflict = TransferConflict {
                            job_id: control.id,
                            kind: if copy { "copy" } else { "move" }.to_string(),
                            source_path: item.src.clone(),
                            dest_path: target_dest.clone(),
                            source_size: item.size,
                            dest_size: existing.size,
                            source_modified: item.modified,
                            dest_modified: existing.modified,
                            is_dir: false,
                            remaining: total_files.saturating_sub(idx + 1),
                        };
                        let (chosen, apply_all) = manager.ask_conflict(&control, conflict)?;
                        if apply_all {
                            sticky = Some(chosen);
                        }
                        chosen
                    }
                };

                match policy {
                    ConflictPolicy::Cancel => {
                        aborted = true;
                        break;
                    }
                    ConflictPolicy::Skip => {
                        control.add_progress(item.size, 1, Some(&item.dest));
                        continue;
                    }
                    ConflictPolicy::KeepNewer => {
                        let existing_mod = existing.modified;
                        if existing_mod >= item.modified {
                            control.add_progress(item.size, 1, Some(&item.dest));
                            continue;
                        }
                    }
                    ConflictPolicy::Rename => {
                        let parent = parent_of(&target_dest).unwrap_or_else(|| dest.clone());
                        target_dest = free_name(&parent, item_name(&target_dest));
                    }
                    ConflictPolicy::Replace => {}
                }
            }
        }

        if let Some(parent) = Path::new(&target_dest).parent() {
            let _ = std::fs::create_dir_all(walk::long_path(&parent.to_string_lossy()));
        }

        let is_top = top_level_sources.iter().any(|(s, _, _)| s == &item.src);
        let done_ok = if !copy && same_volume(&item.src, &target_dest) {
            // Ensure replacement succeeds if target exists
            if walk::stat(&target_dest).is_some() {
                let _ = std::fs::remove_file(walk::long_path(&target_dest));
            }
            if std::fs::rename(walk::long_path(&item.src), walk::long_path(&target_dest)).is_ok() {
                control.add_progress(item.size, 1, Some(&target_dest));
                true
            } else {
                stream_copy_file(&item.src, &target_dest, &control)?
            }
        } else {
            stream_copy_file(&item.src, &target_dest, &control)?
        };

        if !done_ok {
            aborted = true;
            break;
        }

        if !copy {
            let _ = std::fs::remove_file(walk::long_path(&item.src));
            if is_top {
                moved_pairs.push(MovedPair {
                    from: item.src.clone(),
                    to: target_dest.clone(),
                });
            }
        }
        if is_top {
            created_top.insert(item.src.clone(), target_dest);
        }
    }

    if !copy && !aborted {
        for (src_root, dst_root, is_dir) in &top_level_sources {
            if *is_dir && !skip_dir_sources.contains(src_root) {
                if remove_empty_dirs(src_root) {
                    moved_pairs.push(MovedPair {
                        from: src_root.clone(),
                        to: dst_root.clone(),
                    });
                }
                if walk::stat(dst_root).is_some() {
                    created_top.insert(src_root.clone(), dst_root.clone());
                }
            }
        }
    }

    let created: Vec<String> = top_level_sources
        .iter()
        .filter_map(|(src, dst, _)| {
            created_top
                .get(src)
                .cloned()
                .or_else(|| walk::stat(dst).map(|_| dst.clone()))
        })
        .collect();

    handle.complete(aborted, false, None);
    Ok(OpResult {
        created,
        aborted,
        moved_pairs,
    })
}

fn stream_copy_file(src: &str, dest: &str, control: &JobControl) -> Result<bool, String> {
    let src_long = walk::long_path(src);
    let dest_long = walk::long_path(dest);
    let mut reader = File::open(&src_long).map_err(|e| format!("Couldn't read {src}: {e}"))?;
    let meta = reader.metadata().ok();
    let mut writer = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .open(&dest_long)
        .map_err(|e| format!("Couldn't create {dest}: {e}"))?;

    let mut buf = vec![0u8; CHUNK_SIZE];
    loop {
        if !control.wait_if_paused() {
            drop(writer);
            let _ = std::fs::remove_file(&dest_long);
            return Ok(false);
        }
        let read = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        writer.write_all(&buf[..read]).map_err(|e| e.to_string())?;
        control.add_progress(read as u64, 0, Some(dest));
    }
    writer.flush().map_err(|e| e.to_string())?;
    if let Some(m) = meta
        && let Ok(modified) = m.modified()
    {
        let _ = writer.set_modified(modified);
    }
    control.add_progress(0, 1, Some(dest));
    Ok(true)
}

fn collect_dir(
    src_dir: &str,
    dst_dir: &str,
    control: &JobControl,
    dirs: &mut Vec<String>,
    files: &mut Vec<PlannedFile>,
    total_bytes: &mut u64,
) {
    let mut stack = vec![(src_dir.to_string(), dst_dir.to_string())];
    while let Some((cur_src, cur_dst)) = stack.pop() {
        if control.is_cancelled() {
            return;
        }
        dirs.push(cur_dst.clone());
        let Ok(entries) = walk::read_dir(&cur_src) else {
            continue;
        };
        for entry in entries {
            let child_src = walk::join(&cur_src, &entry.name);
            let child_dst = walk::join(&cur_dst, &entry.name);
            if entry.is_dir() {
                if !entry.is_reparse() {
                    stack.push((child_src, child_dst));
                }
            } else {
                *total_bytes = total_bytes.saturating_add(entry.size);
                files.push(PlannedFile {
                    src: child_src,
                    dest: child_dst,
                    size: entry.size,
                    modified: entry.modified,
                });
            }
        }
    }
}

fn remove_empty_dirs(root: &str) -> bool {
    let Ok(entries) = std::fs::read_dir(walk::long_path(root)) else {
        return false;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            let _ = remove_empty_dirs(&path.to_string_lossy());
        }
    }
    std::fs::remove_dir(walk::long_path(root)).is_ok()
}

fn item_name(path: &str) -> &str {
    path.trim_end_matches(['\\', '/'])
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(path)
}

fn same_volume(left: &str, right: &str) -> bool {
    let l = volume_prefix(left);
    let r = volume_prefix(right);
    !l.is_empty() && l.eq_ignore_ascii_case(&r)
}

fn volume_prefix(path: &str) -> String {
    let bytes = path.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' {
        return path[..2].to_string();
    }
    String::new()
}

fn is_same_or_under(path: &str, root: &str) -> bool {
    let p = normalize_path(path).to_ascii_lowercase();
    let r = normalize_path(root).to_ascii_lowercase();
    p == r || p.starts_with(&format!("{r}\\"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_and_resolves_conflicts_with_rename_and_skip() {
        let root = std::env::temp_dir().join(format!("ce-transfer-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let src = root.join("src");
        let dst = root.join("dst");
        std::fs::create_dir_all(&src).unwrap();
        std::fs::create_dir_all(&dst).unwrap();

        let file_a = src.join("note.txt");
        std::fs::write(&file_a, b"new content").unwrap();
        std::fs::write(dst.join("note.txt"), b"old content").unwrap();

        let manager = TransferManager::default();
        let res_rename = transfer_core(
            &manager,
            None,
            &[file_a.to_string_lossy().into_owned()],
            &dst.to_string_lossy(),
            true,
            Some(ConflictPolicy::Rename),
        )
        .unwrap();
        assert_eq!(res_rename.created.len(), 1);
        assert!(Path::new(&res_rename.created[0]).exists());
        assert!(res_rename.created[0].ends_with("note (2).txt"));

        let res_skip = transfer_core(
            &manager,
            None,
            &[file_a.to_string_lossy().into_owned()],
            &dst.to_string_lossy(),
            true,
            Some(ConflictPolicy::Skip),
        )
        .unwrap();
        assert!(!res_skip.aborted);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn moves_directory_and_records_moved_pairs() {
        let root = std::env::temp_dir().join(format!("ce-transfer-move-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let src = root.join("src");
        let folder = src.join("bundle");
        let dst = root.join("dst");
        std::fs::create_dir_all(&folder).unwrap();
        std::fs::create_dir_all(&dst).unwrap();
        std::fs::write(folder.join("a.txt"), b"hello").unwrap();

        let manager = TransferManager::default();
        let res = transfer_core(
            &manager,
            None,
            &[folder.to_string_lossy().into_owned()],
            &dst.to_string_lossy(),
            false,
            Some(ConflictPolicy::Replace),
        )
        .unwrap();
        assert!(!folder.exists());
        assert!(dst.join("bundle").join("a.txt").exists());
        assert_eq!(res.moved_pairs.len(), 1);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn pasting_into_the_same_folder_adds_copy_suffix() {
        let root = std::env::temp_dir().join(format!("ce-transfer-copy-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let folder = root.join("Work");
        let photos = folder.join("Photos");
        std::fs::create_dir_all(&photos).unwrap();
        std::fs::write(folder.join("note.txt"), b"original").unwrap();
        std::fs::write(photos.join("a.txt"), b"inside").unwrap();

        let manager = TransferManager::default();
        let dest = folder.to_string_lossy().into_owned();
        let copied = transfer_core(
            &manager,
            None,
            &[folder.join("note.txt").to_string_lossy().into_owned()],
            &dest,
            true,
            None,
        )
        .unwrap();
        assert_eq!(copied.created.len(), 1);
        assert!(
            copied.created[0].ends_with(r"note - Copy.txt"),
            "{}",
            copied.created[0]
        );
        assert_eq!(std::fs::read(folder.join("note.txt")).unwrap(), b"original");
        assert_eq!(std::fs::read(&copied.created[0]).unwrap(), b"original");

        let again = transfer_core(
            &manager,
            None,
            &[folder.join("note.txt").to_string_lossy().into_owned()],
            &dest,
            true,
            None,
        )
        .unwrap();
        assert!(
            again.created[0].ends_with(r"note - Copy (2).txt"),
            "{}",
            again.created[0]
        );

        let folder_copy = transfer_core(
            &manager,
            None,
            &[photos.to_string_lossy().into_owned()],
            &dest,
            true,
            None,
        )
        .unwrap();
        assert!(
            folder_copy.created[0].ends_with(r"Photos - Copy"),
            "{}",
            folder_copy.created[0]
        );
        assert_eq!(
            std::fs::read(folder.join("Photos - Copy").join("a.txt")).unwrap(),
            b"inside"
        );
        assert!(photos.join("a.txt").exists());

        let _ = std::fs::remove_dir_all(&root);
    }
}
