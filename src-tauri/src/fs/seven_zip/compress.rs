use super::{Command, Path, TransferManager, executable};
use crate::fs::transfer::JobControl;
use std::io::Read;
use std::process::Stdio;
use std::time::{Duration, Instant};

pub(super) fn run(
    app: Option<&tauri::AppHandle>,
    manager: &TransferManager,
    dest: &Path,
    paths: &[&Path],
) -> Result<(), String> {
    let mut job = manager.begin_job(app, "sevenZip", &dest.to_string_lossy());
    if !job.acquire_slot() {
        return Ok(());
    }
    let result = compress(&job.control, dest, paths);
    job.complete(
        matches!(result, Ok(false)),
        result.is_err(),
        result.clone().err(),
    );
    result.map(|_| ())
}

fn compress(job: &JobControl, dest: &Path, paths: &[&Path]) -> Result<bool, String> {
    let exe = executable("7z.exe")?;
    let parent = dest.parent().unwrap();
    // Never let 7-Zip's update mode touch an archive created while queued.
    let staging = parent.join(format!(".ce-7z-{}-{}", std::process::id(), job.id));
    std::fs::create_dir(&staging).map_err(|e| e.to_string())?;
    let archive = staging.join(dest.file_name().unwrap());
    let mut command = Command::new(exe);
    command
        .current_dir(parent)
        .args(["a", "-bsp1", "-bse1", "-bb1", "-sccUTF-8", "--"])
        .arg(&archive)
        .args(paths)
        .stdin(Stdio::null())
        .stdout(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    let result = monitor(job, &mut command).and_then(|success| {
        if !success || job.is_cancelled() {
            return Ok(false);
        }
        publish(&archive, dest).map_err(|e| format!("Cannot save {}: {e}", dest.display()))?;
        Ok(true)
    });
    if !matches!(result, Ok(true)) {
        let _ = std::fs::remove_file(&archive);
    }
    let _ = std::fs::remove_dir(staging);
    result
}

#[cfg(windows)]
fn publish(source: &Path, dest: &Path) -> std::io::Result<()> {
    use windows::{Win32::Storage::FileSystem::MoveFileW, core::HSTRING};
    // MoveFileW fails if another job claimed the destination first.
    unsafe { MoveFileW(&HSTRING::from(source), &HSTRING::from(dest)) }
        .map_err(std::io::Error::other)
}

#[cfg(not(windows))]
fn publish(source: &Path, dest: &Path) -> std::io::Result<()> {
    std::fs::hard_link(source, dest)?;
    std::fs::remove_file(source)
}

fn monitor(job: &JobControl, command: &mut Command) -> Result<bool, String> {
    job.set_phase("measuring", Some("Scanning files".into()), true);
    let mut child = command.spawn().map_err(|e| format!("7-Zip: {e}"))?;
    let stdout = child.stdout.take().unwrap();
    // Keep cancellation responsive even when scanning or the pipe is idle.
    let status = std::thread::scope(|scope| {
        scope.spawn(move || read_progress(stdout, job));
        loop {
            if job.is_cancelled() {
                let _ = child.kill();
                return child.wait();
            }
            match child.try_wait() {
                Ok(Some(status)) => return Ok(status),
                Ok(None) => std::thread::sleep(Duration::from_millis(80)),
                Err(error) => {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err(error);
                }
            }
        }
    })
    .map_err(|e| format!("7-Zip: {e}"))?;
    if job.is_cancelled() {
        return Ok(false);
    }
    match status.code() {
        Some(0) => Ok(true),
        Some(1) => Err("7-Zip could not include all files. Archive discarded.".into()),
        _ => Err(format!("7-Zip compression failed ({status}).")),
    }
}

fn read_progress(stdout: impl Read, job: &JobControl) {
    use super::output_parser::{Update, parse};
    let mut started = Instant::now();
    parse(stdout, |update| match update {
        Update::Totals(count, bytes) => job.set_totals(count, bytes, true),
        Update::Started => {
            started = Instant::now();
            job.set_phase("running", Some("Compressing".into()), true);
        }
        Update::Progress(percent, files, name) => {
            job.archive_progress(percent, files, name, started.elapsed());
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[ignore = "requires installed 7-Zip CLI"]
    fn quick_compression() {
        use std::fs;
        let root = std::env::current_dir()
            .unwrap()
            .join(format!("target/quick 7z {}", std::process::id()));
        fs::create_dir_all(&root).unwrap();
        let file = root.join("sample data.bin");
        let mut seed = 1u32;
        let data: Vec<_> = (0..8_388_608)
            .map(|_| {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                (seed >> 24) as u8
            })
            .collect();
        fs::write(&file, data).unwrap();
        let manager = TransferManager::default();
        for ext in ["7z", "zip"] {
            let dest = root.join(format!("archive.{ext}"));
            let job = manager.begin_job(None, "sevenZip", &dest.to_string_lossy());
            assert!(compress(&job.control, &dest, &[&file]).unwrap());
            let snapshot = job.control.archive_snapshot();
            assert_eq!(snapshot.1, 8_388_608, "{snapshot:?}");
            if ext == "7z" {
                assert!(snapshot.0.is_some_and(|p| p > 0.0), "{snapshot:?}");
            }
            assert!(
                Command::new(executable("7z.exe").unwrap())
                    .arg("t")
                    .arg(&dest)
                    .output()
                    .unwrap()
                    .status
                    .success()
            );
            fs::remove_file(dest).unwrap();
        }
        fs::remove_file(file).unwrap();
        fs::remove_dir(root).unwrap();
    }
}
