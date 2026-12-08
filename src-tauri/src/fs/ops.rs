//! Copy and move go through `IFileOperation`, so Windows shows its own progress
//! dialog, asks about name conflicts, and records the operation for undo.

use serde::Serialize;

use super::list::{normalize_path, parent_of};
use crate::storage::walk;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Transfer {
    Copy,
    Move,
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpResult {
    /// Paths that exist after the operation, for selecting them in the pane.
    pub created: Vec<String>,
    /// True when the user cancelled part of the operation.
    pub aborted: bool,
}

fn name_of(path: &str) -> &str {
    path.trim_end_matches('\\')
        .rsplit('\\')
        .next()
        .unwrap_or(path)
}

fn same_path(left: &str, right: &str) -> bool {
    normalize_path(left).eq_ignore_ascii_case(&normalize_path(right))
}

/// Characters Windows does not allow in a file or folder name.
pub fn check_name(name: &str) -> Result<String, String> {
    let name = name.trim().trim_end_matches('.').to_string();
    if name.is_empty() {
        return Err("A name can't be empty.".into());
    }
    if let Some(bad) = name.chars().find(|c| {
        matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || (*c as u32) < 32
    }) {
        return Err(format!("A name can't contain {bad:?}."));
    }
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"];
    let numbered = ["COM", "LPT"];
    if reserved.contains(&stem.as_str())
        || (stem.len() == 4
            && numbered.contains(&&stem[..3])
            && stem.as_bytes()[3].is_ascii_digit())
    {
        return Err(format!("{name} is reserved by Windows."));
    }
    Ok(name)
}

/// Picks `name`, then `name (2)`, `name (3)` and so on until one is free.
pub fn free_name(folder: &str, name: &str) -> String {
    let candidate = walk::join(folder, name);
    if walk::stat(&candidate).is_none() {
        return candidate;
    }
    let (stem, extension) = match name.rfind('.') {
        Some(index) if index > 0 => (&name[..index], &name[index..]),
        _ => (name, ""),
    };
    (2..)
        .map(|n| walk::join(folder, &format!("{stem} ({n}){extension}")))
        .find(|path| walk::stat(path).is_none())
        .unwrap_or(candidate)
}

pub fn rename(path: &str, new_name: &str) -> Result<String, String> {
    let path = normalize_path(path);
    let name = check_name(new_name)?;
    let folder = parent_of(&path).ok_or("A drive can't be renamed here.")?;
    let target = walk::join(&folder, &name);
    if target == path {
        return Ok(target);
    }
    // A change of case only is allowed even though Windows sees the same file.
    if !target.eq_ignore_ascii_case(&path) && walk::stat(&target).is_some() {
        return Err(format!("{name} already exists in this folder."));
    }
    std::fs::rename(walk::long_path(&path), walk::long_path(&target))
        .map_err(|error| crate::storage::remove::describe(&error))?;
    Ok(target)
}

pub fn create_folder(parent: &str, name: &str) -> Result<String, String> {
    let name = check_name(name)?;
    let target = free_name(&normalize_path(parent), &name);
    std::fs::create_dir(walk::long_path(&target))
        .map_err(|error| crate::storage::remove::describe(&error))?;
    Ok(target)
}

pub fn create_file(parent: &str, name: &str) -> Result<String, String> {
    let name = check_name(name)?;
    let target = free_name(&normalize_path(parent), &name);
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(walk::long_path(&target))
        .map_err(|error| crate::storage::remove::describe(&error))?;
    Ok(target)
}

/// Writes UTF-8 text into a new file. An existing name gets ` (2)`, ` (3)`, and so on.
pub fn write_text(parent: &str, name: &str, text: &str) -> Result<String, String> {
    let name = check_name(name)?;
    let target = free_name(&normalize_path(parent), &name);
    std::fs::write(walk::long_path(&target), text.as_bytes())
        .map_err(|error| crate::storage::remove::describe(&error))?;
    Ok(target)
}

/// Copies one file into `parent` under `name`. An existing name gets ` (2)`, ` (3)`, and so on.
pub fn copy_as(source: &str, parent: &str, name: &str) -> Result<String, String> {
    let name = check_name(name)?;
    let source = normalize_path(source);
    let meta = std::fs::metadata(walk::long_path(&source))
        .map_err(|error| crate::storage::remove::describe(&error))?;
    if meta.is_dir() {
        return Err("Pick a file to use as a template.".into());
    }
    let target = free_name(&normalize_path(parent), &name);
    std::fs::copy(walk::long_path(&source), walk::long_path(&target))
        .map_err(|error| crate::storage::remove::describe(&error))?;
    Ok(target)
}

#[cfg(windows)]
fn http_url(url: &str) -> Result<&str, String> {
    let url = url.trim();
    if url.starts_with("https://") || url.starts_with("http://") {
        Ok(url)
    } else {
        Err("Only http and https addresses can be saved.".into())
    }
}

#[cfg(windows)]
fn ps_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

#[cfg(windows)]
fn process_message(output: &std::process::Output, fallback: &str) -> String {
    let err = String::from_utf8_lossy(&output.stderr);
    let out = String::from_utf8_lossy(&output.stdout);
    let line = err
        .lines()
        .chain(out.lines())
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('+'))
        .last();
    match line {
        Some(line) if line.len() <= 240 => line.to_string(),
        Some(line) => {
            let mut end = 240;
            while !line.is_char_boundary(end) {
                end -= 1;
            }
            format!("{}…", &line[..end])
        }
        None => fallback.to_string(),
    }
}

