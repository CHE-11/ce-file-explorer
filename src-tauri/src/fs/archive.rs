//! First-class archive browsing (.zip, .tar, .tar.gz/.tgz, .gz, .7z),
//! single-entry temp preview extraction, smart extraction, and ZIP compression.

use std::collections::{BTreeMap, HashSet};
use std::fs::{self, File};
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::Path;

use flate2::read::GzDecoder;
use tauri::AppHandle;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use super::list::{DirListing, FsEntry, extension_of, normalize_path, parent_of};
use super::ops::{OpResult, free_name};
use super::preview::TextPreview;
use super::transfer::TransferManager;
use crate::storage::walk;

const CHUNK_SIZE: usize = 256 * 1024;

#[derive(Clone, Debug)]
struct ArchiveItem {
    inner: String,
    is_dir: bool,
    size: u64,
    modified: u32,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum ArchiveKind {
    Zip,
    Tar,
    TarGz,
    Gz,
    SevenZip,
}

fn detect_kind(path: &str) -> Result<ArchiveKind, String> {
    let lower = path.trim().to_ascii_lowercase();
    if lower.ends_with(".tar.gz") || lower.ends_with(".tgz") {
        Ok(ArchiveKind::TarGz)
    } else if lower.ends_with(".zip") {
        Ok(ArchiveKind::Zip)
    } else if lower.ends_with(".tar") {
        Ok(ArchiveKind::Tar)
    } else if lower.ends_with(".gz") {
        Ok(ArchiveKind::Gz)
    } else if lower.ends_with(".7z") {
        Ok(ArchiveKind::SevenZip)
    } else {
        Err("Unsupported archive format.".into())
    }
}

/// Normalizes an internal archive path and rejects path traversal (`..`, drive letters).
pub fn clean_archive_entry(raw: &str) -> Option<String> {
    let normalized = raw.replace('\\', "/");
    let trimmed = normalized.trim().trim_matches('/');
    if trimmed.is_empty() {
        return None;
    }
    let mut parts = Vec::new();
    for part in trimmed.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." || part.contains(':') {
            return None;
        }
        parts.push(part);
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("/"))
    }
}

fn clean_inner_prefix(raw: &str) -> String {
    clean_archive_entry(raw).unwrap_or_default()
}

fn zip_datetime_to_unix(dt: Option<zip::DateTime>) -> u32 {
    let Some(dt) = dt else {
        return 0;
    };
    let Some(date) = chrono::NaiveDate::from_ymd_opt(
        i32::from(dt.year()),
        u32::from(dt.month()),
        u32::from(dt.day()),
    ) else {
        return 0;
    };
    let Some(naive) = date.and_hms_opt(
        u32::from(dt.hour()),
        u32::from(dt.minute()),
        u32::from(dt.second()),
    ) else {
        return 0;
    };
    naive.and_utc().timestamp().max(0) as u32
}

fn collect_items(archive: &str) -> Result<Vec<ArchiveItem>, String> {
    let kind = detect_kind(archive)?;
    let long = walk::long_path(archive);
    match kind {
        ArchiveKind::Zip => {
            let file = File::open(&long).map_err(|e| format!("Couldn't open archive: {e}"))?;
            let mut zip =
                ZipArchive::new(BufReader::new(file)).map_err(|e| format!("Invalid ZIP: {e}"))?;
            let mut items = Vec::with_capacity(zip.len());
            for i in 0..zip.len() {
                let entry = zip.by_index(i).map_err(|e| e.to_string())?;
                let Some(inner) = entry.name().ok().as_deref().and_then(clean_archive_entry) else {
                    continue;
                };
                items.push(ArchiveItem {
                    inner,
                    is_dir: entry.is_dir(),
                    size: entry.size(),
                    modified: zip_datetime_to_unix(entry.last_modified()),
                });
            }
            Ok(items)
        }
        ArchiveKind::Tar => {
            let file = File::open(&long).map_err(|e| format!("Couldn't open archive: {e}"))?;
            collect_tar_items(tar::Archive::new(BufReader::new(file)))
        }
        ArchiveKind::TarGz => {
            let file = File::open(&long).map_err(|e| format!("Couldn't open archive: {e}"))?;
            let gz = GzDecoder::new(BufReader::new(file));
            collect_tar_items(tar::Archive::new(gz))
        }
        ArchiveKind::Gz => {
            let stem = Path::new(archive)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("file")
                .to_string();
            let size = fs::metadata(&long).map(|m| m.len()).unwrap_or(0);
            Ok(vec![ArchiveItem {
                inner: stem,
                is_dir: false,
                size,
                modified: 0,
            }])
        }
        ArchiveKind::SevenZip => collect_7z_items(archive),
    }
}

