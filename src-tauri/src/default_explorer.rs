//! Registers this app as the program that opens filesystem folders and drives.
//!
//! Windows has no default-file-explorer setting. Double-clicking a folder uses
//! the `Directory` class, and a drive uses `Drive`. Each class's default verb
//! is `none`, which means Explorer. Pointing that verb at `open`, and `open`
//! at this executable, makes ShellExecute launch us. The `Folder` class is
//! left alone: it also covers Control Panel and other virtual folders.
//!
//! Registration is per Windows account (`HKCU\Software\Classes`) and does not
//! need an administrator. Win+E and the File Explorer taskbar button launch
//! `explorer.exe` directly and do not follow this registration.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};

const CLASSES: [&str; 2] = ["Directory", "Drive"];
const VERB: &str = "open";
const EVENT: &str = "default-explorer-open";

/// Whether this copy opens folders and drives for the current Windows account.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DefaultExplorerStatus {
    /// Folders and drives both open with this copy.
    pub registered: bool,
    /// This copy owns at least one of those registrations.
    pub owned: bool,
    /// The folder command currently registered, or empty when Windows Explorer still handles folders.
    pub command: String,
}

/// A folder Windows asked the app to open. `select` is a file to highlight inside it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchRequest {
    pub folder: String,
    pub select: Option<String>,
}

/// Folders passed on the command line, waiting for the window to open them.
pub struct LaunchQueue {
    pending: Mutex<Vec<LaunchRequest>>,
}

impl LaunchQueue {
    pub fn capture() -> Self {
        Self::from_args(&std::env::args().collect::<Vec<_>>())
    }

    fn from_args(args: &[String]) -> Self {
        Self {
            pending: Mutex::new(requests_from_args(args)),
        }
    }

    pub fn push(&self, args: &[String], cwd: &Path) {
        self.lock().extend(requests_in(args, Some(cwd)));
    }

