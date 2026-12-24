//! Progress for copy and move. Windows still performs the transfer, asks about
//! name conflicts, and records undo. The app draws the progress itself.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

#[cfg(windows)]
use super::ops::{self, OpResult};
use crate::storage::walk;

const EVENT: &str = "transfer-progress";
const EMIT_EVERY: Duration = Duration::from_millis(80);
const SPEED_MIN_DT: f64 = 0.05;
/// A conflict dialog pauses the copy. Don't treat that gap as a slow write.
const SPEED_GAP: f64 = 1.5;

static BUSY: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);
static NEXT_ID: AtomicU64 = AtomicU64::new(1);
static RECYCLING: Mutex<Vec<(u64, std::sync::Weak<Reporter>)>> = Mutex::new(Vec::new());

pub(super) fn cancel_recycle(id: u64) -> bool {
    let jobs = RECYCLING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(job) = jobs.iter().find(|j| j.0 == id).and_then(|j| j.1.upgrade()) {
        job.cancelled.store(true, Ordering::Release);
        return true;
    }
    false
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferProgress {
    pub id: u64,
    pub phase: String,
    pub kind: String,
    pub dest: String,
    pub current: String,
    pub files_done: u64,
    pub files_total: u64,
    pub bytes_done: u64,
    pub bytes_total: u64,
    pub bytes_per_second: f64,
    pub fraction: f64,
    pub aborted: bool,
    pub failed: bool,
    #[serde(default)]
    pub paused: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

struct Live {
    recycled_ids: Vec<String>,
    started: Instant,
    current: String,
    files_done: u64,
    files_total: u64,
    bytes_done: u64,
    bytes_total: u64,
    measured_bytes: u64,
    work_done: u64,
    work_total: u64,
    speed: f64,
    last_bytes: u64,
    last_at: Instant,
    last_emit: Instant,
    /// The shell dialog reported real byte counts, so work units are ignored.
    shell_bytes: bool,
    shell_items: bool,
    /// The dialog has reported, so the sink's work units would double-count.
    heard_dialog: bool,
}

impl Default for Live {
    fn default() -> Self {
        let now = Instant::now();
        Self {
            recycled_ids: Vec::new(),
            started: now,
            current: "Counting files".to_string(),
            files_done: 0,
            files_total: 0,
            bytes_done: 0,
            bytes_total: 0,
            measured_bytes: 0,
            work_done: 0,
            work_total: 0,
            speed: 0.0,
            last_bytes: 0,
            last_at: now,
            last_emit: now.checked_sub(Duration::from_secs(1)).unwrap_or(now),
            shell_bytes: false,
            shell_items: false,
            heard_dialog: false,
        }
    }
}

pub(crate) struct Reporter {
    cancelled: AtomicBool,
    app: AppHandle,
    id: u64,
    kind: String,
    dest: String,
    live: Mutex<Live>,
}

impl Reporter {
    pub(crate) fn deletion(
        app: AppHandle,
        paths: &[String],
        permanent: bool,
    ) -> std::sync::Arc<Self> {
        let dest = paths.first().cloned().unwrap_or_default();
        let reporter = std::sync::Arc::new(Self {
            cancelled: AtomicBool::new(false),
            app,
            // Keep these jobs separate from the transfer queue's sequential IDs.
            id: (1 << 48) + NEXT_ID.fetch_add(1, Ordering::Relaxed),
            kind: if permanent { "delete" } else { "recycle" }.into(),
            dest: dest.clone(),
            live: Mutex::new(Live::default()),
        });
        if !permanent {
            let mut jobs = RECYCLING.lock().unwrap_or_else(|e| e.into_inner());
            jobs.retain(|(_, job)| job.strong_count() > 0);
            jobs.push((reporter.id, std::sync::Arc::downgrade(&reporter)));
        }
        let phase = if permanent { "measuring" } else { "running" };
        reporter.edit(phase, true, |live| live.current = dest);
        reporter
    }

    pub(crate) fn recycle_cancelled(&self) -> bool {
        self.cancelled.load(Ordering::Acquire)
    }

    // Close the cancellation window under the same lock as cancel_recycle.
    pub(crate) fn end_recycle(&self) -> Option<Vec<String>> {
        RECYCLING.lock().unwrap_or_else(|e| e.into_inner()).retain(|j| j.0 != self.id);
        self.recycle_cancelled().then(|| std::mem::take(&mut lock(&self.live).recycled_ids))
    }

    pub(crate) fn count_deletions(&self, paths: impl Iterator<Item = String>) {
        let mut stack: Vec<_> = paths.collect();
        let mut total = stack.len() as u64;
        stack.retain(|path| walk::stat(path).is_some_and(|e| e.is_dir() && !e.is_reparse()));
        while let Some(folder) = stack.pop() {
            if let Ok(entries) = walk::read_dir(&folder) {
                total += entries.len() as u64;
                for entry in entries {
                    if entry.is_dir() && !entry.is_reparse() {
                        stack.push(walk::join(&folder, &entry.name));
                    }
                }
                self.edit("measuring", false, |live| {
                    live.files_total = total;
                    live.current = folder;
                });
            }
        }
        self.edit("running", true, |live| {
            live.files_total = total;
            live.current.clone_from(&self.dest);
        });
    }

    pub(crate) fn deleted(&self, path: &std::path::Path) {
        let progress = {
            let mut live = lock(&self.live);
            live.files_done += 1;
            if live.last_emit.elapsed() < EMIT_EVERY {
                return;
            }
            live.last_emit = Instant::now();
            live.current = path.to_string_lossy().into_owned();
            snapshot(self, "running", &live, false, false)
        };
        let _ = self.app.emit(EVENT, progress);
    }

    #[cfg(windows)]
    pub(crate) fn recycle_sink(
        self: &std::sync::Arc<Self>,
    ) -> windows::Win32::UI::Shell::IFileOperationProgressSink {
        TransferSink {
            reporter: self.clone(),
        }
        .into()
    }

    fn edit(&self, phase: &str, force: bool, change: impl FnOnce(&mut Live)) {
        let progress = {
            let mut live = lock(&self.live);
            change(&mut live);
            if !force && live.last_emit.elapsed() < EMIT_EVERY {
                return;
            }
            live.last_emit = Instant::now();
            snapshot(self, phase, &live, false, false)
        };
        let _ = self.app.emit(EVENT, progress);
    }

    pub(crate) fn finish_deletion(&self, result: &crate::storage::remove::RemoveResult) {
        let mut live = lock(&self.live);
        if result.recycled {
            live.files_done = u64::from(result.removed);
        }
        if let Some(failure) = result.failed.first() {
            live.current.clone_from(&failure.path);
        } else {
            live.current.clone_from(&self.dest);
            live.files_total = live.files_done;
        }
        let mut event = snapshot(self, "done", &live, result.cancelled, result.failed_count > 0);
        event.error = result.failed.first().map(|failure| failure.reason.clone());
        drop(live);
        let _ = self.app.emit(EVENT, event);
    }

    fn emit_done(&self, aborted: bool, failed: bool, complete: bool) {
        let progress = {
            let mut live = lock(&self.live);
            if complete {
                if live.bytes_total > 0 {
                    live.bytes_done = live.bytes_total;
                }
                if live.files_total > 0 {
                    live.files_done = live.files_total;
                }
            }
            snapshot(self, "done", &live, aborted, failed)
        };
        let _ = self.app.emit(EVENT, progress);
    }

    fn add_measured(&self, bytes: u64, files: u64, force: bool) {
        self.edit("measuring", force, |live| {
            live.measured_bytes = live.measured_bytes.saturating_add(bytes);
            live.bytes_total = live.measured_bytes;
            live.files_total = live.files_total.saturating_add(files);
        });
    }
}

fn snapshot(
    reporter: &Reporter,
    phase: &str,
    live: &Live,
    aborted: bool,
    failed: bool,
) -> TransferProgress {
    let fraction = if live.bytes_total > 0 {
        fraction_of(live.bytes_done, live.bytes_total)
    } else if live.work_total > 0 {
        fraction_of(live.work_done, live.work_total)
    } else {
        fraction_of(live.files_done, live.files_total)
    };
    TransferProgress {
        id: reporter.id,
        phase: phase.to_string(),
        kind: reporter.kind.clone(),
        dest: reporter.dest.clone(),
        current: live.current.clone(),
        files_done: live.files_done,
        files_total: live.files_total,
        bytes_done: live.bytes_done,
        bytes_total: live.bytes_total,
        bytes_per_second: live.speed,
        fraction,
        aborted,
        failed,
        paused: false,
        error: None,
    }
}

fn fraction_of(done: u64, total: u64) -> f64 {
    if total == 0 {
        0.0
    } else {
        (done as f64 / total as f64).clamp(0.0, 1.0)
    }
}

/// Maps the shell's work units onto the bytes counted before the transfer.
pub(crate) fn bytes_from_work(total_bytes: u64, work_total: u64, work_so_far: u64) -> u64 {
    if total_bytes == 0 || work_total == 0 {
        return 0;
    }
    let so_far = work_so_far.min(work_total);
    ((u128::from(total_bytes) * u128::from(so_far)) / u128::from(work_total)) as u64
}

fn apply_work(live: &mut Live, done: u64, total: u64) {
    live.work_done = done;
    live.work_total = total;
    if live.shell_bytes || live.measured_bytes == 0 || total == 0 {
        return;
    }
    live.bytes_total = live.measured_bytes;
    note_speed(
        live,
        bytes_from_work(live.measured_bytes, total, done),
        Instant::now(),
    );
}

fn note_speed(live: &mut Live, bytes_done: u64, now: Instant) {
    let dt = now.saturating_duration_since(live.last_at).as_secs_f64();
    live.bytes_done = bytes_done;
    if dt < SPEED_MIN_DT {
        return;
    }
    if dt > SPEED_GAP {
        live.last_bytes = bytes_done;
        live.last_at = now;
        return;
    }
    let instant = bytes_done.saturating_sub(live.last_bytes) as f64 / dt;
    live.speed = if live.speed == 0.0 {
        instant
    } else {
        live.speed * 0.62 + instant * 0.38
    };
    live.last_bytes = bytes_done;
    live.last_at = now;
}

fn begin_running(live: &mut Live) {
    live.last_at = Instant::now();
    live.last_bytes = 0;
    live.bytes_done = 0;
    live.speed = 0.0;
    if live.current == "Counting files" {
        live.current.clear();
    }
}

fn lock(live: &Mutex<Live>) -> MutexGuard<'_, Live> {
    live.lock().unwrap_or_else(|error| error.into_inner())
}

struct BusyGuard;

impl Drop for BusyGuard {
    fn drop(&mut self) {
        BUSY.store(false, Ordering::SeqCst);
    }
}

struct Finish {
    reporter: std::sync::Arc<Reporter>,
    aborted: bool,
    failed: bool,
    complete: bool,
}

impl Drop for Finish {
    fn drop(&mut self) {
        self.reporter
            .emit_done(self.aborted, self.failed, self.complete);
    }
}

pub fn cancel() {
    CANCEL.store(true, Ordering::Relaxed);
}

/// Counts files, then runs the shell transfer. `copy` is false for a move.
#[cfg(windows)]
pub fn perform(
    app: &AppHandle,
    sources: &[String],
    dest: &str,
    copy: bool,
    rename_on_collision: bool,
    owner: Option<isize>,
) -> Result<OpResult, String> {
    if BUSY.swap(true, Ordering::SeqCst) {
        return Err("A copy or move is already running.".into());
    }
    let _busy = BusyGuard;
    CANCEL.store(false, Ordering::SeqCst);
    let reporter = std::sync::Arc::new(Reporter {
        cancelled: AtomicBool::new(false),
        app: app.clone(),
        id: NEXT_ID.fetch_add(1, Ordering::Relaxed),
        kind: (if copy { "copy" } else { "move" }).to_string(),
        dest: dest.to_string(),
        live: Mutex::new(Live::default()),
    });
    let mut finish = Finish {
        reporter: reporter.clone(),
        aborted: false,
        failed: false,
        complete: false,
    };
    if !measure_sources(&reporter, sources) {
        finish.aborted = true;
        return Ok(OpResult {
            created: Vec::new(),
            aborted: true,
            moved_pairs: Vec::new(),
        });
    }
    reporter.edit("running", true, begin_running);
    match run_shell(&reporter, sources, dest, copy, rename_on_collision, owner) {
        Ok((created, aborted)) => {
            finish.aborted = aborted;
            finish.complete = !aborted;
            Ok(OpResult {
                created,
                aborted,
                moved_pairs: Vec::new(),
            })
        }
        Err(error) => {
            let aborted = CANCEL.load(Ordering::Relaxed);
            finish.aborted = aborted;
            finish.failed = !aborted;
            Err(error)
        }
    }
}

#[cfg(windows)]
fn measure_sources(reporter: &Reporter, sources: &[String]) -> bool {
    let mut pending_bytes = 0u64;
    let mut pending_files = 0u64;
    let mut last = Instant::now();
    let mut flush = |bytes: u64, files: u64, force: bool| {
        if bytes == 0 && files == 0 {
            return;
        }
        reporter.add_measured(bytes, files, force);
    };
    for source in sources {
        if CANCEL.load(Ordering::Relaxed) {
            flush(pending_bytes, pending_files, true);
            return false;
        }
        if !count_path(
            source,
            &mut pending_bytes,
            &mut pending_files,
            &mut last,
            &mut flush,
        ) {
            flush(pending_bytes, pending_files, true);
            return false;
        }
    }
    flush(pending_bytes, pending_files, true);
    !CANCEL.load(Ordering::Relaxed)
}

#[cfg(windows)]
fn count_path(
    path: &str,
    pending_bytes: &mut u64,
    pending_files: &mut u64,
    last: &mut Instant,
    flush: &mut impl FnMut(u64, u64, bool),
) -> bool {
    if CANCEL.load(Ordering::Relaxed) {
        return false;
    }
    let Some(entry) = walk::stat(path) else {
        if walk::read_dir(path).is_err() {
            return true;
        }
        return count_tree(path, pending_bytes, pending_files, last, flush);
    };
    if !entry.is_dir() {
        return note_file(entry.size, pending_bytes, pending_files, last, flush);
    }
    if entry.is_reparse() {
        return true;
    }
    count_tree(path, pending_bytes, pending_files, last, flush)
}

#[cfg(windows)]
fn count_tree(
    path: &str,
    pending_bytes: &mut u64,
    pending_files: &mut u64,
    last: &mut Instant,
    flush: &mut impl FnMut(u64, u64, bool),
) -> bool {
    let mut stack = vec![path.to_string()];
    while let Some(folder) = stack.pop() {
        if CANCEL.load(Ordering::Relaxed) {
            return false;
        }
        let Ok(entries) = walk::read_dir(&folder) else {
            continue;
        };
        for entry in entries {
            if entry.is_dir() {
                if !entry.is_reparse() {
                    stack.push(walk::join(&folder, &entry.name));
                }
            } else if !note_file(entry.size, pending_bytes, pending_files, last, flush) {
                return false;
            }
        }
    }
    true
}

#[cfg(windows)]
fn note_file(
    size: u64,
    pending_bytes: &mut u64,
    pending_files: &mut u64,
    last: &mut Instant,
    flush: &mut impl FnMut(u64, u64, bool),
) -> bool {
    if CANCEL.load(Ordering::Relaxed) {
        return false;
    }
    *pending_bytes = pending_bytes.saturating_add(size);
    *pending_files = pending_files.saturating_add(1);
    if last.elapsed() >= EMIT_EVERY {
        flush(*pending_bytes, *pending_files, false);
        *pending_bytes = 0;
        *pending_files = 0;
        *last = Instant::now();
    }
    true
}

#[cfg(windows)]
fn run_shell(
    reporter: &std::sync::Arc<Reporter>,
    sources: &[String],
    dest: &str,
    copy: bool,
    rename_on_collision: bool,
    owner: Option<isize>,
) -> Result<(Vec<String>, bool), String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CLSCTX_ALL, CoCreateInstance};
    use windows::Win32::UI::Shell::{
        FILEOPERATION_FLAGS, FOF_ALLOWUNDO, FOF_NOCONFIRMMKDIR, FOF_RENAMEONCOLLISION, FOF_SILENT,
        FOFX_ADDUNDORECORD, FOFX_NOMINIMIZEBOX, FileOperation, IFileOperation,
        IFileOperationProgressSink, IOperationsProgressDialog, IShellItem,
        SHCreateItemFromParsingName,
    };
    use windows::core::{Interface, PCWSTR};

    crate::com::with_com(|| unsafe {
        let operation: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_ALL)
            .map_err(|error| format!("Windows couldn't start the operation: {error}"))?;
        let sink = IFileOperationProgressSink::from(TransferSink {
            reporter: reporter.clone(),
        });
        let cookie = operation.Advise(&sink).ok();
        let advised = cookie.is_some();
        let _unadvise = cookie.map(|cookie| Unadvise(operation.clone(), cookie));
        if advised && let Ok(dialog) = sink.cast::<IOperationsProgressDialog>() {
            let _ = operation.SetProgressDialog(&dialog);
        }
        // The sink replaces the Windows progress dialog. Conflict prompts stay.
        let mut flags: FILEOPERATION_FLAGS =
            FOF_ALLOWUNDO | FOF_NOCONFIRMMKDIR | FOFX_ADDUNDORECORD | FOFX_NOMINIMIZEBOX;
        if advised {
            flags |= FOF_SILENT;
        }
        if rename_on_collision {
            flags |= FOF_RENAMEONCOLLISION;
        }
        operation
            .SetOperationFlags(flags)
            .map_err(|error| error.message().to_string())?;
        if let Some(hwnd) = owner {
            let _ = operation.SetOwnerWindow(HWND(hwnd as *mut _));
        }
        let dest_wide = crate::storage::wide(dest);
        let target: IShellItem = SHCreateItemFromParsingName(PCWSTR(dest_wide.as_ptr()), None)
            .map_err(|_| format!("{dest} is not a folder Windows can open."))?;
        let mut queued = 0usize;
        let mut missing = Vec::new();
        let mut expected = Vec::with_capacity(sources.len());
        let mut reserved = Vec::new();
        for source in sources {
            let wide = crate::storage::wide(source);
            let item: Result<IShellItem, _> =
                SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None);
            let Ok(item) = item else {
                missing.push(item_name(source).to_string());
                continue;
            };
            let queued_ok = if copy {
                operation.CopyItem(&item, &target, PCWSTR::null(), None)
            } else {
                operation.MoveItem(&item, &target, PCWSTR::null(), None)
            };
            if queued_ok.is_ok() {
                queued += 1;
                let landed =
                    ops::destination_for(dest, item_name(source), rename_on_collision, &reserved);
                reserved.push(landed.clone());
                expected.push(landed);
            }
        }
        if queued == 0 {
            return Err(if missing.is_empty() {
                "Nothing could be queued.".to_string()
            } else {
                format!("Couldn't find {}.", missing.join(", "))
            });
        }
        let performed = operation.PerformOperations();
        let aborted = operation
            .GetAnyOperationsAborted()
            .map(|value| value.as_bool())
            .unwrap_or(false)
            || CANCEL.load(Ordering::Relaxed);
        if let Err(error) = performed {
            if !aborted {
                return Err(error.message().to_string());
            }
        }
        let created = expected
            .into_iter()
            .filter(|path| walk::stat(path).is_some())
            .collect();
        Ok((created, aborted))
    })?
}