fn collect_tar_items<R: Read>(mut tar: tar::Archive<R>) -> Result<Vec<ArchiveItem>, String> {
    let entries = tar
        .entries()
        .map_err(|e| format!("Invalid TAR archive: {e}"))?;
    let mut items = Vec::new();
    for entry_res in entries {
        let entry = entry_res.map_err(|e| e.to_string())?;
        let raw_name = entry
            .path()
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .into_owned();
        let Some(inner) = clean_archive_entry(&raw_name) else {
            continue;
        };
        let is_dir = entry.header().entry_type().is_dir();
        let size = entry.header().size().unwrap_or(0);
        let modified = entry
            .header()
            .mtime()
            .map(|t| t.min(u64::from(u32::MAX)) as u32)
            .unwrap_or(0);
        items.push(ArchiveItem {
            inner,
            is_dir,
            size,
            modified,
        });
    }
    Ok(items)
}

#[cfg(windows)]
fn collect_7z_items(archive: &str) -> Result<Vec<ArchiveItem>, String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let output = std::process::Command::new("tar.exe")
        .args(["-tf", archive])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("Couldn't list 7z archive: {e}"))?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Couldn't read 7z archive: {}", err.trim()));
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut items = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        let is_dir = trimmed.ends_with('/') || trimmed.ends_with('\\');
        let Some(inner) = clean_archive_entry(trimmed) else {
            continue;
        };
        items.push(ArchiveItem {
            inner,
            is_dir,
            size: 0,
            modified: 0,
        });
    }
    Ok(items)
}

#[cfg(not(windows))]
fn collect_7z_items(_archive: &str) -> Result<Vec<ArchiveItem>, String> {
    Err("7z archives are only supported on Windows.".into())
}

pub fn list_archive(archive: &str, inner: &str) -> Result<DirListing, String> {
    let archive = normalize_path(archive);
    let prefix = clean_inner_prefix(inner);
    let items = collect_items(&archive)?;

    let mut children: BTreeMap<String, FsEntry> = BTreeMap::new();
    let prefix_slash = if prefix.is_empty() {
        String::new()
    } else {
        format!("{prefix}/")
    };

    for item in items {
        let rest = if prefix.is_empty() {
            item.inner.as_str()
        } else if let Some(r) = item.inner.strip_prefix(&prefix_slash) {
            r
        } else {
            continue;
        };
        if rest.is_empty() {
            continue;
        }
        let (child_name, nested) = match rest.split_once('/') {
            Some((head, tail)) => (head, Some(tail)),
            None => (rest, None),
        };
        let is_dir = nested.is_some() || item.is_dir;
        let child_inner = if prefix.is_empty() {
            child_name.to_string()
        } else {
            format!("{prefix}/{child_name}")
        };
        let key = child_name.to_ascii_lowercase();
        if let Some(existing) = children.get_mut(&key) {
            if is_dir {
                existing.is_dir = true;
                existing.attribute_text = "d----".into();
                existing.extension.clear();
            }
            continue;
        }
        let extension = if is_dir {
            String::new()
        } else {
            extension_of(child_name)
        };
        children.insert(
            key,
            FsEntry {
                name: child_name.to_string(),
                path: format!("{archive}::{child_inner}"),
                is_dir,
                size: if is_dir { 0 } else { item.size },
                modified: item.modified,
                created: item.modified,
                accessed: item.modified,
                attributes: if is_dir { 0x10 } else { 0x20 },
                attribute_text: if is_dir {
                    "d----".into()
                } else {
                    "-a---".into()
                },
                hidden: false,
                system: false,
                link: false,
                link_kind: None,
                cloud_only: false,
                extension,
                relative_dir: None,
            },
        );
    }

    let current_path = if prefix.is_empty() {
        format!("{archive}::")
    } else {
        format!("{archive}::{prefix}")
    };
    let parent = if prefix.is_empty() {
        parent_of(&archive)
    } else if let Some(idx) = prefix.rfind('/') {
        Some(format!("{archive}::{}", &prefix[..idx]))
    } else {
        Some(format!("{archive}::"))
    };

    Ok(DirListing {
        path: current_path,
        parent,
        entries: children.into_values().collect(),
        free: None,
        total: None,
    })
}