/// Downloads an http(s) address into `name` in `parent`.
#[cfg(windows)]
pub fn download_url(parent: &str, name: &str, url: &str) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let url = http_url(url)?;
    let name = check_name(name)?;
    let target = free_name(&normalize_path(parent), &name);
    let script = format!(
        "$ErrorActionPreference='Stop'; $ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri {url} -OutFile {path} -UseBasicParsing",
        url = ps_quote(url),
        path = ps_quote(&target),
    );
    let output = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|error| format!("Couldn't start the download. {error}"))?;
    if !output.status.success() {
        let _ = std::fs::remove_file(walk::long_path(&target));
        return Err(process_message(&output, "The download failed."));
    }
    Ok(target)
}

#[cfg(windows)]
fn find_extractor() -> Option<String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    for name in ["yt-dlp", "youtube-dl"] {
        let Ok(output) = std::process::Command::new("where.exe")
            .arg(name)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
        else {
            continue;
        };
        if !output.status.success() {
            continue;
        }
        let text = String::from_utf8_lossy(&output.stdout);
        if let Some(path) = text.lines().map(str::trim).find(|line| !line.is_empty()) {
            return Some(path.to_string());
        }
    }
    None
}

#[cfg(windows)]
fn saved_media_path(folder: &str, stdout: &str, stderr: &str) -> Option<String> {
    let mut found = None;
    for line in stdout.lines().chain(stderr.lines()) {
        let line = line.trim();
        if let Some(rest) = line.split("Destination:").nth(1) {
            found = Some(rest.trim().trim_matches('"').to_string());
        }
        if let Some(rest) = line.split("Merging formats into").nth(1) {
            found = Some(rest.trim().trim_matches('"').trim_end_matches('.').to_string());
        }
    }
    let name = found?;
    if name.is_empty() {
        return None;
    }
    if name.contains('\\') || name.contains('/') {
        Some(name)
    } else {
        Some(walk::join(folder, &name))
    }
}