#[cfg(windows)]
struct Unadvise(windows::Win32::UI::Shell::IFileOperation, u32);

#[cfg(windows)]
impl Drop for Unadvise {
    fn drop(&mut self) {
        let _ = unsafe { self.0.Unadvise(self.1) };
    }
}

#[cfg(windows)]
fn item_name(path: &str) -> &str {
    path.trim_end_matches(['\\', '/'])
        .rsplit(['\\', '/'])
        .next()
        .unwrap_or(path)
}

#[cfg(windows)]
#[windows::core::implement(
    windows::Win32::UI::Shell::IFileOperationProgressSink,
    windows::Win32::UI::Shell::IOperationsProgressDialog
)]
struct TransferSink {
    reporter: std::sync::Arc<Reporter>,
}

#[cfg(windows)]
impl windows::Win32::UI::Shell::IFileOperationProgressSink_Impl for TransferSink_Impl {
    fn StartOperations(&self) -> windows::core::Result<()> {
        self.stop_if_cancelled()
    }

    fn FinishOperations(&self, _result: windows::core::HRESULT) -> windows::core::Result<()> {
        Ok(())
    }

    fn PreRenameItem(
        &self,
        _flags: u32,
        item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _new_name: &windows::core::PCWSTR,
    ) -> windows::core::Result<()> {
        self.watch_item(item)
    }