fn read_entry_bytes(
    archive: &str,
    target_inner: &str,
    limit: Option<usize>,
) -> Result<(Vec<u8>, u64, bool), String> {
    let target = clean_inner_prefix(target_inner);
    if target.is_empty() {
        return Err("No archive entry specified.".into());
    }
    let kind = detect_kind(archive)?;
    let long = walk::long_path(archive);
    match kind {
        ArchiveKind::Zip => {
            let file = File::open(&long).map_err(|e| e.to_string())?;
            let mut zip = ZipArchive::new(BufReader::new(file)).map_err(|e| e.to_string())?;
            for i in 0..zip.len() {
                let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
                if entry
                    .name()
                    .ok()
                    .as_deref()
                    .and_then(clean_archive_entry)
                    .as_deref()
                    == Some(&target)
                    && !entry.is_dir()
                {
                    let size = entry.size();
                    return read_limited(&mut entry, size, limit);
                }
            }
            Err("Entry was not found in the ZIP archive.".into())
        }
        ArchiveKind::Tar => {
            let file = File::open(&long).map_err(|e| e.to_string())?;
            read_tar_entry(tar::Archive::new(BufReader::new(file)), &target, limit)
        }
        ArchiveKind::TarGz => {
            let file = File::open(&long).map_err(|e| e.to_string())?;
            read_tar_entry(
                tar::Archive::new(GzDecoder::new(BufReader::new(file))),
                &target,
                limit,
            )
        }
        ArchiveKind::Gz => {
            let file = File::open(&long).map_err(|e| e.to_string())?;
            let mut gz = GzDecoder::new(BufReader::new(file));
            read_limited(&mut gz, 0, limit)
        }
        ArchiveKind::SevenZip => {
            let extracted = extract_to_temp(archive, &target)?;
            let mut file = File::open(walk::long_path(&extracted)).map_err(|e| e.to_string())?;
            let size = file.metadata().map(|m| m.len()).unwrap_or(0);
            read_limited(&mut file, size, limit)
        }
    }
}

fn read_tar_entry<R: Read>(
    mut tar: tar::Archive<R>,
    target: &str,
    limit: Option<usize>,
) -> Result<(Vec<u8>, u64, bool), String> {
    let entries = tar.entries().map_err(|e| e.to_string())?;
    for entry_res in entries {
        let mut entry = entry_res.map_err(|e| e.to_string())?;
        let raw = entry
            .path()
            .map_err(|e| e.to_string())?
            .to_string_lossy()
            .into_owned();
        if clean_archive_entry(&raw).as_deref() == Some(target)
            && !entry.header().entry_type().is_dir()
        {
            let size = entry.header().size().unwrap_or(0);
            return read_limited(&mut entry, size, limit);
        }
    }
    Err("Entry was not found in the TAR archive.".into())
}

fn read_limited(
    reader: &mut impl Read,
    known_size: u64,
    limit: Option<usize>,
) -> Result<(Vec<u8>, u64, bool), String> {
    match limit {
        Some(max) => {
            let mut buf = Vec::with_capacity(max.min(64 * 1024));
            let mut handle = reader.take((max + 1) as u64);
            handle.read_to_end(&mut buf).map_err(|e| e.to_string())?;
            let truncated = buf.len() > max;
            if truncated {
                buf.truncate(max);
            }
            let total = if known_size > 0 {
                known_size
            } else {
                buf.len() as u64
            };
            Ok((buf, total, truncated))
        }
        None => {
            let mut buf = Vec::new();
            reader.read_to_end(&mut buf).map_err(|e| e.to_string())?;
            let total = if known_size > 0 {
                known_size
            } else {
                buf.len() as u64
            };
            Ok((buf, total, false))
        }
    }
}