    pub fn drain(&self) -> Vec<LaunchRequest> {
        std::mem::take(&mut *self.lock())
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, Vec<LaunchRequest>> {
        self.pending
            .lock()
            .unwrap_or_else(|error| error.into_inner())
    }
}

/// A second process was started to open a folder. Keep this window and open it here.
pub fn accept_launch(app: &AppHandle, args: &[String], cwd: &str) {
    if let Some(queue) = app.try_state::<LaunchQueue>() {
        queue.push(args, Path::new(cwd));
    }
    let _ = app.emit(EVENT, ());
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

pub fn status() -> DefaultExplorerStatus {
    let exe = current_executable().ok();
    inspect(exe.as_deref())
}

pub fn set_registered(enabled: bool) -> Result<DefaultExplorerStatus, String> {
    let exe = current_executable()?;
    if enabled {
        register(&exe)?;
    } else {
        unregister(&exe)?;
    }
    notify_shell();
    Ok(inspect(Some(&exe)))
}

fn current_executable() -> Result<PathBuf, String> {
    std::env::current_exe()
        .map(|path| PathBuf::from(plain_path(&path)))
        .map_err(|error| format!("Could not find this application. {error}"))
}

fn inspect(exe: Option<&Path>) -> DefaultExplorerStatus {
    let mut command = String::new();
    let mut owned = 0;
    let mut complete = 0;
    for class in CLASSES {
        let class_command = read_command(class);
        let ours = exe.is_some_and(|exe| command_targets(exe, &class_command));
        let verb_open = read_verb(class).is_some_and(|verb| verb.eq_ignore_ascii_case(VERB));
        if command.is_empty() && !class_command.is_empty() {
            command = class_command;
        }
        if ours {
            owned += 1;
        }
        if ours && verb_open {
            complete += 1;
        }
    }
    DefaultExplorerStatus {
        registered: complete == CLASSES.len(),
        owned: owned > 0,
        command,
    }
}

fn register(exe: &Path) -> Result<(), String> {
    let command = open_command(exe);
    let icon = plain_path(exe);
    for class in CLASSES {
        let shell = class_key(class, "shell");
        write_default(&shell, VERB)?;
        let open = class_key(class, r"shell\open");
        write_default(&open, "Open")?;
        write_value(&open, "Icon", &icon)?;
        delete_value(&open, "DelegateExecute")?;
        delete_subkey(&open, "DropTarget")?;
        let command_key = class_key(class, r"shell\open\command");
        write_default(&command_key, &command)?;
        delete_value(&command_key, "DelegateExecute")?;
    }
    Ok(())
}

fn unregister(exe: &Path) -> Result<(), String> {
    for class in CLASSES {
        let command = read_command(class);
        if !command_targets(exe, &command) {
            continue;
        }
        delete_subkey(&class_key(class, "shell"), "open")?;
        if read_verb(class).is_some_and(|verb| verb.eq_ignore_ascii_case(VERB)) {
            delete_default(&class_key(class, "shell"))?;
        }
    }
    Ok(())
}

fn class_key(class: &str, rest: &str) -> String {
    format!(r"Software\Classes\{class}\{rest}")
}

fn read_verb(class: &str) -> Option<String> {
    read_default(&class_key(class, "shell"))
}

fn read_command(class: &str) -> String {
    read_default(&class_key(class, r"shell\open\command")).unwrap_or_default()
}

fn open_command(exe: &Path) -> String {
    format!("\"{}\" \"%1\"", plain_path(exe))
}

fn command_targets(exe: &Path, command: &str) -> bool {
    command_executable(command).is_some_and(|registered| same_path(&registered, &plain_path(exe)))
}

fn command_executable(command: &str) -> Option<String> {
    let command = command.trim();
    if command.is_empty() {
        return None;
    }
    if let Some(rest) = command.strip_prefix('"') {
        let end = rest.find('"')?;
        let path = rest[..end].trim();
        return (!path.is_empty()).then(|| path.to_string());
    }
    let end = command.find(' ').unwrap_or(command.len());
    let path = command[..end].trim();
    (!path.is_empty()).then(|| path.to_string())
}

fn same_path(left: &str, right: &str) -> bool {
    plain_path(Path::new(left)).eq_ignore_ascii_case(&plain_path(Path::new(right)))
}

fn plain_path(path: &Path) -> String {
    let text = path.to_string_lossy();
    let text = text
        .strip_prefix(r"\\?\UNC\")
        .map(|rest| format!(r"\\{rest}"))
        .unwrap_or_else(|| text.strip_prefix(r"\\?\").unwrap_or(&text).to_string());
    text.replace('/', "\\")
}

/// Paths from a command line. The first argument is the executable.
fn requests_from_args(args: &[String]) -> Vec<LaunchRequest> {
    requests_in(args, None)
}

fn requests_in(args: &[String], cwd: Option<&Path>) -> Vec<LaunchRequest> {
    args.iter()
        .skip(1)
        .filter_map(|arg| request_from_arg(arg, cwd))
        .collect()
}

fn request_from_arg(arg: &str, cwd: Option<&Path>) -> Option<LaunchRequest> {
    let raw = candidate(arg)?;
    let path = prepare_path(&raw, cwd);
    if !is_absolute(&path) {
        return None;
    }
    match std::fs::metadata(&path) {
        Ok(meta) if meta.is_dir() => Some(LaunchRequest {
            folder: crate::fs::list::normalize_path(&path),
            select: None,
        }),
        Ok(_) => {
            let folder = crate::fs::list::parent_of(&path)?;
            Some(LaunchRequest {
                folder,
                select: Some(crate::fs::list::normalize_path(&path)),
            })
        }
        Err(_) => Some(LaunchRequest {
            folder: crate::fs::list::normalize_path(&path),
            select: None,
        }),
    }
}

fn candidate(arg: &str) -> Option<String> {
    let arg = arg.trim().trim_matches('"');
    if arg.is_empty() || arg == "--" {
        return None;
    }
    if let Some(rest) = arg.strip_prefix("/select,") {
        return Some(rest.trim().trim_matches('"').to_string());
    }
    if let Some(rest) = arg.strip_prefix("/e,") {
        return Some(rest.trim().trim_matches('"').to_string());
    }
    if arg.starts_with('-') || arg.starts_with('/') {
        return None;
    }
    if let Some(path) = from_file_url(arg) {
        return Some(path);
    }
    Some(arg.to_string())
}

fn from_file_url(arg: &str) -> Option<String> {
    let rest = arg.strip_prefix("file:")?;
    let rest = percent_decode(rest.trim_start_matches('/'));
    if rest.len() >= 2 && rest.as_bytes()[1] == b':' {
        return Some(rest);
    }
    if let Some(path) = rest.strip_prefix("localhost/") {
        return Some(path.to_string());
    }
    if rest.is_empty() {
        return None;
    }
    Some(format!(r"\\{rest}"))
}

fn percent_decode(value: &str) -> String {
    let bytes = value.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'%' && index + 2 < bytes.len() {
            if let Ok(byte) = u8::from_str_radix(&value[index + 1..index + 3], 16) {
                out.push(byte);
                index += 3;
                continue;
            }
        }
        out.push(bytes[index]);
        index += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn prepare_path(raw: &str, cwd: Option<&Path>) -> String {
    let stripped = strip_verbatim(raw);
    let normalized = crate::fs::list::normalize_path(&stripped);
    if is_absolute(&normalized) {
        return normalized;
    }
    let base = cwd
        .map(Path::to_path_buf)
        .or_else(|| std::env::current_dir().ok());
    match base {
        Some(base) => crate::fs::list::normalize_path(&base.join(normalized).to_string_lossy()),
        None => normalized,
    }
}

fn strip_verbatim(path: &str) -> String {
    let path = path.trim().trim_matches('"');
    if let Some(rest) = path.strip_prefix(r"\\?\UNC\") {
        return format!(r"\\{rest}");
    }
    if let Some(rest) = path.strip_prefix(r"\\?\") {
        return rest.to_string();
    }
    path.to_string()
}

fn is_absolute(path: &str) -> bool {
    let bytes = path.as_bytes();
    (bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':')
        || path.starts_with(r"\\")
}

#[cfg(windows)]
fn notify_shell() {
    use windows::Win32::UI::Shell::{SHCNE_ASSOCCHANGED, SHCNF_IDLIST, SHChangeNotify};

    unsafe {
        SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None);
    }
}

#[cfg(not(windows))]
fn notify_shell() {}

#[cfg(windows)]
mod registry {
    use windows::Win32::Foundation::{ERROR_FILE_NOT_FOUND, ERROR_MORE_DATA, ERROR_PATH_NOT_FOUND};
    use windows::Win32::System::Registry::{
        HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_WRITE, REG_OPTION_NON_VOLATILE, REG_SZ, RegCloseKey,
        RegCreateKeyExW, RegDeleteTreeW, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW,
        RegSetValueExW,
    };
    use windows::core::PCWSTR;

    use crate::storage::{from_wide, wide};

    const DELETE_ACCESS: u32 = 0x0001_0000;

    pub(super) fn read_default(path: &str) -> Option<String> {
        let key = open_existing(path, false)?;
        read_sz(key.0, None)
    }

    pub(super) fn write_default(path: &str, value: &str) -> Result<(), String> {
        let key = create(path)?;
        write_sz(key.0, None, value)
    }

    pub(super) fn write_value(path: &str, name: &str, value: &str) -> Result<(), String> {
        let key = create(path)?;
        write_sz(key.0, Some(name), value)
    }

    pub(super) fn delete_value(path: &str, name: &str) -> Result<(), String> {
        let Some(key) = open_existing(path, true) else {
            return Ok(());
        };
        let wide_name = wide(name);
        let status = unsafe { RegDeleteValueW(key.0, PCWSTR(wide_name.as_ptr())) };
        if missing(status) {
            Ok(())
        } else {
            Err(registry_error("clear", status))
        }
    }

    pub(super) fn delete_default(path: &str) -> Result<(), String> {
        let Some(key) = open_existing(path, true) else {
            return Ok(());
        };
        let status = unsafe { RegDeleteValueW(key.0, PCWSTR::null()) };
        if missing(status) {
            Ok(())
        } else {
            Err(registry_error("clear", status))
        }
    }

    pub(super) fn delete_subkey(path: &str, name: &str) -> Result<(), String> {
        let Some(key) = open_existing(path, true) else {
            return Ok(());
        };
        let wide_name = wide(name);
        let status = unsafe { RegDeleteTreeW(key.0, PCWSTR(wide_name.as_ptr())) };
        if missing(status) {
            Ok(())
        } else {
            Err(registry_error("remove", status))
        }
    }

    struct Key(HKEY);

    impl Drop for Key {
        fn drop(&mut self) {
            if !self.0.is_invalid() {
                unsafe {
                    let _ = RegCloseKey(self.0);
                }
            }
        }
    }

    fn create(path: &str) -> Result<Key, String> {
        let wide_path = wide(path);
        let mut handle = HKEY(std::ptr::null_mut());
        let status = unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(wide_path.as_ptr()),
                Some(0),
                PCWSTR::null(),
                REG_OPTION_NON_VOLATILE,
                access(true),
                None,
                &mut handle,
                None,
            )
        };
        if status.is_err() {
            return Err(registry_error("save", status));
        }
        Ok(Key(handle))
    }

    fn open_existing(path: &str, write: bool) -> Option<Key> {
        let wide_path = wide(path);
        let mut handle = HKEY(std::ptr::null_mut());
        let status = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                PCWSTR(wide_path.as_ptr()),
                None,
                access(write),
                &mut handle,
            )
        };
        if status.is_err() {
            return None;
        }
        Some(Key(handle))
    }

    fn access(write: bool) -> windows::Win32::System::Registry::REG_SAM_FLAGS {
        let flags = KEY_READ | KEY_WRITE;
        if write {
            flags | windows::Win32::System::Registry::REG_SAM_FLAGS(DELETE_ACCESS)
        } else {
            KEY_READ
        }
    }

    fn read_sz(key: HKEY, name: Option<&str>) -> Option<String> {
        let wide_name = name.map(wide);
        let name_ptr = wide_name
            .as_ref()
            .map(|value| PCWSTR(value.as_ptr()))
            .unwrap_or(PCWSTR::null());
        let mut kind = REG_SZ;
        let mut size = 0u32;
        let status = unsafe {
            RegQueryValueExW(key, name_ptr, None, Some(&mut kind), None, Some(&mut size))
        };
        if !(status.is_ok() || status == ERROR_MORE_DATA) || size == 0 || size > 32 * 1024 {
            return None;
        }
        let mut bytes = vec![0u8; size as usize];
        let mut size = size;
        let status = unsafe {
            RegQueryValueExW(
                key,
                name_ptr,
                None,
                Some(&mut kind),
                Some(bytes.as_mut_ptr()),
                Some(&mut size),
            )
        };
        if status.is_err() {
            return None;
        }
        let mut words = vec![0u16; size as usize / 2];
        for (index, word) in words.iter_mut().enumerate() {
            let offset = index * 2;
            if offset + 1 >= bytes.len() {
                break;
            }
            *word = u16::from_le_bytes([bytes[offset], bytes[offset + 1]]);
        }
        let text = from_wide(&words).trim().to_string();
        (!text.is_empty()).then_some(text)
    }

    fn write_sz(key: HKEY, name: Option<&str>, value: &str) -> Result<(), String> {
        let wide_name = name.map(wide);
        let name_ptr = wide_name
            .as_ref()
            .map(|value| PCWSTR(value.as_ptr()))
            .unwrap_or(PCWSTR::null());
        let wide_value = wide(value);
        let bytes = unsafe {
            std::slice::from_raw_parts(wide_value.as_ptr().cast::<u8>(), wide_value.len() * 2)
        };
        let status = unsafe { RegSetValueExW(key, name_ptr, Some(0), REG_SZ, Some(bytes)) };
        if status.is_err() {
            return Err(registry_error("save", status));
        }
        Ok(())
    }

    fn missing(status: windows::Win32::Foundation::WIN32_ERROR) -> bool {
        status.is_ok() || status == ERROR_FILE_NOT_FOUND || status == ERROR_PATH_NOT_FOUND
    }

    fn registry_error(action: &str, status: windows::Win32::Foundation::WIN32_ERROR) -> String {
        format!(
            "Could not {action} the default file explorer setting (error {}).",
            status.0
        )
    }
}

#[cfg(windows)]
use registry::{
    delete_default, delete_subkey, delete_value, read_default, write_default, write_value,
};

#[cfg(not(windows))]
fn read_default(_path: &str) -> Option<String> {
    None
}

#[cfg(not(windows))]
fn write_default(_path: &str, _value: &str) -> Result<(), String> {
    Err("ce-file-explorer can only be the default file explorer on Windows.".into())
}

#[cfg(not(windows))]
fn write_value(_path: &str, _name: &str, _value: &str) -> Result<(), String> {
    Err("ce-file-explorer can only be the default file explorer on Windows.".into())
}

#[cfg(not(windows))]
fn delete_value(_path: &str, _name: &str) -> Result<(), String> {
    Ok(())
}

#[cfg(not(windows))]
fn delete_default(_path: &str) -> Result<(), String> {
    Ok(())
}

#[cfg(not(windows))]
fn delete_subkey(_path: &str, _name: &str) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_command_quotes_the_executable_and_the_folder() {
        let exe = Path::new(r"C:\Program Files\ce-file-explorer.exe");
        let command = open_command(exe);
        assert_eq!(command, r#""C:\Program Files\ce-file-explorer.exe" "%1""#);
        assert!(command_targets(exe, &command));
        assert!(!command_targets(
            Path::new(r"C:\Windows\explorer.exe"),
            &command
        ));
    }

    #[test]
    fn launch_args_open_a_folder_and_select_a_file() {
        let root =
            std::env::temp_dir().join(format!("ce-file-explorer-launch-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("Photos")).unwrap();
        let folder = root.join("Photos");
        let file = folder.join("shot.txt");
        std::fs::write(&file, b"x").unwrap();
        let encoded = folder
            .to_string_lossy()
            .replace('\\', "/")
            .replace(' ', "%20");
        let requests = requests_from_args(&[
            r"C:\Apps\ce-file-explorer.exe".into(),
            "--devtools".into(),
            folder.to_string_lossy().into_owned(),
            format!("/select,{}", file.display()),
            format!("file:///{encoded}"),
        ]);
        assert_eq!(requests.len(), 3);
        assert_eq!(requests[0].select, None);
        assert!(
            requests[0]
                .folder
                .eq_ignore_ascii_case(&folder.to_string_lossy())
        );
        assert_eq!(
            requests[1]
                .select
                .as_deref()
                .map(|path| path.to_ascii_lowercase()),
            Some(file.to_string_lossy().to_ascii_lowercase())
        );
        assert!(requests[2].select.is_none());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(windows)]
    #[test]
    fn registry_round_trip_stays_on_a_private_key() {
        let parent = r"Software\ce-file-explorer-tests";
        let path = r"Software\ce-file-explorer-tests\default-explorer";
        registry::write_default(path, "open").unwrap();
        registry::write_value(path, "Icon", r"C:\Apps\ce-file-explorer.exe").unwrap();
        assert_eq!(registry::read_default(path).as_deref(), Some("open"));
        registry::delete_value(path, "DelegateExecute").unwrap();
        registry::delete_default(path).unwrap();
        assert_eq!(registry::read_default(path), None);
        registry::delete_subkey(parent, "default-explorer").unwrap();
        registry::delete_subkey("Software", "ce-file-explorer-tests").unwrap();
    }

    #[test]
    fn launch_args_skip_flags_and_keep_a_missing_absolute_path() {
        let requests = requests_from_args(&[
            "ce-file-explorer.exe".into(),
            "--no-default-features".into(),
            r"C:\Missing\Folder".into(),
        ]);
        assert_eq!(
            requests,
            vec![LaunchRequest {
                folder: r"C:\Missing\Folder".into(),
                select: None,
            }]
        );
    }
}