    fn PostRenameItem(
        &self,
        _flags: u32,
        _item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _new_name: &windows::core::PCWSTR,
        _result: windows::core::HRESULT,
        _created: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn PreMoveItem(
        &self,
        _flags: u32,
        item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _dest: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _new_name: &windows::core::PCWSTR,
    ) -> windows::core::Result<()> {
        self.watch_item(item)
    }

    fn PostMoveItem(
        &self,
        _flags: u32,
        item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _dest: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _new_name: &windows::core::PCWSTR,
        result: windows::core::HRESULT,
        _created: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        self.after_item(item, result);
        Ok(())
    }

    fn PreCopyItem(
        &self,
        _flags: u32,
        item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _dest: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _new_name: &windows::core::PCWSTR,
    ) -> windows::core::Result<()> {
        self.watch_item(item)
    }

    fn PostCopyItem(
        &self,
        _flags: u32,
        item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _dest: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _new_name: &windows::core::PCWSTR,
        result: windows::core::HRESULT,
        _created: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        self.after_item(item, result);
        Ok(())
    }

    fn PreDeleteItem(
        &self,
        _flags: u32,
        item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        self.watch_item(item)
    }

    fn PostDeleteItem(
        &self,
        _flags: u32,
        _item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        result: windows::core::HRESULT,
        created: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        if self.reporter.kind == "recycle" && result.is_ok() {
            // Use the shell's actual $R item, never an older entry with the same original name.
            let id = shell_name(created, windows::Win32::UI::Shell::SIGDN_FILESYSPATH);
            self.reporter.edit("running", false, |live| {
                live.files_done += 1;
                if !id.is_empty() {
                    live.recycled_ids.push(id);
                }
            });
        }
        Ok(())
    }

    fn PreNewItem(
        &self,
        _flags: u32,
        _dest: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _new_name: &windows::core::PCWSTR,
    ) -> windows::core::Result<()> {
        self.stop_if_cancelled()
    }

    fn PostNewItem(
        &self,
        _flags: u32,
        _dest: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _new_name: &windows::core::PCWSTR,
        _template: &windows::core::PCWSTR,
        _attributes: u32,
        _result: windows::core::HRESULT,
        _created: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn UpdateProgress(&self, work_total: u32, work_so_far: u32) -> windows::core::Result<()> {
        self.stop_if_cancelled()?;
        self.reporter.edit("running", false, |live| {
            if live.heard_dialog {
                return;
            }
            apply_work(live, u64::from(work_so_far), u64::from(work_total));
        });
        Ok(())
    }

    fn ResetTimer(&self) -> windows::core::Result<()> {
        Ok(())
    }

    fn PauseTimer(&self) -> windows::core::Result<()> {
        Ok(())
    }

    fn ResumeTimer(&self) -> windows::core::Result<()> {
        Ok(())
    }
}

#[cfg(windows)]
impl windows::Win32::UI::Shell::IOperationsProgressDialog_Impl for TransferSink_Impl {
    fn StartProgressDialog(
        &self,
        _owner: windows::Win32::Foundation::HWND,
        _flags: u32,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn StopProgressDialog(&self) -> windows::core::Result<()> {
        Ok(())
    }

    fn SetOperation(
        &self,
        _action: windows::Win32::UI::Shell::SPACTION,
    ) -> windows::core::Result<()> {
        Ok(())
    }

    fn SetMode(&self, _mode: u32) -> windows::core::Result<()> {
        Ok(())
    }

    fn UpdateProgress(
        &self,
        points_current: u64,
        points_total: u64,
        size_current: u64,
        size_total: u64,
        items_current: u64,
        items_total: u64,
    ) -> windows::core::Result<()> {
        self.stop_if_cancelled()?;
        self.reporter.edit("running", false, |live| {
            live.heard_dialog = true;
            if size_total > 0 {
                live.shell_bytes = true;
                live.bytes_total = size_total;
                note_speed(live, size_current.min(size_total), Instant::now());
            } else {
                apply_work(live, points_current, points_total);
            }
            if items_total > 0 {
                live.shell_items = true;
                live.files_total = items_total;
                live.files_done = items_current.min(items_total);
            }
        });
        Ok(())
    }

    fn UpdateLocations(
        &self,
        _source: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        _target: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        self.watch_item(item)
    }

    fn ResetTimer(&self) -> windows::core::Result<()> {
        Ok(())
    }

    fn PauseTimer(&self) -> windows::core::Result<()> {
        Ok(())
    }

    fn ResumeTimer(&self) -> windows::core::Result<()> {
        Ok(())
    }

    fn GetMilliseconds(&self, elapsed: *mut u64, remaining: *mut u64) -> windows::core::Result<()> {
        let live = lock(&self.reporter.live);
        if !elapsed.is_null() {
            unsafe { *elapsed = live.started.elapsed().as_millis() as u64 };
        }
        if !remaining.is_null() {
            let left = live.bytes_total.saturating_sub(live.bytes_done);
            let ms = if live.speed > 1.0 {
                (left as f64 / live.speed * 1000.0) as u64
            } else {
                0
            };
            unsafe { *remaining = ms };
        }
        Ok(())
    }

    fn GetOperationStatus(
        &self,
    ) -> windows::core::Result<windows::Win32::UI::Shell::PropertiesSystem::PDOPSTATUS> {
        use windows::Win32::UI::Shell::PropertiesSystem::{PDOPS_CANCELLED, PDOPS_RUNNING};
        if CANCEL.load(Ordering::Relaxed) {
            Ok(PDOPS_CANCELLED)
        } else {
            Ok(PDOPS_RUNNING)
        }
    }
}

#[cfg(windows)]
impl TransferSink_Impl {
    fn stop_if_cancelled(&self) -> windows::core::Result<()> {
        let cancelled = if self.reporter.kind == "recycle" {
            self.reporter.recycle_cancelled()
        } else {
            CANCEL.load(Ordering::Relaxed)
        };
        if cancelled {
            Err(windows::core::Error::new(
                windows::core::HRESULT(0x8007_04C7u32 as i32),
                "Cancelled",
            ))
        } else {
            Ok(())
        }
    }

    fn watch_item(
        &self,
        item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    ) -> windows::core::Result<()> {
        self.stop_if_cancelled()?;
        let name = shell_name(item, windows::Win32::UI::Shell::SIGDN_NORMALDISPLAY);
        if !name.is_empty() {
            self.reporter
                .edit("running", false, |live| live.current = name);
        }
        Ok(())
    }

    fn after_item(
        &self,
        item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
        result: windows::core::HRESULT,
    ) {
        if !result.is_ok() || is_folder(item) {
            return;
        }
        self.reporter.edit("running", false, |live| {
            if live.shell_items {
                return;
            }
            live.files_done = live.files_done.saturating_add(1);
        });
    }
}

#[cfg(windows)]
fn shell_name(
    item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>,
    format: windows::Win32::UI::Shell::SIGDN,
) -> String {
    use windows::Win32::System::Com::CoTaskMemFree;

    let Some(item) = item.as_ref() else {
        return String::new();
    };
    let Ok(raw) = (unsafe { item.GetDisplayName(format) }) else {
        return String::new();
    };
    let name = unsafe { raw.to_string() }.unwrap_or_default();
    unsafe { CoTaskMemFree(Some(raw.0 as *const _)) };
    name
}

#[cfg(windows)]
fn is_folder(item: windows::core::Ref<'_, windows::Win32::UI::Shell::IShellItem>) -> bool {
    use windows::Win32::System::SystemServices::SFGAO_FOLDER;

    let Some(item) = item.as_ref() else {
        return false;
    };
    let Ok(flags) = (unsafe { item.GetAttributes(SFGAO_FOLDER) }) else {
        return false;
    };
    flags.0 & SFGAO_FOLDER.0 != 0
}

#[cfg(test)]
mod tests {
    use super::{Live, bytes_from_work, note_speed};
    use std::time::{Duration, Instant};

    #[test]
    fn bytes_from_work_scales_and_clamps() {
        assert_eq!(bytes_from_work(1000, 4, 1), 250);
        assert_eq!(bytes_from_work(1000, 0, 1), 0);
        assert_eq!(bytes_from_work(10, 3, 9), 10);
        assert_eq!(bytes_from_work(u64::MAX / 2, 100, 50), u64::MAX / 4);
    }

    #[test]
    fn speed_tracks_bytes_and_ignores_a_pause() {
        let mut live = Live::default();
        live.last_at = Instant::now() - Duration::from_millis(1000);
        live.last_bytes = 0;
        note_speed(&mut live, 1_000_000, Instant::now());
        assert!(
            live.speed > 900_000.0 && live.speed < 1_100_000.0,
            "{}",
            live.speed
        );
        let paused = live.speed;
        let next = live.bytes_done + 5_000_000;
        live.last_at = Instant::now() - Duration::from_secs(5);
        note_speed(&mut live, next, Instant::now());
        assert_eq!(live.speed, paused);
    }

    #[test]
    fn progress_uses_camel_case() {
        let progress = super::TransferProgress {
            id: 1,
            phase: "running".into(),
            kind: "copy".into(),
            dest: "D:\\Docs".into(),
            current: "notes.txt".into(),
            files_done: 1,
            files_total: 4,
            bytes_done: 10,
            bytes_total: 40,
            bytes_per_second: 5.0,
            fraction: 0.25,
            aborted: false,
            failed: false,
            paused: false,
            error: None,
        };
        let json = serde_json::to_string(&progress).unwrap();
        assert!(json.contains("\"bytesPerSecond\":5.0"));
        assert!(!json.contains("bytes_per_second"));
    }
}