pub fn read_archive_text(
    archive: &str,
    inner: &str,
    max_bytes: Option<usize>,
) -> Result<TextPreview, String> {
    let archive = normalize_path(archive);
    let limit = max_bytes.unwrap_or(256 * 1024);
    let (bytes, size, truncated) = read_entry_bytes(&archive, inner, Some(limit))?;
    let probe = &bytes[..bytes.len().min(8192)];
    if probe.contains(&0) {
        return Ok(TextPreview {
            encoding: None,
            text: String::new(),
            truncated: false,
            binary: true,
            size,
        });
    }
    Ok(TextPreview {
        encoding: None,
        text: String::from_utf8_lossy(&bytes).into_owned(),
        truncated,
        binary: false,
        size,
    })
}

pub fn extract_to_temp(archive: &str, inner: &str) -> Result<String, String> {
    let archive = normalize_path(archive);
    let target = clean_inner_prefix(inner);
    if target.is_empty() {
        return Err("No entry specified.".into());
    }
    let mtime = fs::metadata(walk::long_path(&archive))
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let key = fnv1a_hex(&format!("{archive}|{mtime}|{target}"));
    let file_name = target.rsplit('/').next().unwrap_or("entry");
    let dir = std::env::temp_dir()
        .join("ce-file-explorer-archive-cache")
        .join(&key);
    let out = dir.join(file_name);
    if out.is_file() {
        return Ok(normalize_path(&out.to_string_lossy()));
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    if detect_kind(&archive)? == ArchiveKind::SevenZip {
        extract_7z_subset(&archive, &[target.clone()], &dir)?;
        let extracted = dir.join(target.replace('/', "\\"));
        if extracted.is_file() {
            return Ok(normalize_path(&extracted.to_string_lossy()));
        }
        return Err("Couldn't extract entry from 7z archive.".into());
    }

    let (bytes, _, _) = read_entry_bytes(&archive, &target, None)?;
    fs::write(&out, &bytes).map_err(|e| e.to_string())?;
    Ok(normalize_path(&out.to_string_lossy()))
}

fn archive_stem(archive: &str) -> String {
    let name = Path::new(archive)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("archive");
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".tar.gz") {
        name[..name.len() - 7].to_string()
    } else if let Some(idx) = name.rfind('.') {
        name[..idx].to_string()
    } else {
        name.to_string()
    }
}

pub fn extract_smart(
    manager: &TransferManager,
    app: Option<&AppHandle>,
    archive: &str,
    dest_dir: &str,
    force_subfolder: bool,
) -> Result<OpResult, String> {
    let archive = normalize_path(archive);
    let dest_dir = normalize_path(dest_dir);
    let items = collect_items(&archive)?;
    let top_roots: HashSet<String> = items
        .iter()
        .filter_map(|item| item.inner.split('/').next().map(|s| s.to_string()))
        .collect();

    let use_dest_directly = !force_subfolder && top_roots.len() <= 1;
    let target_dir = if use_dest_directly {
        dest_dir.clone()
    } else {
        let stem = archive_stem(&archive);
        let dir = free_name(&dest_dir, &stem);
        fs::create_dir_all(walk::long_path(&dir)).map_err(|e| e.to_string())?;
        dir
    };

    let result = extract_filtered(manager, app, &archive, &target_dir, &items, None)?;
    if !use_dest_directly && !result.aborted {
        return Ok(OpResult {
            created: vec![target_dir],
            aborted: false,
            moved_pairs: Vec::new(),
        });
    }
    Ok(result)
}