/// Saves the video or audio from a page with yt-dlp. The file name comes from the title.
#[cfg(windows)]
pub fn extract_media(parent: &str, url: &str, audio: bool) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let url = http_url(url)?;
    let tool = find_extractor()
        .ok_or_else(|| "Install yt-dlp to extract video or audio from a page.".to_string())?;
    let folder = normalize_path(parent);
    let mut command = std::process::Command::new(&tool);
    command
        .current_dir(&folder)
        .creation_flags(CREATE_NO_WINDOW)
        .arg("--no-playlist")
        .arg("--windows-filenames")
        .arg("-o")
        .arg("%(title).80B.%(ext)s");
    if audio {
        command.arg("-x").arg("--audio-format").arg("mp3");
    }
    command.arg(url);
    let output = command
        .output()
        .map_err(|error| format!("Couldn't start yt-dlp. {error}"))?;
    if !output.status.success() {
        let fallback = if audio {
            "Couldn't extract the audio."
        } else {
            "Couldn't extract the video."
        };
        return Err(process_message(&output, fallback));
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let stderr = String::from_utf8_lossy(&output.stderr);
    Ok(saved_media_path(&folder, &stdout, &stderr).unwrap_or_default())
}

#[cfg(not(windows))]
pub fn download_url(_parent: &str, _name: &str, _url: &str) -> Result<String, String> {
    Err("Downloads only work on Windows.".into())
}

#[cfg(not(windows))]
pub fn extract_media(_parent: &str, _url: &str, _audio: bool) -> Result<String, String> {
    Err("Extracting media only works on Windows.".into())
}

/// Creates a `.lnk` shortcut in `parent` that points at `target`.
#[cfg(windows)]
pub fn create_shortcut(parent: &str, name: &str, target: &str) -> Result<String, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let mut name = check_name(name)?;
    if !name.to_ascii_lowercase().ends_with(".lnk") {
        name = format!("{name}.lnk");
    }
    let target = normalize_path(target);
    if walk::stat(&target).is_none() {
        return Err("The shortcut target doesn't exist.".into());
    }
    let dest = free_name(&normalize_path(parent), &name);
    let script = format!(
        "$s = (New-Object -ComObject WScript.Shell).CreateShortcut({dest}); $s.TargetPath = {target}; $s.Save()",
        dest = ps_quote(&dest),
        target = ps_quote(&target),
    );
    let output = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|error| format!("Couldn't create the shortcut. {error}"))?;
    if !output.status.success() {
        let _ = std::fs::remove_file(walk::long_path(&dest));
        return Err(process_message(&output, "Couldn't create the shortcut."));
    }
    Ok(dest)
}

#[cfg(not(windows))]
pub fn create_shortcut(_parent: &str, _name: &str, _target: &str) -> Result<String, String> {
    Err("Shortcuts only work on Windows.".into())
}

/// Rejects moving a folder into itself and moving items onto their own folder.
fn plan(sources: &[String], dest: &str, kind: Transfer) -> Result<Vec<String>, String> {
    let dest = normalize_path(dest);
    let mut wanted = Vec::new();
    for source in sources {
        let source = normalize_path(source);
        let lower_source = source.to_ascii_lowercase();
        let lower_dest = dest.to_ascii_lowercase();
        if lower_dest == lower_source || lower_dest.starts_with(&format!("{lower_source}\\")) {
            return Err(format!("{} can't go inside itself.", name_of(&source)));
        }
        let same_folder = parent_of(&source).is_some_and(|parent| same_path(&parent, &dest));
        if kind == Transfer::Move && same_folder {
            continue;
        }
        wanted.push(source);
    }
    Ok(wanted)
}

