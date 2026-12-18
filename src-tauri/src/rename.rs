//! Preview a batch rename, then rename only the rows the user confirms.

use std::path::{Path, PathBuf};
use std::time::SystemTime;

use chrono::{DateTime, Local};
use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenamePlan {
    pub paths: Vec<String>,
    pub kind: String,
    pub text: String,
    #[serde(default)]
    pub replacement: String,
    #[serde(default = "default_start")]
    pub start: u32,
    #[serde(default = "default_pad")]
    pub pad: u32,
    #[serde(default)]
    pub names: Vec<NameEdit>,
    /// Rename the given files and folders themselves. A folder is not opened.
    #[serde(default)]
    pub roots_only: bool,
    #[serde(default)]
    pub case_mode: String,
    #[serde(default)]
    pub case_target: String,
    #[serde(default)]
    pub case_insensitive: bool,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NameEdit {
    pub from: String,
    pub name: String,
}

fn default_start() -> u32 {
    1
}

fn default_pad() -> u32 {
    2
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenameRow {
    pub from: String,
    pub to: String,
    pub ok: bool,
    pub message: String,
}

pub fn preview(plan: RenamePlan) -> Vec<RenameRow> {
    let items = items_of(&plan.paths, plan.roots_only);
    let width = plan.pad.clamp(1, 6) as usize;
    let compiled_regex: Result<Option<Regex>, String> =
        if plan.kind == "regex" && !plan.text.is_empty() {
            RegexBuilder::new(&plan.text)
                .case_insensitive(plan.case_insensitive)
                .build()
                .map(Some)
                .map_err(|err| format!("Invalid regex: {err}"))
        } else {
            Ok(None)
        };

    if let Err(regex_error) = compiled_regex {
        return items
            .iter()
            .map(|path| {
                let from = path.display().to_string();
                RenameRow {
                    from: from.clone(),
                    to: from,
                    ok: false,
                    message: regex_error.clone(),
                }
            })
            .collect();
    }
    let compiled_regex = compiled_regex.unwrap_or(None);

    let targets: Vec<PathBuf> = items
        .iter()
        .enumerate()
        .map(|(index, path)| {
            let number = plan.start.saturating_add(index as u32);
            let from = path.display().to_string();
            if let Some(edit) = plan.names.iter().find(|edit| edit.from == from) {
                return path
                    .parent()
                    .unwrap_or_else(|| Path::new(""))
                    .join(&edit.name);
            }
            planned_name_v2(path, &plan, compiled_regex.as_ref(), number, width)
        })
        .collect();
    items
        .iter()
        .zip(targets.iter())
        .map(|(path, target)| judge(path, target, &items, &targets))
        .collect()
}

pub fn apply(rows: Vec<RenameRow>) -> Result<Vec<RenameRow>, String> {
    let mut done = Vec::with_capacity(rows.len());
    for row in rows {
        if !row.ok || row.from == row.to {
            done.push(row);
            continue;
        }
        match std::fs::rename(&row.from, &row.to) {
            Ok(()) => done.push(RenameRow {
                ok: false,
                message: "Renamed".into(),
                ..row
            }),
            Err(error) => done.push(RenameRow {
                ok: false,
                message: format!("Couldn't rename: {error}"),
                ..row
            }),
        }
    }
    Ok(done)
}

/// Paths to rename. With `roots_only`, each dropped file or folder is kept and
/// anything inside a dropped folder is left out. Otherwise a folder stands for
/// the files directly inside it.
fn items_of(paths: &[String], roots_only: bool) -> Vec<PathBuf> {
    let mut items = Vec::new();
    for raw in paths {
        let path = PathBuf::from(raw.trim());
        if path.is_file() || (roots_only && path.is_dir()) {
            items.push(path);
            continue;
        }
        if !path.is_dir() {
            continue;
        }
        if let Ok(entries) = std::fs::read_dir(&path) {
            let mut nested = Vec::new();
            for entry in entries.flatten() {
                let child = entry.path();
                if child.is_file() {
                    nested.push(child);
                }
            }
            nested.sort();
            items.extend(nested);
        }
    }
    items.sort_by(|left, right| cmp_path(left, right));
    items.dedup_by(|left, right| cmp_path(left, right) == std::cmp::Ordering::Equal);
    if roots_only {
        without_children(items)
    } else {
        items
    }
}

/// Drops a path when another selected path is one of its parents.
fn without_children(paths: Vec<PathBuf>) -> Vec<PathBuf> {
    let mut kept: Vec<PathBuf> = Vec::new();
    for path in paths {
        if kept.iter().any(|parent| is_inside(parent, &path)) {
            continue;
        }
        kept.push(path);
    }
    kept
}

fn is_inside(parent: &Path, path: &Path) -> bool {
    let mut rest = path.components();
    for part in parent.components() {
        match rest.next() {
            Some(next) if component_eq(&next, &part) => {}
            _ => return false,
        }
    }
    rest.next().is_some()
}

fn component_eq(left: &std::path::Component<'_>, right: &std::path::Component<'_>) -> bool {
    left.as_os_str()
        .to_string_lossy()
        .eq_ignore_ascii_case(&right.as_os_str().to_string_lossy())
}

fn cmp_path(left: &Path, right: &Path) -> std::cmp::Ordering {
    let fold = |path: &Path| -> Vec<String> {
        path.components()
            .map(|part| part.as_os_str().to_string_lossy().to_ascii_lowercase())
            .collect()
    };
    fold(left).cmp(&fold(right))
}

#[allow(dead_code)]
fn planned_name(
    path: &Path,
    kind: &str,
    text: &str,
    replacement: &str,
    number: u32,
    pad: usize,
) -> PathBuf {
    let plan = RenamePlan {
        paths: Vec::new(),
        kind: kind.to_string(),
        text: text.to_string(),
        replacement: replacement.to_string(),
        start: number,
        pad: pad as u32,
        names: Vec::new(),
        roots_only: true,
        case_mode: String::new(),
        case_target: String::new(),
        case_insensitive: false,
    };
    planned_name_v2(path, &plan, None, number, pad)
}

fn planned_name_v2(
    path: &Path,
    plan: &RenamePlan,
    compiled_regex: Option<&Regex>,
    number: u32,
    pad: usize,
) -> PathBuf {
    let parent = path.parent().unwrap_or_else(|| Path::new(""));
    let stem = path
        .file_stem()
        .and_then(|value| value.to_str())
        .unwrap_or("file");
    let extension = path
        .extension()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    let current_name = path
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or(stem);

    let expand = |template: &str| expand_tokens(template, path, stem, extension, number, pad);

    // A folder name is the whole name. "Trip.Photos" is not a file called Trip.
    let file_name = if path.is_dir() {
        match plan.kind.as_str() {
            "prefix" => format!("{}{current_name}", expand(&plan.text)),
            "suffix" => format!("{current_name}{}", expand(&plan.text)),
            "number" => format!("{current_name} {number:0pad$}"),
            "replace" if !plan.text.is_empty() => {
                current_name.replace(&plan.text, &expand(&plan.replacement))
            }
            "regex" => match compiled_regex {
                Some(re) => re
                    .replace_all(current_name, expand(&plan.replacement).as_str())
                    .into_owned(),
                None => current_name.to_string(),
            },
            "case" => transform_case(current_name, &plan.case_mode),
            "template" => {
                let raw = expand(&plan.text);
                if raw.trim().is_empty() {
                    current_name.to_string()
                } else if !plan.case_mode.is_empty() && plan.case_mode != "none" {
                    transform_case(&raw, &plan.case_mode)
                } else {
                    raw
                }
            }
            _ => current_name.to_string(),
        }
    } else {
        match plan.kind.as_str() {
            "prefix" => join_extension(&format!("{}{stem}", expand(&plan.text)), extension),
            "suffix" => join_extension(&format!("{stem}{}", expand(&plan.text)), extension),
            "number" => join_extension(&format!("{stem} {number:0pad$}"), extension),
            "replace" if !plan.text.is_empty() => {
                current_name.replace(&plan.text, &expand(&plan.replacement))
            }
            "regex" => match compiled_regex {
                Some(re) => re
                    .replace_all(current_name, expand(&plan.replacement).as_str())
                    .into_owned(),
                None => current_name.to_string(),
            },
            "case" => apply_case_to_file(stem, extension, &plan.case_mode, &plan.case_target),
            "template" => {
                let expanded = expand(&plan.text);
                if expanded.trim().is_empty() {
                    current_name.to_string()
                } else if plan.text.contains("{ext}") {
                    if !plan.case_mode.is_empty() && plan.case_mode != "none" {
                        transform_case(&expanded, &plan.case_mode)
                    } else {
                        expanded
                    }
                } else {
                    let final_stem = if !plan.case_mode.is_empty() && plan.case_mode != "none" {
                        transform_case(&expanded, &plan.case_mode)
                    } else {
                        expanded
                    };
                    join_extension(&final_stem, extension)
                }
            }
            _ => current_name.to_string(),
        }
    };
    parent.join(file_name)
}

fn apply_case_to_file(stem: &str, extension: &str, mode: &str, target: &str) -> String {
    match target {
        "extension" => {
            let next_ext = transform_case(extension, mode);
            join_extension(stem, &next_ext)
        }
        "all" => {
            let next_stem = transform_case(stem, mode);
            let next_ext = transform_case(extension, mode);
            join_extension(&next_stem, &next_ext)
        }
        _ => {
            let next_stem = transform_case(stem, mode);
            join_extension(&next_stem, extension)
        }
    }
}

fn expand_tokens(
    template: &str,
    path: &Path,
    stem: &str,
    extension: &str,
    number: u32,
    _pad: usize,
) -> String {
    if !template.contains('{') {
        return template.to_string();
    }
    let bare = number.to_string();
    let mut out = template
        .replace("{stem}", stem)
        .replace("{name}", stem)
        .replace("{ext}", extension)
        .replace("{num}", &bare);
    out = replace_number_tokens(&out, number);

    if out.contains("{parent}") {
        let parent_name = path
            .parent()
            .and_then(|p| p.file_name())
            .and_then(|n| n.to_str())
            .unwrap_or("");
        out = out.replace("{parent}", parent_name);
    }

    if out.contains("{date}")
        || out.contains("{modified}")
        || out.contains("{datetime}")
        || out.contains("{created}")
    {
        let meta = std::fs::metadata(path).ok();
        let mod_time = meta
            .as_ref()
            .and_then(|m| m.modified().ok())
            .unwrap_or_else(SystemTime::now);
        let mod_dt: DateTime<Local> = mod_time.into();
        let date_str = mod_dt.format("%Y-%m-%d").to_string();
        let dt_str = mod_dt.format("%Y-%m-%d_%H-%M-%S").to_string();
        out = out
            .replace("{date}", &date_str)
            .replace("{modified}", &date_str)
            .replace("{datetime}", &dt_str);
        if out.contains("{created}") {
            let created_time = meta
                .as_ref()
                .and_then(|m| m.created().ok())
                .unwrap_or(mod_time);
            let created_dt: DateTime<Local> = created_time.into();
            out = out.replace("{created}", &created_dt.format("%Y-%m-%d").to_string());
        }
    }

    if out.contains("{width}") || out.contains("{height}") {
        let dims = crate::fs::images::dimensions(&path.to_string_lossy());
        let (w, h) = dims
            .map(|(w, h)| (w.to_string(), h.to_string()))
            .unwrap_or_else(|| (String::new(), String::new()));
        out = out.replace("{width}", &w).replace("{height}", &h);
    }

    out
}

/// `{n}` is 1, `{nn}` is 01, `{nnn}` is 001. The count of n's is the width.
fn replace_number_tokens(template: &str, number: u32) -> String {
    let chars: Vec<char> = template.chars().collect();
    let mut out = String::with_capacity(template.len());
    let mut index = 0;
    while index < chars.len() {
        if chars[index] == '{' {
            let mut end = index + 1;
            while end < chars.len() && chars[end] == 'n' {
                end += 1;
            }
            if end > index + 1 && end < chars.len() && chars[end] == '}' {
                let width = end - (index + 1);
                out.push_str(&format!("{number:0width$}"));
                index = end + 1;
                continue;
            }
        }
        out.push(chars[index]);
        index += 1;
    }
    out
}

pub fn transform_case(input: &str, mode: &str) -> String {
    match mode {
        "lower" => input.to_lowercase(),
        "upper" => input.to_uppercase(),
        "title" => {
            let words = split_words(input);
            if words.is_empty() {
                input.to_string()
            } else {
                words
                    .iter()
                    .map(|w| capitalize_word(w))
                    .collect::<Vec<_>>()
                    .join(" ")
            }
        }
        "snake" => {
            let words = split_words(input);
            if words.is_empty() {
                input.to_string()
            } else {
                words
                    .iter()
                    .map(|w| w.to_lowercase())
                    .collect::<Vec<_>>()
                    .join("_")
            }
        }
        "kebab" => {
            let words = split_words(input);
            if words.is_empty() {
                input.to_string()
            } else {
                words
                    .iter()
                    .map(|w| w.to_lowercase())
                    .collect::<Vec<_>>()
                    .join("-")
            }
        }
        "camel" => {
            let words = split_words(input);
            if words.is_empty() {
                input.to_string()
            } else {
                words
                    .iter()
                    .enumerate()
                    .map(|(idx, w)| {
                        if idx == 0 {
                            w.to_lowercase()
                        } else {
                            capitalize_word(w)
                        }
                    })
                    .collect::<String>()
            }
        }
        "pascal" => {
            let words = split_words(input);
            if words.is_empty() {
                input.to_string()
            } else {
                words.iter().map(|w| capitalize_word(w)).collect::<String>()
            }
        }
        _ => input.to_string(),
    }
}

fn split_words(input: &str) -> Vec<String> {
    let mut words = Vec::new();
    let mut current = String::new();
    let chars: Vec<char> = input.chars().collect();
    for i in 0..chars.len() {
        let ch = chars[i];
        if ch.is_whitespace() || matches!(ch, '_' | '-' | '.') {
            if !current.is_empty() {
                words.push(std::mem::take(&mut current));
            }
            continue;
        }
        let prev = if i > 0 { Some(chars[i - 1]) } else { None };
        let next = chars.get(i + 1).copied();
        let boundary = if let Some(p) = prev {
            (p.is_lowercase() && ch.is_uppercase())
                || (p.is_uppercase() && ch.is_uppercase() && next.is_some_and(|n| n.is_lowercase()))
                || (p.is_ascii_digit() && ch.is_alphabetic())
        } else {
            false
        };
        if boundary && !current.is_empty() {
            words.push(std::mem::take(&mut current));
        }
        current.push(ch);
    }
    if !current.is_empty() {
        words.push(current);
    }
    words
}

fn capitalize_word(word: &str) -> String {
    let mut chars = word.chars();
    let Some(first) = chars.next() else {
        return String::new();
    };
    let mut out = first.to_uppercase().to_string();
    out.push_str(&chars.as_str().to_lowercase());
    out
}

#[allow(dead_code)]
fn renamed_label(
    name: &str,
    kind: &str,
    text: &str,
    replacement: &str,
    number: u32,
    pad: usize,
) -> String {
    match kind {
        "prefix" => format!("{text}{name}"),
        "suffix" => format!("{name}{text}"),
        "number" => format!("{name} {number:0pad$}"),
        "replace" if !text.is_empty() => name.replace(text, replacement),
        _ => name.to_string(),
    }
}

fn join_extension(stem: &str, extension: &str) -> String {
    if extension.is_empty() {
        stem.to_string()
    } else {
        format!("{stem}.{extension}")
    }
}

fn path_eq_ci(left: &Path, right: &Path) -> bool {
    left.to_string_lossy()
        .eq_ignore_ascii_case(&right.to_string_lossy())
}

fn judge(path: &Path, target: &Path, files: &[PathBuf], targets: &[PathBuf]) -> RenameRow {
    let from = path.display().to_string();
    let to = target.display().to_string();
    if path == target {
        return RenameRow {
            from,
            to,
            ok: false,
            message: "Unchanged".into(),
        };
    }
    let name = target
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    if let Some(problem) = illegal_name(name) {
        return RenameRow {
            from,
            to,
            ok: false,
            message: problem,
        };
    }
    if targets
        .iter()
        .filter(|item| path_eq_ci(item, target))
        .count()
        > 1
    {
        return RenameRow {
            from,
            to,
            ok: false,
            message: "Another selected item would use this name.".into(),
        };
    }
    let same_case_only = path_eq_ci(path, target);
    if !same_case_only && target.exists() && !files.iter().any(|file| path_eq_ci(file, target)) {
        return RenameRow {
            from,
            to,
            ok: false,
            message: "A file or folder with this name already exists.".into(),
        };
    }
    if !same_case_only && files.iter().any(|file| path_eq_ci(file, target)) {
        return RenameRow {
            from,
            to,
            ok: false,
            message: "That name belongs to another selected item.".into(),
        };
    }
    RenameRow {
        from,
        to,
        ok: true,
        message: "Ready".into(),
    }
}

fn illegal_name(name: &str) -> Option<String> {
    if name.is_empty() || name.ends_with('.') || name.ends_with(' ') {
        return Some("That name is not allowed.".into());
    }
    if name.chars().any(|ch| {
        matches!(ch, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*') || (ch as u32) < 32
    }) {
        return Some("The name contains a character Windows does not allow.".into());
    }
    let stem = name.split('.').next().unwrap_or(name);
    const RESERVED: &[&str] = &[
        "CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "COM5", "COM6", "COM7", "COM8",
        "COM9", "LPT1", "LPT2", "LPT3", "LPT4", "LPT5", "LPT6", "LPT7", "LPT8", "LPT9",
    ];
    if RESERVED
        .iter()
        .any(|reserved| stem.eq_ignore_ascii_case(reserved))
    {
        return Some("That name is reserved by Windows.".into());
    }
    None
}

#[cfg(test)]
mod tests {
    use super::{
        RenamePlan, illegal_name, items_of, planned_name, planned_name_v2, renamed_label,
        transform_case,
    };
    use image::{ImageBuffer, Rgba};
    use regex::Regex;
    use std::path::{Path, PathBuf};

    #[test]
    fn prefix_suffix_and_number_keep_the_extension() {
        let path = Path::new(r"C:\Photos\Vacation.jpg");
        assert_eq!(
            planned_name(path, "prefix", "Trip ", "", 1, 2)
                .file_name()
                .unwrap(),
            "Trip Vacation.jpg"
        );
        assert_eq!(
            planned_name(path, "suffix", " final", "", 1, 2)
                .file_name()
                .unwrap(),
            "Vacation final.jpg"
        );
        assert_eq!(
            planned_name(path, "number", "", "", 1, 2)
                .file_name()
                .unwrap(),
            "Vacation 01.jpg"
        );
        assert_eq!(
            planned_name(path, "replace", "Vacation", "Holiday", 1, 2)
                .file_name()
                .unwrap(),
            "Holiday.jpg"
        );
        assert_eq!(
            planned_name(path, "replace", ".jpg", ".png", 1, 2)
                .file_name()
                .unwrap(),
            "Vacation.png"
        );
    }

    #[test]
    fn regex_capture_groups_and_case_transforms() {
        let path = Path::new(r"C:\Photos\IMG_2024_beach.jpg");
        let plan = RenamePlan {
            paths: vec![],
            kind: "regex".into(),
            text: r"^IMG_(\d+)_(.+)\.jpg$".into(),
            replacement: "$2-$1.jpg".into(),
            start: 1,
            pad: 2,
            names: vec![],
            roots_only: true,
            case_mode: String::new(),
            case_target: String::new(),
            case_insensitive: true,
        };
        let re = Regex::new(&plan.text).unwrap();
        assert_eq!(
            planned_name_v2(path, &plan, Some(&re), 1, 2)
                .file_name()
                .unwrap(),
            "beach-2024.jpg"
        );

        assert_eq!(
            transform_case("helloWorld_fileName", "snake"),
            "hello_world_file_name"
        );
        assert_eq!(
            transform_case("helloWorld_fileName", "kebab"),
            "hello-world-file-name"
        );
        assert_eq!(
            transform_case("hello_world-file", "title"),
            "Hello World File"
        );
        assert_eq!(
            transform_case("hello_world_file", "camel"),
            "helloWorldFile"
        );
        assert_eq!(
            transform_case("hello_world_file", "pascal"),
            "HelloWorldFile"
        );
    }

    #[test]
    fn metadata_tokens_expand_parent_date_and_dimensions() {
        let root = std::env::temp_dir().join(format!("ce-rename-meta-{}", std::process::id()));
        let album = root.join("SummerTrip");
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&album).unwrap();
        let img = album.join("shot.png");
        let buf: ImageBuffer<Rgba<u8>, Vec<u8>> =
            ImageBuffer::from_pixel(12, 8, Rgba([10, 20, 30, 255]));
        buf.save(&img).unwrap();

        let plan = RenamePlan {
            paths: vec![],
            kind: "template".into(),
            text: "{parent}_{width}x{height}_{n}".into(),
            replacement: String::new(),
            start: 4,
            pad: 3,
            names: vec![],
            roots_only: true,
            case_mode: String::new(),
            case_target: String::new(),
            case_insensitive: false,
        };
        let planned = planned_name_v2(&img, &plan, None, 4, 3);
        let _ = std::fs::remove_dir_all(&root);
        assert_eq!(planned.file_name().unwrap(), "SummerTrip_12x8_4.png");
    }

    #[test]
    fn number_tokens_are_bare_or_zero_padded() {
        let path = Path::new(r"C:\Photos\Vacation.jpg");
        let plan = |text: &str| RenamePlan {
            paths: vec![],
            kind: "template".into(),
            text: text.into(),
            replacement: String::new(),
            start: 1,
            pad: 3,
            names: vec![],
            roots_only: true,
            case_mode: String::new(),
            case_target: String::new(),
            case_insensitive: false,
        };
        assert_eq!(
            planned_name_v2(path, &plan("{stem}-{n}"), None, 1, 3)
                .file_name()
                .unwrap(),
            "Vacation-1.jpg"
        );
        assert_eq!(
            planned_name_v2(path, &plan("{stem}-{nn}"), None, 1, 3)
                .file_name()
                .unwrap(),
            "Vacation-01.jpg"
        );
        assert_eq!(
            planned_name_v2(path, &plan("{stem}-{nn}-{nnn}"), None, 12, 3)
                .file_name()
                .unwrap(),
            "Vacation-12-012.jpg"
        );
    }

    #[test]
    fn reserved_and_punctuation_names_are_rejected() {
        assert!(illegal_name("CON.txt").is_some());
        assert!(illegal_name("notes?.txt").is_some());
        assert!(illegal_name("notes.txt").is_none());
    }

    #[test]
    fn folder_names_keep_dots() {
        assert_eq!(
            renamed_label("Trip.Photos", "prefix", "2024 ", "", 1, 2),
            "2024 Trip.Photos"
        );
        assert_eq!(
            renamed_label("Trip.Photos", "suffix", " final", "", 1, 2),
            "Trip.Photos final"
        );
        assert_eq!(
            renamed_label("Trip.Photos", "number", "", "", 3, 2),
            "Trip.Photos 03"
        );
        assert_eq!(
            renamed_label("Trip.Photos", "replace", "Trip", "Holiday", 1, 2),
            "Holiday.Photos"
        );
    }

    #[test]
    fn a_dropped_folder_is_renamed_as_a_folder() {
        let root = std::env::temp_dir().join(format!("ce-rename-folder-{}", std::process::id()));
        let folder = root.join("Trip.Photos");
        std::fs::create_dir_all(&folder).unwrap();
        let planned = planned_name(&folder, "prefix", "2024 ", "", 1, 2);
        let _ = std::fs::remove_dir_all(&root);
        assert_eq!(planned.file_name().unwrap(), "2024 Trip.Photos");
    }

    #[test]
    fn a_drop_keeps_roots_and_a_chosen_folder_lists_its_files() {
        let root = std::env::temp_dir().join(format!("ce-rename-roots-{}", std::process::id()));
        let alpha = root.join("Alpha");
        let beta = root.join("Beta");
        let nested = alpha.join("nested");
        std::fs::create_dir_all(&nested).unwrap();
        std::fs::create_dir_all(&beta).unwrap();
        std::fs::write(alpha.join("a.txt"), b"a").unwrap();
        std::fs::write(alpha.join("b.txt"), b"b").unwrap();
        std::fs::write(nested.join("deep.txt"), b"d").unwrap();
        let note = root.join("note.txt");
        std::fs::write(&note, b"n").unwrap();

        let expanded = names(&items_of(&[alpha.display().to_string()], false));
        let dropped = names(&items_of(
            &[
                alpha.display().to_string(),
                beta.display().to_string(),
                note.display().to_string(),
                alpha.join("a.txt").display().to_string(),
                nested.join("deep.txt").display().to_string(),
            ],
            true,
        ));
        let _ = std::fs::remove_dir_all(&root);

        assert_eq!(expanded, vec!["a.txt".to_string(), "b.txt".to_string()]);
        assert_eq!(
            dropped,
            vec![
                "Alpha".to_string(),
                "Beta".to_string(),
                "note.txt".to_string()
            ]
        );
    }

    fn names(paths: &[PathBuf]) -> Vec<String> {
        let mut names: Vec<String> = paths
            .iter()
            .map(|path| path.file_name().unwrap().to_string_lossy().into_owned())
            .collect();
        names.sort();
        names
    }
}