pub fn extract_entries(
    manager: &TransferManager,
    app: Option<&AppHandle>,
    archive: &str,
    entries: &[String],
    dest_dir: &str,
) -> Result<OpResult, String> {
    let archive = normalize_path(archive);
    let dest_dir = normalize_path(dest_dir);
    let wanted: Vec<String> = entries
        .iter()
        .filter_map(|raw| {
            let inner = raw.split_once("::").map(|(_, r)| r).unwrap_or(raw);
            clean_archive_entry(inner)
        })
        .collect();
    if wanted.is_empty() {
        return Ok(OpResult::default());
    }
    let items = collect_items(&archive)?;
    extract_filtered(manager, app, &archive, &dest_dir, &items, Some(&wanted))
}

fn matches_prefix(inner: &str, wanted: &[String]) -> Option<String> {
    for prefix in wanted {
        if inner == prefix {
            let base = prefix.rsplit('/').next().unwrap_or(prefix);
            return Some(base.to_string());
        }
        if let Some(rest) = inner.strip_prefix(&format!("{prefix}/")) {
            let base = prefix.rsplit('/').next().unwrap_or(prefix);
            return Some(format!("{base}/{rest}"));
        }
    }
    None
}

fn extract_filtered(
    manager: &TransferManager,
    app: Option<&AppHandle>,
    archive: &str,
    target_dir: &str,
    items: &[ArchiveItem],
    wanted: Option<&[String]>,
) -> Result<OpResult, String> {
    let mut handle = manager.begin_job(app, "extract", target_dir);
    if !handle.acquire_slot() {
        handle.complete(true, false, None);
        return Ok(OpResult {
            created: Vec::new(),
            aborted: true,
            moved_pairs: Vec::new(),
        });
    }
    let control = &handle.control;
    let total_files = items
        .iter()
        .filter(|i| !i.is_dir && wanted.is_none_or(|w| matches_prefix(&i.inner, w).is_some()))
        .count() as u64;
    let total_bytes: u64 = items
        .iter()
        .filter(|i| !i.is_dir && wanted.is_none_or(|w| matches_prefix(&i.inner, w).is_some()))
        .map(|i| i.size)
        .sum();
    control.set_totals(total_files, total_bytes, true);
    control.set_phase("running", Some(archive.to_string()), true);

    let kind = detect_kind(archive)?;
    let long = walk::long_path(archive);
    let mut created_top: HashSet<String> = HashSet::new();
    let mut aborted = false;

    match kind {
        ArchiveKind::Zip => {
            let file = File::open(&long).map_err(|e| e.to_string())?;
            let mut zip = ZipArchive::new(BufReader::new(file)).map_err(|e| e.to_string())?;
            let mut buf = vec![0u8; CHUNK_SIZE];
            for i in 0..zip.len() {
                if !control.wait_if_paused() {
                    aborted = true;
                    break;
                }
                let mut entry = zip.by_index(i).map_err(|e| e.to_string())?;
                let Some(clean) = entry.name().ok().as_deref().and_then(clean_archive_entry) else {
                    continue;
                };
                let rel = match wanted {
                    Some(w) => match matches_prefix(&clean, w) {
                        Some(r) => r,
                        None => continue,
                    },
                    None => clean.clone(),
                };
                if let Some(top) = rel.split('/').next() {
                    created_top.insert(walk::join(target_dir, top));
                }
                let out_path = walk::join(target_dir, &rel.replace('/', "\\"));
                if entry.is_dir() {
                    fs::create_dir_all(walk::long_path(&out_path)).map_err(|e| e.to_string())?;
                    continue;
                }
                if let Some(p) = Path::new(&out_path).parent() {
                    fs::create_dir_all(walk::long_path(&p.to_string_lossy()))
                        .map_err(|e| e.to_string())?;
                }
                let mut writer = BufWriter::new(
                    File::create(walk::long_path(&out_path)).map_err(|e| e.to_string())?,
                );
                loop {
                    if !control.wait_if_paused() {
                        aborted = true;
                        break;
                    }
                    let n = entry.read(&mut buf).map_err(|e| e.to_string())?;
                    if n == 0 {
                        break;
                    }
                    writer.write_all(&buf[..n]).map_err(|e| e.to_string())?;
                    control.add_progress(n as u64, 0, Some(&out_path));
                }
                if aborted {
                    break;
                }
                writer.flush().map_err(|e| e.to_string())?;
                control.add_progress(0, 1, Some(&out_path));
            }
        }
        ArchiveKind::Tar | ArchiveKind::TarGz => {
            let file = File::open(&long).map_err(|e| e.to_string())?;
            let reader: Box<dyn Read> = if kind == ArchiveKind::TarGz {
                Box::new(GzDecoder::new(BufReader::new(file)))
            } else {
                Box::new(BufReader::new(file))
            };
            let mut tar = tar::Archive::new(reader);
            let mut buf = vec![0u8; CHUNK_SIZE];
            for entry_res in tar.entries().map_err(|e| e.to_string())? {
                if !control.wait_if_paused() {
                    aborted = true;
                    break;
                }
                let mut entry = entry_res.map_err(|e| e.to_string())?;
                let raw = entry
                    .path()
                    .map_err(|e| e.to_string())?
                    .to_string_lossy()
                    .into_owned();
                let Some(clean) = clean_archive_entry(&raw) else {
                    continue;
                };
                let rel = match wanted {
                    Some(w) => match matches_prefix(&clean, w) {
                        Some(r) => r,
                        None => continue,
                    },
                    None => clean.clone(),
                };
                if let Some(top) = rel.split('/').next() {
                    created_top.insert(walk::join(target_dir, top));
                }
                let out_path = walk::join(target_dir, &rel.replace('/', "\\"));
                if entry.header().entry_type().is_dir() {
                    fs::create_dir_all(walk::long_path(&out_path)).map_err(|e| e.to_string())?;
                    continue;
                }
                if let Some(p) = Path::new(&out_path).parent() {
                    fs::create_dir_all(walk::long_path(&p.to_string_lossy()))
                        .map_err(|e| e.to_string())?;
                }
                let mut writer = BufWriter::new(
                    File::create(walk::long_path(&out_path)).map_err(|e| e.to_string())?,
                );
                loop {
                    if !control.wait_if_paused() {
                        aborted = true;
                        break;
                    }
                    let n = entry.read(&mut buf).map_err(|e| e.to_string())?;
                    if n == 0 {
                        break;
                    }
                    writer.write_all(&buf[..n]).map_err(|e| e.to_string())?;
                    control.add_progress(n as u64, 0, Some(&out_path));
                }
                if aborted {
                    break;
                }
                writer.flush().map_err(|e| e.to_string())?;
                control.add_progress(0, 1, Some(&out_path));
            }
        }
        ArchiveKind::Gz => {
            let name = archive_stem(archive);
            let out_path = free_name(target_dir, &name);
            created_top.insert(out_path.clone());
            let file = File::open(&long).map_err(|e| e.to_string())?;
            let mut gz = GzDecoder::new(BufReader::new(file));
            let mut writer = BufWriter::new(
                File::create(walk::long_path(&out_path)).map_err(|e| e.to_string())?,
            );
            let mut buf = vec![0u8; CHUNK_SIZE];
            loop {
                if !control.wait_if_paused() {
                    aborted = true;
                    break;
                }
                let n = gz.read(&mut buf).map_err(|e| e.to_string())?;
                if n == 0 {
                    break;
                }
                writer.write_all(&buf[..n]).map_err(|e| e.to_string())?;
                control.add_progress(n as u64, 0, Some(&out_path));
            }
            writer.flush().map_err(|e| e.to_string())?;
            control.add_progress(0, 1, Some(&out_path));
        }
        ArchiveKind::SevenZip => {
            let subset: Vec<String> = wanted.map(|w| w.to_vec()).unwrap_or_default();
            extract_7z_subset(archive, &subset, Path::new(target_dir))?;
            for item in items {
                if let Some(top) = item.inner.split('/').next() {
                    let cand = walk::join(target_dir, top);
                    if walk::stat(&cand).is_some() {
                        created_top.insert(cand);
                    }
                }
            }
            control.add_progress(total_bytes, total_files, Some(target_dir));
        }
    }

    handle.complete(aborted, false, None);
    let created = created_top
        .into_iter()
        .filter(|p| walk::stat(p).is_some())
        .collect();
    Ok(OpResult {
        created,
        aborted,
        moved_pairs: Vec::new(),
    })
}

