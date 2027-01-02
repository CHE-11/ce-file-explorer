//! Folder listings and single-path details for the panes.

use serde::Serialize;

use crate::storage::walk::{self, RawEntry};

const ATTR_READONLY: u32 = 0x1;
const ATTR_HIDDEN: u32 = 0x2;
const ATTR_SYSTEM: u32 = 0x4;
const ATTR_DIRECTORY: u32 = 0x10;
const ATTR_ARCHIVE: u32 = 0x20;
const ATTR_REPARSE: u32 = 0x400;
const ATTR_COMPRESSED: u32 = 0x800;
const ATTR_OFFLINE: u32 = 0x1000;
const ATTR_ENCRYPTED: u32 = 0x4000;
/// OneDrive and other sync clients mark files that live only in the cloud.
const ATTR_RECALL_ON_DATA_ACCESS: u32 = 0x400000;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FsEntry {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub size: u64,
    /// Unix seconds.
    pub modified: u32,
    pub created: u32,
    pub accessed: u32,
    pub attributes: u32,
    /// Like `d-r--`, OneCommander style: directory, archive, read-only, hidden, system.
    pub attribute_text: String,
    pub hidden: bool,
    pub system: bool,
    pub link: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub link_kind: Option<&'static str>,
    pub cloud_only: bool,
    /// Lowercase, without the dot. Empty for folders.
    pub extension: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub relative_dir: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirListing {
    pub path: String,
    pub parent: Option<String>,
    pub entries: Vec<FsEntry>,
    pub free: Option<u64>,
    pub total: Option<u64>,
}

/// Turns `%APPDATA%`, `%USERPROFILE%\Desktop`, `%Desktop%`, and any other set
/// `%NAME%` into a real path. `%RecycleBin%` and `%ThisPC%` are left alone.
pub fn expand_path(path: &str) -> String {
    if !path.contains('%') {
        return normalize_path(path);
    }
    let mut current = path.to_string();
    for _ in 0..4 {
        let next = replace_percent_vars(&current);
        if next == current {
            break;
        }
        current = next;
    }
    normalize_path(&current)
}

fn replace_percent_vars(input: &str) -> String {
    let mut out = String::new();
    let mut rest = input;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        let Some(end) = after.find('%') else {
            out.push('%');
            out.push_str(after);
            return out;
        };
        let name = &after[..end];
        if name.eq_ignore_ascii_case("RecycleBin") {
            out.push_str("%RecycleBin%");
        } else if name.eq_ignore_ascii_case("ThisPC") {
            out.push_str("%ThisPC%");
        } else if let Some(value) = lookup_folder_var(name) {
            out.push_str(value.trim_end_matches(['\\', '/']));
        } else {
            out.push('%');
            out.push_str(name);
            out.push('%');
        }
        rest = &after[end + 1..];
    }
    out.push_str(rest);
    out
}

fn lookup_folder_var(name: &str) -> Option<String> {
    std::env::var(name)
        .ok()
        .filter(|value| !value.is_empty())
        .or_else(|| known_folder_alias(name))
}

/// `c:` becomes `C:\`, `/` becomes `\`, and a trailing `\` goes away except on a drive root.
pub fn normalize_path(path: &str) -> String {
    let trimmed = path.trim().trim_matches('"').replace('/', "\\");
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        let drive = (bytes[0] as char).to_ascii_uppercase();
        let rest = trimmed[2..].trim_end_matches('\\');
        if rest.is_empty() {
            return format!("{drive}:\\");
        }
        let rest = rest.trim_start_matches('\\');
        return format!("{drive}:\\{rest}");
    }
    let stripped = trimmed.trim_end_matches('\\');
    if stripped.is_empty() {
        trimmed
    } else {
        stripped.to_string()
    }
}

/// The folder that holds `path`, or `None` for a drive root or a share root.
pub fn parent_of(path: &str) -> Option<String> {
    let path = normalize_path(path);
    if path.len() <= 3 && path.ends_with(":\\") {
        return None;
    }
    let index = path.rfind('\\')?;
    let parent = &path[..index];
    if parent.len() == 2 && parent.ends_with(':') {
        return Some(format!("{parent}\\"));
    }
    if let Some(share) = parent.strip_prefix(r"\\") {
        // `\\server` alone is not a folder.
        if !share.contains('\\') {
            return None;
        }
    }
    if parent.is_empty() {
        None
    } else {
        Some(parent.to_string())
    }
}

pub fn extension_of(name: &str) -> String {
    match name.rfind('.') {
        Some(index) if index > 0 && index + 1 < name.len() => {
            name[index + 1..].to_ascii_lowercase()
        }
        _ => String::new(),
    }
}

