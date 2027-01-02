//! Runs a Quick Look file with a user command and streams its output.

use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, State};

const OUTPUT_EVENT: &str = "code-run-output";
const EXIT_EVENT: &str = "code-run-exit";
const MAX_COMMAND: usize = 2000;
const READ_CHUNK: usize = 4096;

#[derive(Default)]
pub struct CodeRunner {
    next_id: AtomicU64,
    session: Mutex<Option<Session>>,
}

struct Session {
    id: String,
    child: Child,
    stdin: Option<ChildStdin>,
    stop: Arc<AtomicBool>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeRunStarted {
    pub id: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CodeRunOutput {
    id: String,
    stream: &'static str,
    text: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CodeRunExit {
    id: String,
    code: Option<i32>,
    error: Option<String>,
}

impl CodeRunner {
    fn lock(&self) -> std::sync::MutexGuard<'_, Option<Session>> {
        self.session.lock().unwrap_or_else(|error| error.into_inner())
    }
}

/// Starts `command` for `path`. A run already going is stopped first.
#[tauri::command]
pub async fn code_run_start(
    app: AppHandle,
    runner: State<'_, CodeRunner>,
    path: String,
    command: String,
) -> Result<CodeRunStarted, String> {
    let path = path.trim().to_string();
    let command = command.trim().to_string();
    if command.is_empty() {
        return Err("The run command is empty.".into());
    }
    if command.len() > MAX_COMMAND || command.contains('\0') {
        return Err("The run command is too long.".into());
    }
    let file = PathBuf::from(&path);
    if path.contains("::") || !file.is_file() {
        return Err("That file cannot be run.".into());
    }
    let folder = file
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .map(Path::to_path_buf)
        .ok_or_else(|| "That file has no folder to run in.".to_string())?;

    stop_locked(&mut runner.lock());

    let id = format!("run-{}", runner.next_id.fetch_add(1, Ordering::Relaxed) + 1);
    let mut child = spawn_command(&command, &folder)?;
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let stdin = child.stdin.take();
    let stop = Arc::new(AtomicBool::new(false));

    if let Some(stdout) = stdout {
        pump(app.clone(), id.clone(), "stdout", stdout, Arc::clone(&stop));
    }
    if let Some(stderr) = stderr {
        pump(app.clone(), id.clone(), "stderr", stderr, Arc::clone(&stop));
    }

    *runner.lock() = Some(Session {
        id: id.clone(),
        child,
        stdin,
        stop: Arc::clone(&stop),
    });

    let waiter = app.clone();
    let wait_id = id.clone();
    thread::spawn(move || wait_for_exit(waiter, wait_id));

    Ok(CodeRunStarted { id })
}

#[tauri::command]
pub fn code_run_stop(runner: State<'_, CodeRunner>) -> Result<(), String> {
    stop_locked(&mut runner.lock());
    Ok(())
}

#[tauri::command]
pub fn code_run_input(runner: State<'_, CodeRunner>, text: String) -> Result<(), String> {
    let mut session = runner.lock();
    let Some(active) = session.as_mut() else {
        return Err("Nothing is running.".into());
    };
    let Some(stdin) = active.stdin.as_mut() else {
        return Err("This run is not taking input.".into());
    };
    stdin
        .write_all(text.as_bytes())
        .and_then(|_| stdin.flush())
        .map_err(|error| format!("Couldn't send input: {error}"))
}

fn spawn_command(command: &str, folder: &Path) -> Result<Child, String> {
    let mut process = Command::new("cmd.exe");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // The runner already quotes paths. Let cmd /S strip only the outer quotes
        // without Rust escaping the quotes inside the command line.
        process
            .args(["/D", "/V:OFF", "/S", "/C"])
            .raw_arg(format!(r#""{command}""#))
            .creation_flags(0x08000000); // CREATE_NO_WINDOW
    }
    #[cfg(not(windows))]
    process.arg("/C").arg(command);
    process
        .current_dir(folder)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Couldn't start the command: {error}"))
}

fn pump(
    app: AppHandle,
    id: String,
    stream: &'static str,
    mut pipe: impl Read + Send + 'static,
    stop: Arc<AtomicBool>,
) {
    thread::spawn(move || {
        let mut pending = Vec::new();
        let mut buf = [0u8; READ_CHUNK];
        loop {
            if stop.load(Ordering::Relaxed) {
                break;
            }
            match pipe.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => {
                    let text = decode_chunk(&mut pending, &buf[..n]);
                    if !text.is_empty() {
                        let _ = app.emit(
                            OUTPUT_EVENT,
                            CodeRunOutput {
                                id: id.clone(),
                                stream,
                                text,
                            },
                        );
                    }
                }
                Err(_) => break,
            }
        }
        if !pending.is_empty() {
            let text = String::from_utf8_lossy(&pending).into_owned();
            if !text.is_empty() {
                let _ = app.emit(
                    OUTPUT_EVENT,
                    CodeRunOutput {
                        id,
                        stream,
                        text,
                    },
                );
            }
        }
    });
}

fn wait_for_exit(app: AppHandle, id: String) {
    loop {
        let finished = {
            let runner = tauri::Manager::state::<CodeRunner>(&app);
            let mut session = runner.lock();
            match session.as_mut() {
                Some(active) if active.id == id => match active.child.try_wait() {
                    Ok(Some(status)) => {
                        active.stdin.take();
                        Some(Ok(status.code()))
                    }
                    Ok(None) => None,
                    Err(error) => Some(Err(error.to_string())),
                },
                _ => Some(Ok(None)),
            }
        };
        match finished {
            None => thread::sleep(Duration::from_millis(40)),
            Some(result) => {
                let (code, error) = match result {
                    Ok(code) => (code, None),
                    Err(error) => (None, Some(error)),
                };
                let runner = tauri::Manager::state::<CodeRunner>(&app);
                let mut session = runner.lock();
                if session.as_ref().is_some_and(|active| active.id == id) {
                    *session = None;
                }
                let _ = app.emit(EXIT_EVENT, CodeRunExit { id, code, error });
                return;
            }
        }
    }
}

fn stop_locked(session: &mut Option<Session>) {
    let Some(mut active) = session.take() else {
        return;
    };
    active.stop.store(true, Ordering::Relaxed);
    active.stdin.take();
    kill_tree(active.child.id());
    let _ = active.child.kill();
    let _ = active.child.wait();
}

fn kill_tree(pid: u32) {
    let mut command = Command::new("taskkill.exe");
    command
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let _ = command.status();
}

fn decode_chunk(pending: &mut Vec<u8>, chunk: &[u8]) -> String {
    pending.extend_from_slice(chunk);
    match std::str::from_utf8(pending) {
        Ok(text) => {
            let out = text.to_string();
            pending.clear();
            out
        }
        Err(error) => {
            let valid = error.valid_up_to();
            if valid == 0 && pending.len() >= 4 {
                let out = String::from_utf8_lossy(pending).into_owned();
                pending.clear();
                out
            } else if valid == 0 {
                String::new()
            } else {
                let out = String::from_utf8_lossy(&pending[..valid]).into_owned();
                pending.drain(..valid);
                out
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::decode_chunk;

    #[cfg(windows)]
    #[test]
    fn runs_quoted_script_paths() {
        let dir = std::env::temp_dir().join(format!("ce quick look & run-{}", std::process::id()));
        std::fs::create_dir(&dir).unwrap();
        for (name, script, runner) in [
            (
                "sample.ps1",
                "Write-Output 'script ran'",
                "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ",
            ),
            ("sample.cmd", "@echo script ran", ""),
        ] {
            let path = dir.join(name);
            std::fs::write(&path, script).unwrap();
            let command = format!(r#"{runner}"{}""#, path.display());
            let output = super::spawn_command(&command, &dir)
                .unwrap()
                .wait_with_output()
                .unwrap();
            std::fs::remove_file(path).unwrap();
            assert!(
                output.status.success(),
                "{command}: {}",
                String::from_utf8_lossy(&output.stderr)
            );
            assert_eq!(String::from_utf8_lossy(&output.stdout).trim(), "script ran");
        }
        std::fs::remove_dir(dir).unwrap();
    }

    #[test]
    fn decode_keeps_a_split_utf8_character() {
        let mut pending = Vec::new();
        assert_eq!(decode_chunk(&mut pending, &[0xE2, 0x82]), "");
        assert_eq!(decode_chunk(&mut pending, &[0xAC]), "€");
        assert!(pending.is_empty());
    }
}