#[cfg(windows)]
fn extract_7z_subset(archive: &str, entries: &[String], dest_dir: &Path) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    fs::create_dir_all(dest_dir).map_err(|e| e.to_string())?;
    let mut cmd = std::process::Command::new("tar.exe");
    cmd.arg("-xf")
        .arg(archive)
        .arg("-C")
        .arg(dest_dir)
        .creation_flags(CREATE_NO_WINDOW);
    for entry in entries {
        cmd.arg(entry);
    }
    let output = cmd
        .output()
        .map_err(|e| format!("Couldn't extract 7z archive: {e}"))?;
    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("7z extraction failed: {}", err.trim()));
    }
    Ok(())
}

#[cfg(not(windows))]
fn extract_7z_subset(_archive: &str, _entries: &[String], _dest_dir: &Path) -> Result<(), String> {
    Err("7z archives are only supported on Windows.".into())
}

struct ZipInput {
    disk_path: String,
    zip_path: String,
    is_dir: bool,
    size: u64,
}

pub fn compress_zip(
    manager: &TransferManager,
    app: Option<&AppHandle>,
    paths: &[String],
    output_zip: &str,
) -> Result<OpResult, String> {
    if paths.is_empty() {
        return Err("Select at least one item to compress.".into());
    }
    let output_zip = normalize_path(output_zip);
    let out_parent =
        parent_of(&output_zip).ok_or_else(|| "Choose a valid output folder.".to_string())?;
    let out_name = Path::new(&output_zip)
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("archive.zip");
    let dest_zip = free_name(&out_parent, out_name);

    let mut handle = manager.begin_job(app, "compress", &dest_zip);
    if !handle.acquire_slot() {
        handle.complete(true, false, None);
        return Ok(OpResult {
            created: Vec::new(),
            aborted: true,
            moved_pairs: Vec::new(),
        });
    }
    let control = &handle.control;
    control.set_phase("measuring", Some("Counting files".into()), true);

    let mut inputs = Vec::new();
    let mut total_bytes = 0u64;
    let mut total_files = 0u64;

    for raw in paths {
        let root = normalize_path(raw);
        let Some(entry) = walk::stat(&root) else {
            continue;
        };
        let base_name = Path::new(&root)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("item")
            .to_string();
        if entry.is_dir() {
            collect_zip_dir(
                &root,
                &base_name,
                &mut inputs,
                &mut total_bytes,
                &mut total_files,
            );
        } else {
            total_bytes = total_bytes.saturating_add(entry.size);
            total_files += 1;
            inputs.push(ZipInput {
                disk_path: root,
                zip_path: base_name,
                is_dir: false,
                size: entry.size,
            });
        }
    }

    control.set_totals(total_files, total_bytes, true);
    control.set_phase("running", Some(dest_zip.clone()), true);

    let out_file = File::create(walk::long_path(&dest_zip))
        .map_err(|e| format!("Couldn't create ZIP file: {e}"))?;
    let mut writer = ZipWriter::new(BufWriter::new(out_file));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut buf = vec![0u8; CHUNK_SIZE];
    let mut aborted = false;

    for input in inputs {
        if !control.wait_if_paused() {
            aborted = true;
            break;
        }
        if input.is_dir {
            let dir_name = if input.zip_path.ends_with('/') {
                input.zip_path
            } else {
                format!("{}/", input.zip_path)
            };
            writer
                .add_directory(dir_name, options)
                .map_err(|e| e.to_string())?;
            continue;
        }
        writer
            .start_file(&input.zip_path, options)
            .map_err(|e| e.to_string())?;
        let mut reader =
            File::open(walk::long_path(&input.disk_path)).map_err(|e| e.to_string())?;
        loop {
            if !control.wait_if_paused() {
                aborted = true;
                break;
            }
            let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            writer.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            control.add_progress(n as u64, 0, Some(&input.disk_path));
        }
        if aborted {
            break;
        }
        control.add_progress(0, 1, Some(&input.disk_path));
        let _ = input.size;
    }

    if aborted {
        drop(writer);
        let _ = fs::remove_file(walk::long_path(&dest_zip));
        handle.complete(true, false, None);
        return Ok(OpResult {
            created: Vec::new(),
            aborted: true,
            moved_pairs: Vec::new(),
        });
    }

    writer.finish().map_err(|e| e.to_string())?;
    handle.complete(false, false, None);
    Ok(OpResult {
        created: vec![dest_zip],
        aborted: false,
        moved_pairs: Vec::new(),
    })
}