pub fn attribute_text(attributes: u32) -> String {
    let flag = |bit: u32, letter: char| if attributes & bit != 0 { letter } else { '-' };
    [
        flag(ATTR_DIRECTORY, 'd'),
        flag(ATTR_ARCHIVE, 'a'),
        flag(ATTR_READONLY, 'r'),
        flag(ATTR_HIDDEN, 'h'),
        flag(ATTR_SYSTEM, 's'),
    ]
    .iter()
    .collect()
}

// Directory enumeration omits link counts. Query only files mounted in the view.
#[cfg(windows)]
pub fn is_hard_link(path: &str) -> bool {
    use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        BY_HANDLE_FILE_INFORMATION, FILE_FLAG_OPEN_REPARSE_POINT, GetFileInformationByHandle,
    };

    let Ok(file) = std::fs::OpenOptions::new()
        .access_mode(0)
        .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0)
        .open(walk::long_path(path))
    else {
        return false;
    };
    let mut info = BY_HANDLE_FILE_INFORMATION::default();
    unsafe { GetFileInformationByHandle(HANDLE(file.as_raw_handle()), &mut info) }.is_ok()
        && info.dwFileAttributes & (ATTR_DIRECTORY | ATTR_REPARSE) == 0
        && info.nNumberOfLinks > 1
}

#[cfg(not(windows))]
pub fn is_hard_link(_path: &str) -> bool {
    false
}

fn entry_of(folder: &str, raw: RawEntry) -> FsEntry {
    let is_dir = raw.is_dir();
    let extension = if is_dir {
        String::new()
    } else {
        extension_of(&raw.name)
    };
    FsEntry {
        path: walk::join(folder, &raw.name),
        is_dir,
        size: if is_dir { 0 } else { raw.size },
        modified: raw.modified,
        created: raw.created,
        accessed: raw.accessed,
        attribute_text: attribute_text(raw.attributes),
        hidden: raw.attributes & ATTR_HIDDEN != 0,
        system: raw.attributes & ATTR_SYSTEM != 0,
        link: raw.attributes & ATTR_REPARSE != 0,
        link_kind: match (raw.is_reparse(), raw.reparse_tag) {
            (true, 0xA000_000C) => Some("symlink"),
            (true, 0xA000_0003) if is_dir => Some("junction"),
            _ => None,
        },
        cloud_only: raw.attributes & (ATTR_OFFLINE | ATTR_RECALL_ON_DATA_ACCESS) != 0,
        attributes: raw.attributes
            & (ATTR_READONLY
                | ATTR_HIDDEN
                | ATTR_SYSTEM
                | ATTR_DIRECTORY
                | ATTR_ARCHIVE
                | ATTR_REPARSE
                | ATTR_COMPRESSED
                | ATTR_OFFLINE
                | ATTR_ENCRYPTED
                | ATTR_RECALL_ON_DATA_ACCESS),
        extension,
        name: raw.name,
        relative_dir: None,
    }
}

pub fn list_dir_flat(path: &str, max_entries: Option<usize>) -> Result<DirListing, String> {
    let path = expand_path(path);
    if path.is_empty() {
        return Err("There is no folder to open.".into());
    }
    let limit = max_entries.unwrap_or(20_000).clamp(100, 100_000);
    let mut entries = Vec::new();
    let mut stack = vec![(path.clone(), String::new())];
    while let Some((folder, rel)) = stack.pop() {
        let Ok(raw) = walk::read_dir(&folder) else {
            continue;
        };
        for item in raw {
            if item.is_dir() {
                if !item.is_reparse() {
                    let next_folder = walk::join(&folder, &item.name);
                    let next_rel = if rel.is_empty() {
                        item.name.clone()
                    } else {
                        format!("{rel}\\{}", item.name)
                    };
                    stack.push((next_folder, next_rel));
                }
            } else {
                let mut fs_entry = entry_of(&folder, item);
                if !rel.is_empty() {
                    fs_entry.relative_dir = Some(rel.clone());
                }
                entries.push(fs_entry);
                if entries.len() >= limit {
                    break;
                }
            }
        }
        if entries.len() >= limit {
            break;
        }
    }
    let space = crate::storage::drives::space_for(&path);
    Ok(DirListing {
        parent: parent_of(&path),
        free: space.map(|(free, _)| free),
        total: space.map(|(_, total)| total),
        entries,
        path,
    })
}

pub fn list_dir(path: &str) -> Result<DirListing, String> {
    let path = expand_path(path);
    if path.is_empty() {
        return Err("There is no folder to open.".into());
    }
    let raw = walk::read_dir(&path)?;
    let entries = raw
        .into_iter()
        .map(|entry| entry_of(&path, entry))
        .collect();
    let space = crate::storage::drives::space_for(&path);
    Ok(DirListing {
        parent: parent_of(&path),
        free: space.map(|(free, _)| free),
        total: space.map(|(_, total)| total),
        entries,
        path,
    })
}

