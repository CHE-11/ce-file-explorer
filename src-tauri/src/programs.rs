//! Discover launchable desktop programs without scanning installation directories.
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize, Serialize)]
pub struct Program {
    name: String,
    path: String,
}

#[tauri::command]
pub async fn installed_programs() -> Result<Vec<Program>, String> {
    tauri::async_runtime::spawn_blocking(discover)
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(windows)]
fn discover() -> Result<Vec<Program>, String> {
    use std::os::windows::process::CommandExt;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};

    let powershell = std::path::PathBuf::from(
        std::env::var_os("SystemRoot").ok_or("Windows directory is unavailable")?,
    )
    .join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let mut child = Command::new(powershell)
        .args([
            "-NoLogo",
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            include_str!("programs.ps1"),
        ])
        .creation_flags(0x08000000) // CREATE_NO_WINDOW
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Could not discover programs: {error}"))?;

    // Drain both pipes while waiting so a large program catalog cannot block exit.
    let stdout = child.stdout.take().ok_or("Missing program output")?;
    let stderr = child.stderr.take().ok_or("Missing program error output")?;
    let read = |mut pipe: Box<dyn std::io::Read + Send>| {
        std::thread::spawn(move || {
            let mut bytes = Vec::new();
            pipe.read_to_end(&mut bytes).map(|_| bytes)
        })
    };
    let output = read(Box::new(stdout));
    let errors = read(Box::new(stderr));
    let started = Instant::now();
    let status = loop {
        if let Some(status) = child.try_wait().map_err(|error| error.to_string())? {
            break status;
        }
        if started.elapsed() > Duration::from_secs(30) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Program discovery timed out. Please retry.".into());
        }
        std::thread::sleep(Duration::from_millis(50));
    };
    let bytes = output
        .join()
        .map_err(|_| "Program discovery reader failed")?
        .map_err(|error| error.to_string())?;
    let _ = errors.join();
    if !status.success() {
        return Err(
            "Windows could not list programs. Please retry or browse for a program.".into(),
        );
    }
    serde_json::from_slice(&bytes).map_err(|error| format!("Could not read program list: {error}"))
}

#[cfg(not(windows))]
fn discover() -> Result<Vec<Program>, String> {
    Ok(Vec::new())
}