fn collect_zip_dir(
    disk_dir: &str,
    zip_dir: &str,
    inputs: &mut Vec<ZipInput>,
    total_bytes: &mut u64,
    total_files: &mut u64,
) {
    inputs.push(ZipInput {
        disk_path: disk_dir.to_string(),
        zip_path: zip_dir.to_string(),
        is_dir: true,
        size: 0,
    });
    let Ok(entries) = walk::read_dir(disk_dir) else {
        return;
    };
    for entry in entries {
        let child_disk = walk::join(disk_dir, &entry.name);
        let child_zip = format!("{zip_dir}/{}", entry.name);
        if entry.is_dir() {
            if !entry.is_reparse() {
                collect_zip_dir(&child_disk, &child_zip, inputs, total_bytes, total_files);
            }
        } else {
            *total_bytes = total_bytes.saturating_add(entry.size);
            *total_files += 1;
            inputs.push(ZipInput {
                disk_path: child_disk,
                zip_path: child_zip,
                is_dir: false,
                size: entry.size,
            });
        }
    }
}

fn fnv1a_hex(input: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in input.as_bytes() {
        hash ^= u64::from(*byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{hash:016x}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_zip_slip_paths() {
        assert_eq!(clean_archive_entry("../evil.txt"), None);
        assert_eq!(clean_archive_entry("sub/../../evil.txt"), None);
        assert_eq!(clean_archive_entry("C:\\evil.txt"), None);
        assert_eq!(
            clean_archive_entry("./src/lib.rs"),
            Some("src/lib.rs".into())
        );
    }

    #[test]
    fn compresses_lists_reads_and_smart_extracts_zip() {
        let root = std::env::temp_dir().join(format!("ce-archive-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        let src = root.join("src");
        let sub = src.join("nested");
        fs::create_dir_all(&sub).unwrap();
        fs::write(src.join("readme.md"), b"# Hello Archive").unwrap();
        fs::write(sub.join("data.txt"), b"inside nested").unwrap();

        let zip_path = root.join("bundle.zip");
        let manager = TransferManager::default();
        let comp = compress_zip(
            &manager,
            None,
            &[src.to_string_lossy().into_owned()],
            &zip_path.to_string_lossy(),
        )
        .unwrap();
        assert_eq!(comp.created.len(), 1);

        let top = list_archive(&comp.created[0], "").unwrap();
        assert_eq!(top.entries.len(), 1);
        assert_eq!(top.entries[0].name, "src");
        assert!(top.entries[0].is_dir);

        let inner = list_archive(&comp.created[0], "src/nested").unwrap();
        assert_eq!(inner.entries.len(), 1);
        assert_eq!(inner.entries[0].name, "data.txt");

        let preview = read_archive_text(&comp.created[0], "src/readme.md", Some(1024)).unwrap();
        assert_eq!(preview.text, "# Hello Archive");
        assert!(!preview.binary);

        let out_dir = root.join("extracted");
        fs::create_dir_all(&out_dir).unwrap();
        let ext = extract_smart(
            &manager,
            None,
            &comp.created[0],
            &out_dir.to_string_lossy(),
            false,
        )
        .unwrap();
        assert!(!ext.aborted);
        // Single top-level dir `src` extracts directly into `out_dir/src` (no double `bundle/src`)
        assert!(
            out_dir
                .join("src")
                .join("nested")
                .join("data.txt")
                .is_file()
        );

        let _ = fs::remove_dir_all(&root);
    }
}