#[cfg(windows)]
pub fn transfer(
    sources: &[String],
    dest: &str,
    kind: Transfer,
    owner: Option<isize>,
) -> Result<OpResult, String> {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::System::Com::{CLSCTX_ALL, CoCreateInstance};
    use windows::Win32::UI::Shell::{
        FILEOPERATION_FLAGS, FOF_ALLOWUNDO, FOF_NOCONFIRMMKDIR, FOF_RENAMEONCOLLISION,
        FOFX_ADDUNDORECORD, FOFX_NOMINIMIZEBOX, FileOperation, IFileOperation, IShellItem,
        SHCreateItemFromParsingName,
    };
    use windows::core::PCWSTR;

    let sources = plan(sources, dest, kind)?;
    let dest = normalize_path(dest);
    if sources.is_empty() {
        return Ok(OpResult::default());
    }
    // Copying into the folder an item already lives in makes "name - Copy".
    let into_own_folder = sources
        .iter()
        .any(|source| parent_of(source).is_some_and(|parent| same_path(&parent, &dest)));

    crate::com::with_com(|| unsafe {
        let operation: IFileOperation = CoCreateInstance(&FileOperation, None, CLSCTX_ALL)
            .map_err(|error| format!("Windows couldn't start the operation: {error}"))?;
        let mut flags: FILEOPERATION_FLAGS =
            FOF_ALLOWUNDO | FOF_NOCONFIRMMKDIR | FOFX_ADDUNDORECORD | FOFX_NOMINIMIZEBOX;
        if into_own_folder {
            flags |= FOF_RENAMEONCOLLISION;
        }
        operation
            .SetOperationFlags(flags)
            .map_err(|error| error.message().to_string())?;
        if let Some(hwnd) = owner {
            let _ = operation.SetOwnerWindow(HWND(hwnd as *mut _));
        }
        let dest_wide = crate::storage::wide(&dest);
        let target: IShellItem = SHCreateItemFromParsingName(PCWSTR(dest_wide.as_ptr()), None)
            .map_err(|_| format!("{dest} is not a folder Windows can open."))?;
        let mut queued = 0usize;
        let mut missing = Vec::new();
        for source in &sources {
            let wide = crate::storage::wide(source);
            let item: Result<IShellItem, _> =
                SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None);
            let Ok(item) = item else {
                missing.push(name_of(source).to_string());
                continue;
            };
            let queued_ok = match kind {
                Transfer::Copy => operation.CopyItem(&item, &target, PCWSTR::null(), None),
                Transfer::Move => operation.MoveItem(&item, &target, PCWSTR::null(), None),
            };
            if queued_ok.is_ok() {
                queued += 1;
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
            .unwrap_or(false);
        if let Err(error) = performed {
            // Cancelling from the progress dialog reports an error too.
            if !aborted {
                return Err(error.message().to_string());
            }
        }
        let created = sources
            .iter()
            .map(|source| walk::join(&dest, name_of(source)))
            .filter(|path| walk::stat(path).is_some())
            .collect();
        Ok(OpResult { created, aborted })
    })?
}

#[cfg(not(windows))]
pub fn transfer(
    _sources: &[String],
    _dest: &str,
    _kind: Transfer,
    _owner: Option<isize>,
) -> Result<OpResult, String> {
    Err("ce-file-explorer only works on Windows.".into())
}

#[cfg(test)]
mod tests {
    use super::{Transfer, check_name, plan};

    #[test]
    fn names_follow_windows_rules() {
        assert_eq!(check_name("  notes.txt ").unwrap(), "notes.txt");
        assert_eq!(check_name("trailing.").unwrap(), "trailing");
        assert!(check_name("a/b").is_err());
        assert!(check_name("what?").is_err());
        assert!(check_name("CON").is_err());
        assert!(check_name("com1.txt").is_err());
        assert!(check_name("COMPUTER").is_ok());
        assert!(check_name("   ").is_err());
    }

    #[test]
    fn folders_cannot_move_into_themselves() {
        let sources = vec![r"C:\Work".to_string()];
        assert!(plan(&sources, r"C:\Work\inner", Transfer::Move).is_err());
        assert!(plan(&sources, r"C:\Work", Transfer::Copy).is_err());
        assert_eq!(
            plan(&sources, r"C:\Other", Transfer::Move).unwrap(),
            vec![r"C:\Work".to_string()]
        );
    }

    #[test]
    fn moving_onto_the_same_folder_does_nothing() {
        let sources = vec![r"C:\Work\a.txt".to_string()];
        assert!(
            plan(&sources, r"c:\work", Transfer::Move)
                .unwrap()
                .is_empty()
        );
        assert_eq!(plan(&sources, r"C:\Work", Transfer::Copy).unwrap().len(), 1);
    }
}