pub fn stat(path: &str) -> Result<FsEntry, String> {
    let path = expand_path(path);
    if path.len() == 3 && path.ends_with(":\\") {
        walk::read_dir(&path)?;
        return Ok(FsEntry {
            name: path.clone(),
            path,
            is_dir: true,
            size: 0,
            modified: 0,
            created: 0,
            accessed: 0,
            attributes: ATTR_DIRECTORY,
            attribute_text: attribute_text(ATTR_DIRECTORY),
            hidden: false,
            system: false,
            link: false,
            link_kind: None,
            cloud_only: false,
            extension: String::new(),
            relative_dir: None,
        });
    }
    let raw = walk::stat(&path).ok_or_else(|| format!("{path} does not exist."))?;
    let folder = parent_of(&path).unwrap_or_default();
    let mut entry = entry_of(&folder, raw);
    entry.path = path;
    Ok(entry)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KnownFolder {
    pub id: String,
    pub label: String,
    pub path: String,
}

#[cfg(windows)]
pub fn known_folders() -> Vec<KnownFolder> {
    use windows::Win32::UI::Shell::{
        FOLDERID_Desktop, FOLDERID_Documents, FOLDERID_Downloads, FOLDERID_Music,
        FOLDERID_Pictures, FOLDERID_Profile, FOLDERID_Videos,
    };

    let wanted = [
        ("home", "Home", FOLDERID_Profile),
        ("desktop", "Desktop", FOLDERID_Desktop),
        ("downloads", "Downloads", FOLDERID_Downloads),
        ("documents", "Documents", FOLDERID_Documents),
        ("pictures", "Pictures", FOLDERID_Pictures),
        ("music", "Music", FOLDERID_Music),
        ("videos", "Videos", FOLDERID_Videos),
    ];
    wanted
        .iter()
        .filter_map(|(id, label, guid)| {
            Some(KnownFolder {
                id: (*id).into(),
                label: (*label).into(),
                path: known_folder_path(guid)?,
            })
        })
        .collect()
}

#[cfg(windows)]
pub(crate) fn known_folder_path(guid: &windows::core::GUID) -> Option<String> {
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{KF_FLAG_DEFAULT, SHGetKnownFolderPath};

    let raw = unsafe { SHGetKnownFolderPath(guid, KF_FLAG_DEFAULT, None) }.ok()?;
    let path = unsafe { raw.to_string() }.ok();
    unsafe { CoTaskMemFree(Some(raw.0 as *const _)) };
    path.filter(|path| !path.is_empty())
}

/// Names people type that are not always environment variables, such as `%Desktop%`.
#[cfg(windows)]
fn known_folder_alias(name: &str) -> Option<String> {
    use windows::Win32::UI::Shell::{
        FOLDERID_Desktop, FOLDERID_Documents, FOLDERID_Downloads, FOLDERID_Favorites,
        FOLDERID_Fonts, FOLDERID_LocalAppData, FOLDERID_Music, FOLDERID_Pictures, FOLDERID_Profile,
        FOLDERID_ProgramData, FOLDERID_ProgramFiles, FOLDERID_ProgramFilesX86, FOLDERID_Public,
        FOLDERID_PublicDesktop, FOLDERID_PublicDocuments, FOLDERID_PublicDownloads,
        FOLDERID_Recent, FOLDERID_RoamingAppData, FOLDERID_SendTo, FOLDERID_StartMenu,
        FOLDERID_Startup, FOLDERID_System, FOLDERID_Templates, FOLDERID_Videos, FOLDERID_Windows,
    };

    let guid = match name.to_ascii_lowercase().as_str() {
        "desktop" => &FOLDERID_Desktop,
        "documents" | "mydocuments" | "personal" => &FOLDERID_Documents,
        "downloads" => &FOLDERID_Downloads,
        "pictures" | "mypictures" => &FOLDERID_Pictures,
        "music" | "mymusic" => &FOLDERID_Music,
        "videos" | "myvideos" => &FOLDERID_Videos,
        "favorites" => &FOLDERID_Favorites,
        "recent" => &FOLDERID_Recent,
        "startmenu" => &FOLDERID_StartMenu,
        "startup" => &FOLDERID_Startup,
        "sendto" => &FOLDERID_SendTo,
        "templates" => &FOLDERID_Templates,
        "fonts" => &FOLDERID_Fonts,
        "public" => &FOLDERID_Public,
        "publicdesktop" => &FOLDERID_PublicDesktop,
        "publicdocuments" => &FOLDERID_PublicDocuments,
        "publicdownloads" => &FOLDERID_PublicDownloads,
        "programdata" => &FOLDERID_ProgramData,
        "programfiles" => &FOLDERID_ProgramFiles,
        "programfilesx86" | "programfiles(x86)" => &FOLDERID_ProgramFilesX86,
        "windir" | "windows" | "systemroot" => &FOLDERID_Windows,
        "system" | "system32" => &FOLDERID_System,
        "appdata" | "roamingappdata" => &FOLDERID_RoamingAppData,
        "localappdata" => &FOLDERID_LocalAppData,
        "userprofile" | "home" | "profile" => &FOLDERID_Profile,
        "temp" | "tmp" => {
            return std::env::var("TEMP")
                .or_else(|_| std::env::var("TMP"))
                .ok()
                .filter(|value| !value.is_empty());
        }
        _ => return None,
    };
    known_folder_path(guid)
}

#[cfg(not(windows))]
pub fn known_folders() -> Vec<KnownFolder> {
    Vec::new()
}

#[cfg(not(windows))]
fn known_folder_alias(_name: &str) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::{attribute_text, expand_path, extension_of, normalize_path, parent_of};

    #[test]
    fn link_badges_distinguish_reparse_tags() {
        let kind = |tag, attributes| {
            let raw = super::RawEntry {
                name: "item".into(),
                attributes,
                reparse_tag: tag,
                size: 0,
                modified: 0,
                accessed: 0,
                created: 0,
            };
            super::entry_of("folder", raw).link_kind
        };
        let file = super::ATTR_REPARSE;
        let dir = file | super::ATTR_DIRECTORY;
        assert_eq!(kind(0xA000_000C, file), Some("symlink"));
        assert_eq!(kind(0xA000_000C, dir), Some("symlink"));
        assert_eq!(kind(0xA000_0003, dir), Some("junction"));
        assert_eq!(kind(0x9000_001A, file), None); // Cloud placeholder
        assert_eq!(kind(0xA000_000C, 0), None);
    }

    #[cfg(windows)]
    #[test]
    fn link_badges_follow_hard_link_count() {
        let path = std::env::temp_dir().join(format!("ce-link-{}", std::process::id()));
        let alias = path.with_extension("alias");
        std::fs::File::create_new(&path).unwrap();
        assert!(!super::is_hard_link(path.to_str().unwrap()));
        std::fs::hard_link(&path, &alias).unwrap();
        assert!(super::is_hard_link(path.to_str().unwrap()));
        assert!(super::is_hard_link(alias.to_str().unwrap()));
        std::fs::remove_file(alias).unwrap();
        assert!(!super::is_hard_link(path.to_str().unwrap()));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn percent_folders_expand() {
        let root = std::env::var("SystemRoot").expect("SystemRoot");
        assert_eq!(
            expand_path(r"%SystemRoot%\System32"),
            normalize_path(&format!(r"{root}\System32"))
        );
        assert_eq!(expand_path("%RecycleBin%"), "%RecycleBin%");
        assert_eq!(expand_path("%ThisPC%"), "%ThisPC%");
        assert!(
            expand_path("%APPDATA%")
                .to_ascii_lowercase()
                .contains(r"\appdata\roaming")
        );
        let desktop = expand_path("%Desktop%");
        assert!(!desktop.contains('%'));
        assert!(desktop.to_ascii_lowercase().ends_with(r"\desktop"));
    }

    #[test]
    fn paths_normalize_one_way() {
        assert_eq!(normalize_path("c:"), r"C:\");
        assert_eq!(normalize_path(r"c:\Users\\"), r"C:\Users");
        assert_eq!(normalize_path("D:/Repos/app/"), r"D:\Repos\app");
        assert_eq!(normalize_path(r#""C:\Program Files""#), r"C:\Program Files");
        assert_eq!(normalize_path(r"\\server\share\"), r"\\server\share");
    }

    #[test]
    fn parents_stop_at_roots() {
        assert_eq!(parent_of(r"C:\Users\me").as_deref(), Some(r"C:\Users"));
        assert_eq!(parent_of(r"C:\Users").as_deref(), Some(r"C:\"));
        assert_eq!(parent_of(r"C:\"), None);
        assert_eq!(
            parent_of(r"\\server\share\docs").as_deref(),
            Some(r"\\server\share")
        );
        assert_eq!(parent_of(r"\\server\share"), None);
    }

    #[test]
    fn extensions_and_attributes() {
        assert_eq!(extension_of("Zed-x86_64.EXE"), "exe");
        assert_eq!(extension_of(".gitignore"), "");
        assert_eq!(extension_of("archive.tar.gz"), "gz");
        assert_eq!(extension_of("README"), "");
        assert_eq!(attribute_text(0x10 | 0x1), "d-r--");
        assert_eq!(attribute_text(0x20 | 0x2 | 0x4), "-a-hs");
    }
}
