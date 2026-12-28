use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::{Value as JsonValue, json};
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

const POINTER_STORE: &str = "settings.json";
const POINTER_KEY: &str = "settingsFolder";
const SESSION_KEY: &str = "explorerSession";
const WINDOW_COLOR_KEY: &str = "windowColor";
/// `--app-zinc-950`, the background of the default theme.
const DEFAULT_WINDOW_COLOR: (u8, u8, u8) = (0x09, 0x09, 0x0b);
const SETTINGS_FILE_NAME: &str = "ce-file-explorer.json";
const DEFAULT_ZOOM: u32 = 100;
const MIN_ZOOM: u32 = 60;
const MAX_ZOOM: u32 = 160;
const ZOOM_STEP: u32 = 5;
const DEFAULT_THEME: &str = "zinc";
const DEFAULT_COLOR_MODE: &str = "dark";
const DEFAULT_DENSITY: &str = "100";
const DEFAULT_GROUP_SPACING: u32 = 8;
const MAX_GROUP_SPACING: u32 = 32;
const DEFAULT_EXPLORER_ROW_HEIGHT: u32 = 24;
const MIN_EXPLORER_ROW_HEIGHT: u32 = 16;
const MAX_EXPLORER_ROW_HEIGHT: u32 = 72;
const MIN_DENSITY: u32 = 50;
const MAX_DENSITY: u32 = 150;
const DENSITY_STEP: u32 = 5;
const DEFAULT_FONT_FAMILY: &str = "Segoe UI";
const FONT_FAMILIES: &[&str] = &[
    "Segoe UI",
    "Arial",
    "Calibri",
    "Candara",
    "Consolas",
    "Courier New",
    "Georgia",
    "Segoe UI Variable",
    "Tahoma",
    "Times New Roman",
    "Trebuchet MS",
    "Verdana",
];
const THEMES: &[&str] = &[
    "zinc",
    "nord",
    "catppuccin",
    "solarized",
    "dracula",
    "gruvbox",
    "tokyo",
    "rosepine",
    "github",
    "onedark",
];
const THEME_CSS_FILE_NAME: &str = "ce-file-explorer.css";
const MAX_THEME_CSS_BYTES: u64 = 256 * 1024;
const THEME_CSS_TEMPLATE: &str = "\
/*
ce-file-explorer loads this file on top of the selected theme.
Uncomment a block, edit the colors, and save.
This file is read when ce-file-explorer starts and when its window is focused.

Rules on html[data-theme][data-mode] override the built-in palette.
Shade numbers are roles: 950 is the page, 900 is a raised surface, 800 is hover,
700 is a border, 500 is muted text, and 100 is primary text.
sky is the main accent, violet is a second accent, emerald is success,
amber is a warning, and red is an error. 600 is the solid button color.
*/

/*
html[data-theme][data-mode=\"dark\"] {
  --app-zinc-950: #09090b;
  --app-zinc-900: #18181b;
  --app-zinc-800: #27272a;
  --app-zinc-700: #3f3f46;
  --app-zinc-500: #71717a;
  --app-zinc-300: #d4d4d8;
  --app-zinc-100: #f4f4f5;
  --app-sky-400: #38bdf8;
  --app-sky-500: #0ea5e9;
  --app-sky-600: #0284c7;
  --app-violet-300: #c4b5fd;
  --app-violet-600: #7c3aed;
  --app-emerald-400: #34d399;
  --app-emerald-600: #059669;
  --app-amber-300: #fcd34d;
  --app-red-400: #f87171;
  --app-red-600: #dc2626;
}
*/

/*
html[data-theme][data-mode=\"light\"] {
  --app-zinc-950: #fafafa;
  --app-zinc-900: #f4f4f5;
  --app-zinc-800: #e4e4e7;
  --app-zinc-700: #d4d4d8;
  --app-zinc-500: #71717a;
  --app-zinc-300: #3f3f46;
  --app-zinc-100: #18181b;
  --app-sky-400: #0369a1;
  --app-sky-500: #0284c7;
  --app-sky-600: #0284c7;
  --app-violet-300: #6d28d9;
  --app-violet-600: #7c3aed;
  --app-emerald-400: #059669;
  --app-emerald-600: #059669;
  --app-amber-300: #b45309;
  --app-red-400: #dc2626;
  --app-red-600: #dc2626;
}
*/
";
const COLOR_MODES: &[&str] = &["dark", "light", "system"];
const VIEWS: &[&str] = &[
    "name-only",
    "details",
    "detailed",
    "thumbs-details",
    "adaptive",
    "grid",
    "powershell",
];
const DEFAULT_VIEW: &str = "details";
const PREVIEW_PLACEMENTS: &[&str] = &["side", "bottom"];
const DEFAULT_PREVIEW_PLACEMENT: &str = "side";
const DEFAULT_PANE_COUNT: u32 = 2;
const MAX_FAVORITE_GROUPS: usize = 50;
const MAX_FAVORITES_PER_GROUP: usize = 200;

static SETTINGS_LOCK: Mutex<()> = Mutex::new(());

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FavoriteItem {
    pub id: String,
    pub label: String,
    pub path: String,
    /// Sidebar icon id, such as `folder-sky`. Empty keeps the Windows icon.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub icon: String,
}

impl Default for FavoriteItem {
    fn default() -> Self {
        Self {
            id: String::new(),
            label: String::new(),
            path: String::new(),
            icon: String::new(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct FavoriteGroup {
    pub id: String,
    pub name: String,
    pub collapsed: bool,
    pub items: Vec<FavoriteItem>,
}

impl Default for FavoriteGroup {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: "Favorites".into(),
            collapsed: false,
            items: Vec::new(),
        }
    }
}

/// A saved sidebar icon id. Anything else falls back to the Windows icon.
fn favorite_icon(icon: &str) -> String {
    let icon = icon.trim().to_ascii_lowercase();
    if icon.is_empty()
        || icon.len() > 32
        || !icon
            .chars()
            .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '-')
    {
        return String::new();
    }
    icon
}

/// Name used when an alias was saved without one. Places keep their titles.
fn favorite_label(path: &str) -> String {
    let token = path.trim().trim_end_matches(['\\', '/']);
    if token.eq_ignore_ascii_case("%ThisPC%") {
        return "This PC".into();
    }
    if token.eq_ignore_ascii_case("%RecycleBin%") {
        return "Recycle Bin".into();
    }
    token.rsplit('\\').next().unwrap_or(path).to_string()
}

/// Removes the old built-in Places group. Folders saved in it stay with the first remaining group.
fn drop_places_group(groups: &mut Vec<FavoriteGroup>) {
    let Some(index) = groups.iter().position(|group| group.id == "places") else {
        return;
    };
    let places = groups.remove(index);
    if places.items.is_empty() {
        return;
    }
    if let Some(first) = groups.first_mut() {
        let mut items = places.items;
        items.append(&mut first.items);
        first.items = items;
        return;
    }
    let name = places.name.trim();
    groups.push(FavoriteGroup {
        id: "aliases".into(),
        name: if name.is_empty() || name == "Places" {
            "Aliases".into()
        } else {
            name.to_string()
        },
        collapsed: places.collapsed,
        items: places.items,
    });
}

/// A saved Batch Rename preset.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RenamePreset {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub text: String,
    pub replacement: String,
    pub start: u32,
    pub pad: u32,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub case_mode: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub case_target: String,
    #[serde(default)]
    pub case_insensitive: bool,
}

impl Default for RenamePreset {
    fn default() -> Self {
        Self {
            id: String::new(),
            name: String::new(),
            kind: "prefix".into(),
            text: String::new(),
            replacement: String::new(),
            start: 1,
            pad: 2,
            case_mode: String::new(),
            case_target: String::new(),
            case_insensitive: false,
        }
    }
}

/// One replacement for the Windows icon of a file type.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct IconOverride {
    pub id: String,
    /// `extension` or `mime`.
    #[serde(rename = "match")]
    pub kind: String,
    /// An extension without a dot, or a MIME type such as `image/png`.
    pub value: String,
    /// `system` uses a Windows icon. `upload` uses an image stored as a data URL.
    pub source: String,
    /// A Windows extension or file path, or a `data:image/...` URL.
    pub icon: String,
}

impl Default for IconOverride {
    fn default() -> Self {
        Self {
            id: String::new(),
            kind: String::new(),
            value: String::new(),
            source: String::new(),
            icon: String::new(),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", from = "serde_json::Value")]
pub struct ContextMenuAppearance {
    pub font_size: u8,
    pub padding_y: u8,
    pub padding_x: u8,
    pub icon_size: u8,
    pub icon_gap: u8,
    pub corner_radius: u8,
    pub separator_spacing: u8,
}

impl Default for ContextMenuAppearance {
    fn default() -> Self {
        Self {
            font_size: 14,
            padding_y: 4,
            padding_x: 12,
            icon_size: 14,
            icon_gap: 8,
            corner_radius: 6,
            separator_spacing: 4,
        }
    }
}

impl From<serde_json::Value> for ContextMenuAppearance {
    fn from(value: serde_json::Value) -> Self {
        let defaults = Self::default();
        let read = |key: &str, min: u8, max: u8, fallback: u8| {
            value[key]
                .as_u64()
                .and_then(|n| u8::try_from(n).ok())
                .filter(|n| (min..=max).contains(n))
                .unwrap_or(fallback)
        };
        Self {
            font_size: read("fontSize", 10, 24, defaults.font_size),
            padding_y: read("paddingY", 0, 14, defaults.padding_y),
            padding_x: read("paddingX", 0, 28, defaults.padding_x),
            icon_size: read("iconSize", 10, 28, defaults.icon_size),
            icon_gap: read("iconGap", 0, 20, defaults.icon_gap),
            corner_radius: read("cornerRadius", 0, 20, defaults.corner_radius),
            separator_spacing: read("separatorSpacing", 0, 16, defaults.separator_spacing),
        }
    }
}

/// The `explorer` section of the settings file.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ExplorerFile {
    pub favorite_groups: Vec<FavoriteGroup>,
    pub show_hidden: bool,
    pub show_system: bool,
    pub show_extensions: bool,
    /// Measure folders and show their size in the Size column.
    pub folder_sizes: bool,
    pub show_download_activity: bool,
    pub confirm_delete: bool,
    /// `details` or `grid` for a newly opened tab.
    pub default_view: String,
    /// One to three panes side by side.
    pub pane_count: u32,
    pub preview_visible: bool,
    /// `side` or `bottom`. Split panes always preview along the bottom of each pane.
    pub preview_placement: String,
    /// The Drives section in the sidebar is collapsed.
    pub drives_collapsed: bool,
    /// Folders stay above files. An older file without this key keeps that order.
    #[serde(default = "default_folders_on_top")]
    pub folders_on_top: bool,
    /// Double-clicking a tab closes it. An older file without this key keeps that on.
    #[serde(default = "default_close_tab_on_double_click")]
    pub close_tab_on_double_click: bool,
    /// The single right-click menu of older builds. It is read once, split into `context_menus`, and no longer written.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub context_menu: Vec<ContextMenuEntry>,
    /// One right-click menu per kind of target. An empty list keeps that built-in menu.
    pub context_menus: ContextMenus,
    pub context_menu_appearance: ContextMenuAppearance,
    /// Columns hidden in the details list. Missing on an older file; the session's list is copied once.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hidden_columns: Option<Vec<String>>,
    /// Saved Batch Rename presets.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub rename_presets: Vec<RenamePreset>,
    /// Use the in-app transfer queue and conflict resolver.
    #[serde(default = "default_in_app_transfers")]
    pub in_app_transfers: bool,
    /// Replacements for the Windows icon of a file type. An older file omits this and keeps those icons.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub icon_overrides: Vec<IconOverride>,
    /// Commands that run a file from Quick Look. An older file omits this and uses the built-in runners.
    #[serde(default = "default_code_runners")]
    pub code_runners: Vec<CodeRunner>,
}

/// One Quick Look runner: extensions and a command line.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CodeRunner {
    pub id: String,
    pub extensions: String,
    pub command: String,
}

impl Default for CodeRunner {
    fn default() -> Self {
        Self {
            id: String::new(),
            extensions: String::new(),
            command: String::new(),
        }
    }
}

fn default_code_runners() -> Vec<CodeRunner> {
    [
        ("runner-python", "py, pyw", "python {path}"),
        ("runner-node", "js, mjs, cjs", "node {path}"),
        (
            "runner-powershell",
            "ps1",
            "powershell.exe -NoProfile -ExecutionPolicy Bypass -File {path}",
        ),
        ("runner-batch", "bat, cmd", "{path}"),
    ]
    .into_iter()
    .map(|(id, extensions, command)| CodeRunner {
        id: id.into(),
        extensions: extensions.into(),
        command: command.into(),
    })
    .collect()
}

/// Right-click menus keyed by what was right-clicked.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ContextMenus {
    pub file: Vec<ContextMenuEntry>,
    pub folder: Vec<ContextMenuEntry>,
    pub multiple: Vec<ContextMenuEntry>,
    /// Older Empty space menu. Read once to preserve custom actions, then folded into `folder` and no longer written.
    #[serde(default, skip_serializing)]
    pub background: Vec<ContextMenuEntry>,
    pub sidebar: Vec<ContextMenuEntry>,
    pub convert: Vec<ContextMenuEntry>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub convert_multiple: Vec<ContextMenuEntry>,
}

const MAX_CONTEXT_MENU_ROWS: usize = 80;

/// Built-in commands each menu can show. Mirrors `BUILTIN_COMMANDS` in `frontend/src/lib/context-menu.ts`.
const FILE_BUILTINS: &[&str] = &[
    "open",
    "run",
    "run-as-administrator",
    "open-shortcut-location",
    "quick-look",
    "open-with",
    "cut",
    "copy",
    "copy-other",
    "move-other",
    "add-to-basket",
    "rename",
    "batch-rename",
    "convert",
    "image-to-webp",
    "image-to-png",
    "image-to-jpg",
    "image-resize",
    "extract-smart",
    "extract-to-folder",
    "seven-zip",
    "compress-zip",
    "delete",
    "delete-permanent",
    "bleach",
    "create-shortcut",
    "create-shortcut-desktop",
    "copy-path",
    "copy-name",
    "reveal",
    "properties",
    "more",
];
const FOLDER_BUILTINS: &[&str] = &[
    "open",
    "quick-look",
    "open-tab",
    "open-other",
    "new-folder",
    "new-file",
    "cut",
    "copy",
    "paste-into",
    "copy-other",
    "move-other",
    "add-to-basket",
    "rename",
    "batch-rename",
    "seven-zip",
    "compress-zip",
    "delete",
    "delete-permanent",
    "bleach",
    "refresh",
    "select-all",
    "invert-selection",
    "select-pattern",
    "toggle-flat-view",
    "view-details",
    "view-grid",
    "toggle-hidden",
    "toggle-extensions",
    "toggle-sizes",
    "create-shortcut",
    "create-shortcut-desktop",
    "alias",
    "copy-path",
    "copy-name",
    "terminal",
    "search-here",
    "reveal",
    "properties",
    "more",
];
const MULTIPLE_BUILTINS: &[&str] = &[
    "open",
    "cut",
    "copy",
    "copy-other",
    "move-other",
    "add-to-basket",
    "batch-rename",
    "convert",
    "image-to-webp",
    "image-to-png",
    "image-to-jpg",
    "image-resize",
    "extract-smart",
    "extract-to-folder",
    "seven-zip",
    "compress-zip",
    "delete",
    "delete-permanent",
    "bleach",
    "aliases",
    "copy-path",
    "copy-names",
    "properties",
    "more",
];
const SIDEBAR_BUILTINS: &[&str] = &[
    "open",
    "open-tab",
    "open-other",
    "alias",
    "copy-path",
    "copy-name",
    "terminal",
    "search-here",
    "reveal",
    "properties",
    "more",
];

fn remap_legacy_builtin(builtin: &str) -> Option<&'static str> {
    match builtin {
        "paste" => Some("paste-into"),
        "alias-folder" => Some("alias"),
        "copy-folder-path" => Some("copy-path"),
        "terminal-here" => Some("terminal"),
        "search-folder" => Some("search-here"),
        "reveal-folder" => Some("reveal"),
        "folder-properties" => Some("properties"),
        "folder-more" => Some("more"),
        _ => None,
    }
}

impl ContextMenus {
    fn modes_mut(&mut self) -> [(&mut Vec<ContextMenuEntry>, &'static [&'static str]); 4] {
        [
            (&mut self.file, FILE_BUILTINS),
            (&mut self.folder, FOLDER_BUILTINS),
            (&mut self.multiple, MULTIPLE_BUILTINS),
            (&mut self.sidebar, SIDEBAR_BUILTINS),
        ]
    }

    fn is_empty(&self) -> bool {
        self.file.is_empty()
            && self.folder.is_empty()
            && self.multiple.is_empty()
            && self.background.is_empty()
            && self.sidebar.is_empty()
            && self.convert.is_empty()
            && self.convert_multiple.is_empty()
    }

    /// Splits an older single menu: each built-in goes to the menus it applies to; lines and custom rows go to all.
    fn from_legacy(legacy: &[ContextMenuEntry]) -> Self {
        let mut menus = Self::default();
        for (rows, builtins) in menus.modes_mut() {
            *rows = legacy
                .iter()
                .filter(|entry| {
                    entry.kind != "builtin" || builtins.contains(&entry.builtin.as_str())
                })
                .cloned()
                .collect();
            trim_separators(rows);
        }
        menus
    }

    /// Moves custom rows from an older `background` menu into `folder`, then drops `background`.
    fn fold_legacy_background(&mut self) {
        if self.background.is_empty() {
            return;
        }
        let mut background = std::mem::take(&mut self.background);
        normalize_context_rows(&mut background);
        let mut existing_keys: std::collections::HashSet<_> = self
            .folder
            .iter()
            .filter(|entry| matches!(entry.kind.as_str(), "open" | "script"))
            .map(|entry| {
                (
                    entry.kind.clone(),
                    entry.label.clone(),
                    entry.target.clone(),
                    entry.arguments.clone(),
                )
            })
            .collect();
        let mut existing_ids: std::collections::HashSet<String> =
            self.folder.iter().map(|entry| entry.id.clone()).collect();
        let mut extra_customs = Vec::new();
        for entry in background {
            if !matches!(entry.kind.as_str(), "open" | "script") {
                continue;
            }
            let key = (
                entry.kind.clone(),
                entry.label.clone(),
                entry.target.clone(),
                entry.arguments.clone(),
            );
            if existing_keys.insert(key) && existing_ids.insert(entry.id.clone()) {
                extra_customs.push(entry);
            }
        }
        if extra_customs.is_empty() {
            return;
        }
        if self.folder.is_empty() {
            self.folder = FOLDER_BUILTINS
                .iter()
                .map(|id| ContextMenuEntry {
                    id: format!("builtin:{id}"),
                    kind: "builtin".into(),
                    builtin: (*id).into(),
                    label: String::new(),
                    target: String::new(),
                    arguments: String::new(),
                    enabled: true,
                })
                .collect();
            self.folder.push(ContextMenuEntry {
                id: "sep-background-custom".into(),
                kind: "separator".into(),
                builtin: String::new(),
                label: String::new(),
                target: String::new(),
                arguments: String::new(),
                enabled: true,
            });
        }
        self.folder.extend(extra_customs);
        normalize_context_rows(&mut self.folder);
    }
}

fn trim_separators(rows: &mut Vec<ContextMenuEntry>) {
    let mut out: Vec<ContextMenuEntry> = Vec::with_capacity(rows.len());
    for entry in rows.drain(..) {
        if entry.kind == "separator" && out.last().is_none_or(|last| last.kind == "separator") {
            continue;
        }
        out.push(entry);
    }
    while out.last().is_some_and(|last| last.kind == "separator") {
        out.pop();
    }
    *rows = out;
}

fn normalize_context_rows(rows: &mut Vec<ContextMenuEntry>) {
    rows.truncate(MAX_CONTEXT_MENU_ROWS);
    for entry in rows.iter_mut() {
        entry.id = entry.id.trim().to_string();
        entry.kind = entry.kind.trim().to_string();
        entry.builtin = entry.builtin.trim().to_string();
        entry.label = entry.label.trim().to_string();
        entry.target = entry.target.trim().to_string();
        if entry.kind == "builtin" {
            if let Some(mapped) = remap_legacy_builtin(&entry.builtin) {
                if entry.id == format!("builtin:{}", entry.builtin) {
                    entry.id = format!("builtin:{mapped}");
                }
                entry.builtin = mapped.to_string();
            }
        }
    }
    let mut seen = std::collections::HashSet::new();
    rows.retain(|entry| {
        !entry.id.is_empty()
            && matches!(
                entry.kind.as_str(),
                "builtin" | "separator" | "open" | "script"
            )
            && seen.insert(entry.id.clone())
    });
}

/// One right-click row. A missing menu on an older file stays empty, which means the built-in menu.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ContextMenuEntry {
    pub id: String,
    pub kind: String,
    pub builtin: String,
    pub label: String,
    pub target: String,
    #[serde(skip_serializing_if = "String::is_empty", deserialize_with = "program_arguments")]
    pub arguments: String,
    pub enabled: bool,
}

fn program_arguments<'de, D: serde::Deserializer<'de>>(input: D) -> Result<String, D::Error> {
    Ok(JsonValue::deserialize(input)?.as_str().unwrap_or_default().to_owned())
}

impl Default for ContextMenuEntry {
    fn default() -> Self {
        Self {
            id: String::new(),
            kind: String::new(),
            builtin: String::new(),
            label: String::new(),
            target: String::new(),
            arguments: String::new(),
            enabled: true,
        }
    }
}

fn default_folders_on_top() -> bool {
    true
}

fn default_close_tab_on_double_click() -> bool {
    true
}

fn default_in_app_transfers() -> bool {
    true
}

impl Default for ExplorerFile {
    fn default() -> Self {
        Self {
            favorite_groups: Vec::new(),
            show_hidden: false,
            show_system: false,
            show_extensions: true,
            folder_sizes: false,
            show_download_activity: true,
            confirm_delete: true,
            default_view: DEFAULT_VIEW.into(),
            pane_count: DEFAULT_PANE_COUNT,
            preview_visible: true,
            preview_placement: DEFAULT_PREVIEW_PLACEMENT.into(),
            drives_collapsed: false,
            folders_on_top: true,
            close_tab_on_double_click: true,
            context_menu: Vec::new(),
            context_menus: ContextMenus::default(),
            context_menu_appearance: ContextMenuAppearance::default(),
            hidden_columns: None,
            rename_presets: Vec::new(),
            in_app_transfers: true,
            icon_overrides: Vec::new(),
            code_runners: default_code_runners(),
        }
    }
}

const DETAIL_COLUMNS: &[&str] = &[
    "extension",
    "size",
    "age",
    "modified",
    "created",
    "attributes",
];

/// Drops Name, duplicates, and column ids this build does not draw. `None` stays missing.
fn normalize_hidden_columns(columns: Option<Vec<String>>) -> Option<Vec<String>> {
    let columns = columns?;
    let mut seen = std::collections::HashSet::new();
    let mut next = Vec::new();
    for column in columns {
        let column = column.trim().to_ascii_lowercase();
        if column == "name"
            || !DETAIL_COLUMNS.contains(&column.as_str())
            || !seen.insert(column.clone())
        {
            continue;
        }
        next.push(column);
    }
    Some(next)
}

impl ExplorerFile {
    pub fn normalize(&mut self) {
        if !VIEWS.contains(&self.default_view.trim()) {
            self.default_view = DEFAULT_VIEW.into();
        } else {
            self.default_view = self.default_view.trim().to_string();
        }
        if !(1..=3).contains(&self.pane_count) {
            self.pane_count = DEFAULT_PANE_COUNT;
        }
        if !PREVIEW_PLACEMENTS.contains(&self.preview_placement.trim()) {
            self.preview_placement = DEFAULT_PREVIEW_PLACEMENT.into();
        } else {
            self.preview_placement = self.preview_placement.trim().to_string();
        }
        self.favorite_groups.truncate(MAX_FAVORITE_GROUPS);
        drop_places_group(&mut self.favorite_groups);
        let mut seen_groups = std::collections::HashSet::new();
        for (index, group) in self.favorite_groups.iter_mut().enumerate() {
            group.id = group.id.trim().to_string();
            if group.id.is_empty() || !seen_groups.insert(group.id.clone()) {
                group.id = format!("group-{index}");
                seen_groups.insert(group.id.clone());
            }
            group.name = group.name.trim().to_string();
            if group.name.is_empty() {
                group.name = "Group".into();
            }
            group.items.retain(|item| !item.path.trim().is_empty());
            group.items.truncate(MAX_FAVORITES_PER_GROUP);
            let mut seen_items = std::collections::HashSet::new();
            for (position, item) in group.items.iter_mut().enumerate() {
                item.path = item.path.trim().to_string();
                item.id = item.id.trim().to_string();
                if item.id.is_empty() || !seen_items.insert(item.id.clone()) {
                    item.id = format!("{}-{position}", group.id);
                    seen_items.insert(item.id.clone());
                }
                item.label = item.label.trim().to_string();
                if item.label.is_empty() {
                    item.label = favorite_label(&item.path);
                }
                item.icon = favorite_icon(&item.icon);
            }
        }
        self.favorite_groups
            .retain(|group| !(group.id == "favorites" && group.items.is_empty()));
        self.favorite_groups.truncate(MAX_FAVORITE_GROUPS);
        if !self.context_menu.is_empty() {
            normalize_context_rows(&mut self.context_menu);
            if self.context_menus.is_empty() {
                self.context_menus = ContextMenus::from_legacy(&self.context_menu);
            }
            self.context_menu.clear();
        }
        for (rows, _) in self.context_menus.modes_mut() {
            normalize_context_rows(rows);
        }
        normalize_context_rows(&mut self.context_menus.convert);
        normalize_context_rows(&mut self.context_menus.convert_multiple);
        self.context_menus.fold_legacy_background();
        self.hidden_columns = normalize_hidden_columns(self.hidden_columns.take());
        self.rename_presets.truncate(50);
        for preset in &mut self.rename_presets {
            preset.id = preset.id.trim().to_string();
            preset.name = preset.name.trim().to_string();
            preset.kind = preset.kind.trim().to_string();
            if preset.pad == 0 {
                preset.pad = 2;
            }
        }
        self.rename_presets
            .retain(|preset| !preset.id.is_empty() && !preset.name.is_empty());
        normalize_icon_overrides(&mut self.icon_overrides);
        normalize_code_runners(&mut self.code_runners);
    }
}

const MAX_CODE_RUNNERS: usize = 40;
const MAX_CODE_RUNNER_COMMAND: usize = 2000;

fn normalize_code_runners(runners: &mut Vec<CodeRunner>) {
    runners.truncate(MAX_CODE_RUNNERS);
    let mut seen_ids = std::collections::HashSet::new();
    let mut next_id = 0u32;
    runners.retain_mut(|runner| {
        runner.id = runner.id.trim().to_string();
        if runner.id.is_empty() || !seen_ids.insert(runner.id.clone()) {
            loop {
                runner.id = format!("runner-{next_id}");
                next_id += 1;
                if seen_ids.insert(runner.id.clone()) {
                    break;
                }
            }
        }
        runner.extensions = normalize_runner_extensions(&runner.extensions);
        runner.command = runner.command.trim().to_string();
        if runner.command.len() > MAX_CODE_RUNNER_COMMAND {
            runner.command.truncate(MAX_CODE_RUNNER_COMMAND);
        }
        !runner.extensions.is_empty() && !runner.command.is_empty() && !runner.command.contains('\0')
    });
}

fn normalize_runner_extensions(value: &str) -> String {
    let mut seen = std::collections::HashSet::new();
    let mut next = Vec::new();
    for part in value.split(|ch: char| ch == ',' || ch.is_whitespace()) {
        let extension = normalize_extension_token(part);
        if extension.is_empty() || !seen.insert(extension.clone()) {
            continue;
        }
        next.push(extension);
    }
    next.join(", ")
}

const MAX_ICON_OVERRIDES: usize = 40;
const MAX_ICON_CHARS: usize = 400_000;

fn normalize_icon_overrides(overrides: &mut Vec<IconOverride>) {
    overrides.truncate(MAX_ICON_OVERRIDES);
    let mut seen_ids = std::collections::HashSet::new();
    let mut seen_keys = std::collections::HashSet::new();
    let mut next_id = 0u32;
    overrides.retain_mut(|entry| {
        entry.id = entry.id.trim().to_string();
        if entry.id.is_empty() || !seen_ids.insert(entry.id.clone()) {
            loop {
                entry.id = format!("icon-{next_id}");
                next_id += 1;
                if seen_ids.insert(entry.id.clone()) {
                    break;
                }
            }
        }
        entry.kind = normalize_icon_match(&entry.kind);
        entry.source = normalize_icon_source(&entry.source);
        if entry.kind.is_empty() || entry.source.is_empty() {
            return false;
        }
        entry.value = normalize_icon_value(&entry.kind, &entry.value);
        if entry.value.is_empty() {
            return false;
        }
        entry.icon = normalize_icon_target(&entry.source, &entry.icon);
        seen_keys.insert(format!("{}:{}", entry.kind, entry.value))
    });
}

fn normalize_icon_match(value: &str) -> String {
    match value.trim().to_ascii_lowercase().as_str() {
        "extension" | "ext" => "extension".into(),
        "mime" | "mimetype" | "content-type" | "contenttype" => "mime".into(),
        _ => String::new(),
    }
}

fn normalize_icon_source(value: &str) -> String {
    match value.trim().to_ascii_lowercase().as_str() {
        "system" | "windows" => "system".into(),
        "upload" | "file" | "image" => "upload".into(),
        _ => String::new(),
    }
}

fn normalize_icon_value(kind: &str, value: &str) -> String {
    let value = value.trim().to_ascii_lowercase();
    if kind == "extension" {
        return normalize_extension_token(&value);
    }
    if is_mime_type(&value) {
        value
    } else {
        String::new()
    }
}

fn normalize_extension_token(value: &str) -> String {
    let value = value.trim().trim_start_matches('.');
    if value.is_empty()
        || value.len() > 32
        || !value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' || ch == '+')
    {
        return String::new();
    }
    value.to_string()
}

fn is_mime_type(value: &str) -> bool {
    let Some((left, right)) = value.split_once('/') else {
        return false;
    };
    !left.is_empty()
        && !right.is_empty()
        && !right.contains('/')
        && value.len() <= 127
        && value
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '/' | '.' | '+' | '-' | '_'))
}

fn normalize_icon_target(source: &str, icon: &str) -> String {
    let icon = icon.trim();
    if source == "upload" {
        if icon.starts_with("data:image/")
            && icon.len() <= MAX_ICON_CHARS
            && !icon.contains(['\n', '\r', '\0'])
        {
            return icon.to_string();
        }
        return String::new();
    }
    if icon.is_empty() {
        return String::new();
    }
    if looks_like_path(icon) {
        if icon.len() <= 1024 && !icon.contains(['\n', '\r', '\0']) {
            return icon.to_string();
        }
        return String::new();
    }
    normalize_extension_token(&icon.to_ascii_lowercase())
}

fn looks_like_path(value: &str) -> bool {
    value.contains(['\\', '/']) || (value.len() >= 2 && value.as_bytes()[1] == b':')
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub settings_folder: String,
    pub settings_file: String,
    pub shared: bool,
    pub warning: Option<String>,
    pub font_zoom: u32,
    pub density: String,
    pub explorer_density: String,
    pub explorer_zoom: u32,
    pub explorer_row_height: u32,
    pub font_family: String,
    pub font_weight: u32,
    pub explorer_font_weight: u32,
    pub sidebar_font_weight: u32,
    pub sidebar_zoom: u32,
    pub sidebar_density: String,
    pub sidebar_group_spacing: u32,
    pub theme: String,
    pub color_mode: String,
    pub explorer: ExplorerFile,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AppSettingsPatch {
    pub font_zoom: Option<u32>,
    pub density: Option<String>,
    pub explorer_density: Option<String>,
    pub explorer_zoom: Option<u32>,
    pub explorer_row_height: Option<u32>,
    pub font_family: Option<String>,
    pub sidebar_zoom: Option<u32>,
    pub sidebar_density: Option<String>,
    pub sidebar_group_spacing: Option<u32>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct PortableFile {
    font_zoom: u32,
    density: String,
    /// Empty when an older file has no explorer spacing. Normalize copies `density`.
    #[serde(default)]
    explorer_density: String,
    /// 0 when an older file has no explorer text size. Normalize copies `font_zoom`.
    #[serde(default)]
    explorer_zoom: u32,
    /// Missing on an older file. Rows use the built-in height.
    #[serde(default = "default_explorer_row_height")]
    explorer_row_height: u32,
    font_family: String,
    font_weight: u32,
    explorer_font_weight: u32,
    sidebar_font_weight: u32,
    #[serde(default = "default_group_spacing")]
    sidebar_group_spacing: u32,
    sidebar_zoom: u32,
    sidebar_density: String,
    theme: String,
    color_mode: String,
    deep_search: crate::deep_search::DeepSearchFile,
    /// Folder Rules is no longer used. The section stays so a save does not drop rules an older build wrote.
    #[serde(default = "default_folder_rules")]
    folder_rules: JsonValue,
    explorer: ExplorerFile,
}

impl Default for PortableFile {
    fn default() -> Self {
        Self {
            font_zoom: DEFAULT_ZOOM,
            density: DEFAULT_DENSITY.to_string(),
            explorer_density: DEFAULT_DENSITY.to_string(),
            explorer_zoom: DEFAULT_ZOOM,
            explorer_row_height: DEFAULT_EXPLORER_ROW_HEIGHT,
            font_family: DEFAULT_FONT_FAMILY.to_string(),
            font_weight: 400,
            explorer_font_weight: 400,
            sidebar_font_weight: 400,
            sidebar_group_spacing: DEFAULT_GROUP_SPACING,
            sidebar_zoom: DEFAULT_ZOOM,
            sidebar_density: DEFAULT_DENSITY.to_string(),
            theme: DEFAULT_THEME.to_string(),
            color_mode: DEFAULT_COLOR_MODE.to_string(),
            deep_search: crate::deep_search::DeepSearchFile::default(),
            folder_rules: default_folder_rules(),
            explorer: ExplorerFile::default(),
        }
    }
}

struct Loaded {
    folder: String,
    shared: bool,
    warning: Option<String>,
    file: PortableFile,
}

#[derive(Debug, PartialEq, Eq)]
enum FolderPlan {
    Local,
    Adopt,
    Write,
}

pub fn app_settings(app: &AppHandle) -> Result<AppSettings, String> {
    with_settings_lock(|| {
        let loaded = load_locked(app)?;
        Ok(view_of(&loaded))
    })
}

pub fn settings_folder(app: &AppHandle) -> Result<String, String> {
    let settings = app_settings(app)?;
    if settings.shared {
        Ok(settings.settings_folder)
    } else {
        Ok(String::new())
    }
}

pub fn preview_app_settings(settings_folder: String) -> Result<AppSettings, String> {
    with_settings_lock(|| preview_folder(&settings_folder))
}

pub struct Appearance {
    pub font_zoom: u32,
    pub density: String,
    pub explorer_density: String,
    pub explorer_zoom: u32,
    pub explorer_row_height: u32,
    pub font_family: String,
    pub font_weight: u32,
    pub explorer_font_weight: u32,
    pub sidebar_font_weight: u32,
    pub sidebar_zoom: u32,
    pub sidebar_density: String,
    pub sidebar_group_spacing: u32,
    pub theme: String,
    pub color_mode: String,
}

impl Appearance {
    fn apply(self, file: &mut PortableFile) {
        file.font_zoom = self.font_zoom;
        file.density = self.density;
        file.explorer_density = self.explorer_density;
        file.explorer_zoom = self.explorer_zoom;
        file.explorer_row_height = self.explorer_row_height;
        file.font_family = self.font_family;
        file.font_weight = self.font_weight;
        file.explorer_font_weight = self.explorer_font_weight;
        file.sidebar_font_weight = self.sidebar_font_weight;
        file.sidebar_zoom = self.sidebar_zoom;
        file.sidebar_density = self.sidebar_density;
        file.sidebar_group_spacing = self.sidebar_group_spacing;
        file.theme = self.theme;
        file.color_mode = self.color_mode;
        file.normalize_in_place();
    }
}

pub fn save_app_settings(
    app: &AppHandle,
    settings_folder: String,
    appearance: Appearance,
) -> Result<AppSettings, String> {
    with_settings_lock(|| {
        let loaded = load_locked(app)?;
        let next_folder = normalize_folder(&settings_folder);
        if !next_folder.is_empty() {
            validate_folder(&next_folder)?;
        }
        if loaded.warning.is_some()
            && same_folder(&loaded.folder, &next_folder)
            && settings_path(&next_folder).is_file()
        {
            return Err(loaded.warning.clone().unwrap_or_else(|| {
                "Couldn't read the settings file, so it was left unchanged.".into()
            }));
        }

        let destination_exists = !next_folder.is_empty() && settings_path(&next_folder).is_file();
        let plan = folder_plan(&loaded.folder, &next_folder, destination_exists);

        let saved = match plan {
            FolderPlan::Local => {
                let mut file = loaded.file;
                appearance.apply(&mut file);
                write_local(app, &file)?;
                view_of(&Loaded {
                    folder: String::new(),
                    shared: false,
                    warning: None,
                    file,
                })
            }
            FolderPlan::Adopt => {
                let path = settings_path(&next_folder);
                let file = read_portable_file(&path)?.normalize();
                write_pointer(app, &next_folder)?;
                view_of(&Loaded {
                    folder: next_folder,
                    shared: true,
                    warning: None,
                    file,
                })
            }
            FolderPlan::Write => {
                let mut file = loaded.file;
                appearance.apply(&mut file);
                let path = settings_path(&next_folder);
                write_portable_file(&path, &file)?;
                write_pointer(app, &next_folder)?;
                view_of(&Loaded {
                    folder: next_folder,
                    shared: true,
                    warning: None,
                    file,
                })
            }
        };
        Ok(saved)
    })
}

pub fn patch_app_settings(app: &AppHandle, patch: AppSettingsPatch) -> Result<(), String> {
    if patch.font_zoom.is_none()
        && patch.density.is_none()
        && patch.explorer_density.is_none()
        && patch.explorer_zoom.is_none()
        && patch.explorer_row_height.is_none()
        && patch.font_family.is_none()
        && patch.sidebar_zoom.is_none()
        && patch.sidebar_density.is_none()
        && patch.sidebar_group_spacing.is_none()
    {
        return Ok(());
    }
    with_settings_lock(|| {
        let loaded = load_locked(app)?;
        let zoom = patch.font_zoom.map(clamp_zoom);
        let density = patch.density.as_deref().map(normalize_density);
        let explorer_density = patch.explorer_density.as_deref().map(normalize_density);
        let explorer_zoom = patch.explorer_zoom.map(clamp_zoom);
        let explorer_row_height = patch.explorer_row_height.map(clamp_explorer_row_height);
        let font_family = patch.font_family.as_deref().map(normalize_font_family);
        let sidebar_zoom = patch.sidebar_zoom.map(clamp_zoom);
        let sidebar_density = patch.sidebar_density.as_deref().map(normalize_density);
        let sidebar_group_spacing = patch.sidebar_group_spacing.map(clamp_group_spacing);
        if !loaded.shared {
            if let Some(zoom) = zoom {
                write_local_value(app, "fontZoom", json!(zoom))?;
            }
            if let Some(density) = density {
                write_local_value(app, "density", json!(density))?;
            }
            if let Some(explorer_density) = explorer_density {
                write_local_value(app, "explorerDensity", json!(explorer_density))?;
            }
            if let Some(explorer_zoom) = explorer_zoom {
                write_local_value(app, "explorerZoom", json!(explorer_zoom))?;
            }
            if let Some(explorer_row_height) = explorer_row_height {
                write_local_value(app, "explorerRowHeight", json!(explorer_row_height))?;
            }
            if let Some(font_family) = font_family {
                write_local_value(app, "fontFamily", json!(font_family))?;
            }
            if let Some(sidebar_zoom) = sidebar_zoom {
                write_local_value(app, "sidebarZoom", json!(sidebar_zoom))?;
            }
            if let Some(sidebar_density) = sidebar_density {
                write_local_value(app, "sidebarDensity", json!(sidebar_density))?;
            }
            if let Some(sidebar_group_spacing) = sidebar_group_spacing {
                write_local_value(app, "sidebarGroupSpacing", json!(sidebar_group_spacing))?;
            }
            return Ok(());
        }
        let path = settings_path(&loaded.folder);
        let mut file = read_portable_file(&path)?.normalize();
        if let Some(zoom) = zoom {
            file.font_zoom = zoom;
        }
        if let Some(density) = density {
            file.density = density;
        }
        if let Some(explorer_density) = explorer_density {
            file.explorer_density = explorer_density;
        }
        if let Some(explorer_zoom) = explorer_zoom {
            file.explorer_zoom = explorer_zoom;
        }
        if let Some(explorer_row_height) = explorer_row_height {
            file.explorer_row_height = explorer_row_height;
        }
        if let Some(font_family) = font_family {
            file.font_family = font_family;
        }
        if let Some(sidebar_zoom) = sidebar_zoom {
            file.sidebar_zoom = sidebar_zoom;
        }
        if let Some(sidebar_density) = sidebar_density {
            file.sidebar_density = sidebar_density;
        }
        if let Some(sidebar_group_spacing) = sidebar_group_spacing {
            file.sidebar_group_spacing = sidebar_group_spacing;
        }
        write_portable_file(&path, &file)
    })
}

fn with_settings_lock<T>(body: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    let _guard = SETTINGS_LOCK
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    body()
}

fn preview_folder(settings_folder: &str) -> Result<AppSettings, String> {
    let folder = normalize_folder(settings_folder);
    if folder.is_empty() {
        return Err("Choose a folder.".into());
    }
    validate_folder(&folder)?;
    let path = settings_path(&folder);
    if !path.is_file() {
        return Ok(view_of(&Loaded {
            folder,
            shared: false,
            warning: None,
            file: PortableFile::default(),
        }));
    }
    match read_portable_file(&path) {
        Ok(file) => Ok(view_of(&Loaded {
            folder,
            shared: true,
            warning: None,
            file: file.normalize(),
        })),
        Err(error) => Ok(view_of(&Loaded {
            folder,
            shared: false,
            warning: Some(error),
            file: PortableFile::default(),
        })),
    }
}

fn load_locked(app: &AppHandle) -> Result<Loaded, String> {
    let folder = read_pointer(app)?;
    if folder.is_empty() {
        return Ok(Loaded {
            folder,
            shared: false,
            warning: None,
            file: read_local(app)?,
        });
    }

    let path = settings_path(&folder);
    if !path.is_file() {
        return Ok(Loaded {
            warning: Some(format!("Settings file not found: {}", path.display())),
            folder,
            shared: false,
            file: read_local(app)?,
        });
    }

    match read_portable_file(&path) {
        Ok(file) => Ok(Loaded {
            folder,
            shared: true,
            warning: None,
            file: file.normalize(),
        }),
        Err(error) => Ok(Loaded {
            folder,
            shared: false,
            warning: Some(error),
            file: read_local(app)?,
        }),
    }
}

fn view_of(loaded: &Loaded) -> AppSettings {
    let file = &loaded.file;
    AppSettings {
        settings_file: if loaded.folder.is_empty() {
            String::new()
        } else {
            settings_path(&loaded.folder).display().to_string()
        },
        settings_folder: loaded.folder.clone(),
        shared: loaded.shared,
        warning: loaded.warning.clone(),
        font_zoom: file.font_zoom,
        density: file.density.clone(),
        explorer_density: file.explorer_density.clone(),
        explorer_zoom: file.explorer_zoom,
        explorer_row_height: file.explorer_row_height,
        font_family: file.font_family.clone(),
        font_weight: file.font_weight,
        explorer_font_weight: file.explorer_font_weight,
        sidebar_font_weight: file.sidebar_font_weight,
        sidebar_zoom: file.sidebar_zoom,
        sidebar_density: file.sidebar_density.clone(),
        sidebar_group_spacing: file.sidebar_group_spacing,
        theme: file.theme.clone(),
        color_mode: file.color_mode.clone(),
        explorer: file.explorer.clone(),
    }
}

fn read_local(app: &AppHandle) -> Result<PortableFile, String> {
    let settings = app
        .store(POINTER_STORE)
        .map_err(|error| error.to_string())?;
    let section = |key: &str| settings.get(key);
    let mut file = PortableFile {
        font_zoom: json_u32(section("fontZoom")).unwrap_or(DEFAULT_ZOOM),
        density: json_string(section("density")).unwrap_or_else(|| DEFAULT_DENSITY.to_string()),
        explorer_density: json_string(section("explorerDensity")).unwrap_or_default(),
        explorer_zoom: json_u32(section("explorerZoom")).unwrap_or(0),
        explorer_row_height: json_u32(section("explorerRowHeight"))
            .map(clamp_explorer_row_height)
            .unwrap_or(DEFAULT_EXPLORER_ROW_HEIGHT),
        font_family: json_string(section("fontFamily"))
            .unwrap_or_else(|| DEFAULT_FONT_FAMILY.to_string()),
        font_weight: json_u32(section("fontWeight")).unwrap_or(400),
        explorer_font_weight: json_u32(section("explorerFontWeight")).unwrap_or(400),
        sidebar_font_weight: json_u32(section("sidebarFontWeight")).unwrap_or(400),
        sidebar_zoom: json_u32(section("sidebarZoom")).unwrap_or(DEFAULT_ZOOM),
        sidebar_density: json_string(section("sidebarDensity"))
            .unwrap_or_else(|| DEFAULT_DENSITY.to_string()),
        sidebar_group_spacing: json_u32(section("sidebarGroupSpacing"))
            .map(clamp_group_spacing)
            .unwrap_or(DEFAULT_GROUP_SPACING),
        theme: json_string(section("theme")).unwrap_or_else(|| DEFAULT_THEME.to_string()),
        color_mode: json_string(section("colorMode"))
            .unwrap_or_else(|| DEFAULT_COLOR_MODE.to_string()),
        deep_search: section("deepSearch")
            .and_then(|value| serde_json::from_value(value).ok())
            .unwrap_or_default(),
        folder_rules: section("folderRules")
            .filter(JsonValue::is_object)
            .unwrap_or_else(default_folder_rules),
        explorer: section("explorer")
            .and_then(|value| serde_json::from_value(value).ok())
            .unwrap_or_default(),
    };
    file.normalize_in_place();
    Ok(file)
}

fn write_local(app: &AppHandle, file: &PortableFile) -> Result<(), String> {
    let store = app
        .store(POINTER_STORE)
        .map_err(|error| error.to_string())?;
    store.set("fontZoom", json!(file.font_zoom));
    store.set("density", json!(file.density));
    store.set("explorerDensity", json!(file.explorer_density));
    store.set("explorerZoom", json!(file.explorer_zoom));
    store.set("explorerRowHeight", json!(file.explorer_row_height));
    store.set("fontFamily", json!(file.font_family));
    store.set("fontWeight", json!(file.font_weight));
    store.set("explorerFontWeight", json!(file.explorer_font_weight));
    store.set("sidebarFontWeight", json!(file.sidebar_font_weight));
    store.set("sidebarZoom", json!(file.sidebar_zoom));
    store.set("sidebarDensity", json!(file.sidebar_density));
    store.set("sidebarGroupSpacing", json!(file.sidebar_group_spacing));
    store.set("theme", json!(file.theme));
    store.set("colorMode", json!(file.color_mode));
    store.set("deepSearch", json!(file.deep_search));
    store.set("folderRules", json!(file.folder_rules));
    store.set("explorer", json!(file.explorer));
    store.set(POINTER_KEY, "");
    store.save().map_err(|error| error.to_string())
}

fn write_local_value(app: &AppHandle, key: &str, value: JsonValue) -> Result<(), String> {
    let store = app
        .store(POINTER_STORE)
        .map_err(|error| error.to_string())?;
    store.set(key, value);
    store.save().map_err(|error| error.to_string())
}

fn write_pointer(app: &AppHandle, folder: &str) -> Result<(), String> {
    write_local_value(app, POINTER_KEY, json!(folder))
}

fn read_pointer(app: &AppHandle) -> Result<String, String> {
    let store = app
        .store(POINTER_STORE)
        .map_err(|error| error.to_string())?;
    Ok(json_string(store.get(POINTER_KEY))
        .map(|value| normalize_folder(&value))
        .unwrap_or_default())
}

fn settings_path(folder: &str) -> PathBuf {
    Path::new(folder).join(SETTINGS_FILE_NAME)
}

pub fn theme_css(app: &AppHandle) -> Result<String, String> {
    with_settings_lock(|| {
        let folder = read_pointer(app)?;
        read_theme_css_file(&folder)
    })
}

fn theme_css_path(folder: &str) -> PathBuf {
    Path::new(folder).join(THEME_CSS_FILE_NAME)
}

fn ensure_theme_css_file(folder: &str) -> Result<(), String> {
    if folder.is_empty() || !Path::new(folder).is_dir() {
        return Ok(());
    }
    let path = theme_css_path(folder);
    match fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
    {
        Ok(mut file) => file
            .write_all(THEME_CSS_TEMPLATE.as_bytes())
            .map_err(|error| {
                let _ = fs::remove_file(&path);
                format!("Couldn't create {}: {error}", path.display())
            }),
        Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => Ok(()),
        Err(error) => Err(format!("Couldn't create {}: {error}", path.display())),
    }
}

fn read_theme_css_file(folder: &str) -> Result<String, String> {
    if folder.is_empty() {
        return Ok(String::new());
    }
    ensure_theme_css_file(folder)?;
    let path = theme_css_path(folder);
    if !path.is_file() {
        return Ok(String::new());
    }
    let metadata = fs::metadata(&path)
        .map_err(|error| format!("Couldn't read {}: {error}", path.display()))?;
    if metadata.len() > MAX_THEME_CSS_BYTES {
        return Err(format!(
            "{} is larger than 256 KB, so it was not loaded.",
            path.display()
        ));
    }
    let bytes =
        fs::read(&path).map_err(|error| format!("Couldn't read {}: {error}", path.display()))?;
    if bytes.contains(&0) {
        return Err(format!("{} is not a text stylesheet.", path.display()));
    }
    let text =
        String::from_utf8(bytes).map_err(|_| format!("{} is not valid UTF-8.", path.display()))?;
    Ok(text.trim_start_matches('\u{feff}').to_string())
}

fn read_portable_file(path: &Path) -> Result<PortableFile, String> {
    let bytes =
        fs::read(path).map_err(|error| format!("Couldn't read {}: {error}", path.display()))?;
    serde_json::from_slice(&bytes).map_err(|error| {
        format!(
            "{} is not valid ce-file-explorer settings: {error}",
            path.display()
        )
    })
}

fn write_portable_file(path: &Path, file: &PortableFile) -> Result<(), String> {
    let mut payload = serde_json::to_vec_pretty(file)
        .map_err(|error| format!("Couldn't save settings: {error}"))?;
    payload.push(b'\n');
    let temporary = path.with_extension("json.tmp");
    fs::write(&temporary, &payload)
        .map_err(|error| format!("Couldn't save {}: {error}", path.display()))?;
    if fs::rename(&temporary, path).is_ok() {
        return Ok(());
    }
    let wrote = fs::write(path, &payload);
    let _ = fs::remove_file(&temporary);
    wrote.map_err(|error| format!("Couldn't save {}: {error}", path.display()))
}

fn validate_folder(folder: &str) -> Result<(), String> {
    let path = Path::new(folder);
    if path.is_dir() {
        return Ok(());
    }
    if path.exists() {
        return Err(format!("{folder} is not a folder."));
    }
    Err(format!("Folder does not exist: {folder}"))
}

fn json_string(value: Option<JsonValue>) -> Option<String> {
    let text = value?.as_str()?.trim().to_string();
    if text.is_empty() { None } else { Some(text) }
}

fn json_u32(value: Option<JsonValue>) -> Option<u32> {
    let number = value?.as_u64()?;
    u32::try_from(number).ok()
}

impl PortableFile {
    fn normalize(mut self) -> Self {
        self.normalize_in_place();
        self
    }

    fn normalize_in_place(&mut self) {
        self.font_zoom = clamp_zoom(self.font_zoom);
        self.density = normalize_density(&self.density);
        if self.explorer_density.trim().is_empty() {
            self.explorer_density = self.density.clone();
        }
        self.explorer_density = normalize_density(&self.explorer_density);
        if self.explorer_zoom == 0 {
            self.explorer_zoom = self.font_zoom;
        }
        self.explorer_zoom = clamp_zoom(self.explorer_zoom);
        self.explorer_row_height = clamp_explorer_row_height(self.explorer_row_height);
        self.font_family = normalize_font_family(&self.font_family);
        self.font_weight = ((self.font_weight.clamp(100, 900) + 50) / 100 * 100).min(900);
        self.explorer_font_weight =
            ((self.explorer_font_weight.clamp(100, 900) + 50) / 100 * 100).min(900);
        self.sidebar_font_weight =
            ((self.sidebar_font_weight.clamp(100, 900) + 50) / 100 * 100).min(900);
        self.sidebar_zoom = clamp_zoom(self.sidebar_zoom);
        self.sidebar_density = normalize_density(&self.sidebar_density);
        self.sidebar_group_spacing = clamp_group_spacing(self.sidebar_group_spacing);
        self.theme = normalize_theme(&self.theme);
        self.color_mode = normalize_color_mode(&self.color_mode);
        self.deep_search.normalize();
        if !self.folder_rules.is_object() {
            self.folder_rules = default_folder_rules();
        }
        self.explorer.normalize();
    }
}

/// Machine-local values in `settings.json` that never go to the portable file.
pub fn read_local_value(app: &AppHandle, key: &str) -> Option<JsonValue> {
    let store = app.store(POINTER_STORE).ok()?;
    store.get(key)
}

pub fn write_machine_value(app: &AppHandle, key: &str, value: JsonValue) -> Result<(), String> {
    with_settings_lock(|| write_local_value(app, key, value))
}

/// The page's background when the app last ran, or the default theme's.
/// The window opens in this color before the page can paint.
pub fn window_color(app: &AppHandle) -> (u8, u8, u8) {
    json_string(read_local_value(app, WINDOW_COLOR_KEY))
        .and_then(|text| parse_color(&text))
        .unwrap_or(DEFAULT_WINDOW_COLOR)
}

pub fn save_window_color(app: &AppHandle, color: &str) -> Result<(), String> {
    if parse_color(color).is_none() {
        return Err(format!("{color} is not a #rrggbb color."));
    }
    if json_string(read_local_value(app, WINDOW_COLOR_KEY)).as_deref() == Some(color) {
        return Ok(());
    }
    write_machine_value(app, WINDOW_COLOR_KEY, json!(color))
}

fn parse_color(text: &str) -> Option<(u8, u8, u8)> {
    let hex = text.strip_prefix('#').filter(|hex| hex.len() == 6)?;
    let value = u32::from_str_radix(hex, 16).ok()?;
    let [_, red, green, blue] = value.to_be_bytes();
    Some((red, green, blue))
}

/// Open tabs, pane widths, and the active pane. Kept on this computer only.
pub fn load_session(app: &AppHandle) -> Option<JsonValue> {
    read_local_value(app, SESSION_KEY).filter(JsonValue::is_object)
}

pub fn save_session(app: &AppHandle, session: JsonValue) -> Result<(), String> {
    if !session.is_object() {
        return Err("The session must be an object.".into());
    }
    write_machine_value(app, SESSION_KEY, session)
}

pub fn load_deep_search(app: &AppHandle) -> Result<crate::deep_search::DeepSearchFile, String> {
    with_settings_lock(|| {
        let mut file = load_locked(app)?.file.deep_search;
        file.normalize();
        Ok(file)
    })
}

pub fn save_deep_search(
    app: &AppHandle,
    mut next: crate::deep_search::DeepSearchFile,
) -> Result<crate::deep_search::DeepSearchFile, String> {
    next.normalize();
    let saved = next.clone();
    save_section(app, move |file| file.deep_search = next)?;
    Ok(saved)
}

pub fn save_explorer(app: &AppHandle, mut next: ExplorerFile) -> Result<ExplorerFile, String> {
    next.normalize();
    let saved = next.clone();
    save_section(app, move |file| file.explorer = next)?;
    Ok(saved)
}

/// Writes one section of the settings to wherever settings live now, and
/// keeps every other value already in the file.
fn save_section(app: &AppHandle, apply: impl FnOnce(&mut PortableFile)) -> Result<(), String> {
    with_settings_lock(|| {
        let loaded = load_locked(app)?;
        if loaded.warning.is_some()
            && !loaded.folder.is_empty()
            && settings_path(&loaded.folder).is_file()
        {
            return Err(loaded.warning.unwrap_or_else(|| {
                "Couldn't read the settings file, so it was left unchanged.".into()
            }));
        }
        if loaded.shared {
            let path = settings_path(&loaded.folder);
            let mut file = read_portable_file(&path)?.normalize();
            apply(&mut file);
            file.normalize_in_place();
            return write_portable_file(&path, &file);
        }
        let mut file = loaded.file;
        apply(&mut file);
        file.normalize_in_place();
        if loaded.folder.is_empty() {
            return write_local(app, &file);
        }
        write_portable_file(&settings_path(&loaded.folder), &file)
    })
}

fn normalize_theme(value: &str) -> String {
    let value = value.trim();
    if THEMES.contains(&value) {
        value.to_string()
    } else {
        DEFAULT_THEME.to_string()
    }
}

fn normalize_font_family(value: &str) -> String {
    let value = value.trim();
    FONT_FAMILIES
        .iter()
        .find(|family| family.eq_ignore_ascii_case(value))
        .map(|family| (*family).to_string())
        .unwrap_or_else(|| DEFAULT_FONT_FAMILY.to_string())
}

fn normalize_density(value: &str) -> String {
    let value = value.trim().to_ascii_lowercase();
    let percent = match value.as_str() {
        "cozy" => 125,
        "default" => 100,
        "compact" => 75,
        other => match other.parse::<u32>() {
            Ok(parsed) if parsed > 0 => parsed,
            _ => return DEFAULT_DENSITY.to_string(),
        },
    };
    clamp_density(percent).to_string()
}

fn clamp_density(value: u32) -> u32 {
    let stepped = value.saturating_add(DENSITY_STEP / 2) / DENSITY_STEP * DENSITY_STEP;
    stepped.clamp(MIN_DENSITY, MAX_DENSITY)
}

fn normalize_color_mode(value: &str) -> String {
    let value = value.trim();
    if COLOR_MODES.contains(&value) {
        value.to_string()
    } else {
        DEFAULT_COLOR_MODE.to_string()
    }
}

fn clamp_zoom(value: u32) -> u32 {
    if value == 0 {
        return DEFAULT_ZOOM;
    }
    let stepped = value.saturating_add(ZOOM_STEP / 2) / ZOOM_STEP * ZOOM_STEP;
    stepped.clamp(MIN_ZOOM, MAX_ZOOM)
}

fn default_group_spacing() -> u32 {
    DEFAULT_GROUP_SPACING
}

fn clamp_group_spacing(value: u32) -> u32 {
    value.min(MAX_GROUP_SPACING)
}

fn default_folder_rules() -> JsonValue {
    json!({ "enabled": true, "folders": [] })
}

fn default_explorer_row_height() -> u32 {
    DEFAULT_EXPLORER_ROW_HEIGHT
}

fn clamp_explorer_row_height(value: u32) -> u32 {
    if value == 0 {
        return DEFAULT_EXPLORER_ROW_HEIGHT;
    }
    value.clamp(MIN_EXPLORER_ROW_HEIGHT, MAX_EXPLORER_ROW_HEIGHT)
}

fn normalize_folder(value: &str) -> String {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    let stripped = trimmed.trim_end_matches(['/', '\\']);
    if stripped.is_empty() {
        return trimmed.to_string();
    }
    let bytes = stripped.as_bytes();
    if bytes.len() == 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        return format!("{stripped}\\");
    }
    stripped.to_string()
}

fn same_folder(left: &str, right: &str) -> bool {
    normalize_folder(left).eq_ignore_ascii_case(&normalize_folder(right))
}

fn folder_plan(previous: &str, next: &str, destination_exists: bool) -> FolderPlan {
    if next.is_empty() {
        return FolderPlan::Local;
    }
    if !same_folder(previous, next) && destination_exists {
        return FolderPlan::Adopt;
    }
    FolderPlan::Write
}

#[cfg(test)]
mod tests {
    use super::{
        DEFAULT_ZOOM, ExplorerFile, FavoriteGroup, FavoriteItem, FolderPlan, IconOverride,
        PortableFile, clamp_zoom, folder_plan, normalize_folder, parse_color, same_folder,
        write_portable_file,
    };

    #[test]
    fn window_color_takes_only_six_digit_hex() {
        assert_eq!(parse_color("#2e3440"), Some((0x2e, 0x34, 0x40)));
        for bad in ["", "2e3440", "#fff", "#2e34400", "oklch(0 0 0)"] {
            assert_eq!(parse_color(bad), None, "{bad}");
        }
    }

    fn temp_folder(label: &str) -> std::path::PathBuf {
        let directory = std::env::temp_dir().join(format!(
            "ce-file-explorer-{label}-{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        std::fs::create_dir_all(&directory).unwrap();
        directory
    }

    #[test]
    fn zoom_stays_on_the_five_percent_steps() {
        assert_eq!(clamp_zoom(0), DEFAULT_ZOOM);
        assert_eq!(clamp_zoom(50), 60);
        assert_eq!(clamp_zoom(60), 60);
        assert_eq!(clamp_zoom(82), 80);
        assert_eq!(clamp_zoom(83), 85);
        assert_eq!(clamp_zoom(160), 160);
        assert_eq!(clamp_zoom(1000), 160);
    }

    #[test]
    fn explorer_density_stays_default_when_an_older_file_omits_it() {
        let file = serde_json::from_str::<PortableFile>(r#"{"density":"75"}"#)
            .unwrap()
            .normalize();
        assert_eq!(file.density, "75");
        assert_eq!(file.explorer_density, "75");
    }

    #[test]
    fn explorer_zoom_matches_app_text_when_an_older_file_omits_it() {
        let file = serde_json::from_str::<PortableFile>(r#"{"fontZoom":130}"#)
            .unwrap()
            .normalize();
        assert_eq!(file.font_zoom, 130);
        assert_eq!(file.explorer_zoom, 130);

        let kept = serde_json::from_str::<PortableFile>(r#"{"fontZoom":130,"explorerZoom":80}"#)
            .unwrap()
            .normalize();
        assert_eq!(kept.font_zoom, 130);
        assert_eq!(kept.explorer_zoom, 80);
    }

    #[test]
    fn explorer_row_height_defaults_when_an_older_file_omits_it() {
        let file = serde_json::from_str::<PortableFile>(r#"{"fontZoom":100,"explorerRowGap":12}"#)
            .unwrap()
            .normalize();
        assert_eq!(file.explorer_row_height, super::DEFAULT_EXPLORER_ROW_HEIGHT);

        let kept = serde_json::from_str::<PortableFile>(r#"{"explorerRowHeight":40}"#)
            .unwrap()
            .normalize();
        assert_eq!(kept.explorer_row_height, 40);

        let low = serde_json::from_str::<PortableFile>(r#"{"explorerRowHeight":12}"#)
            .unwrap()
            .normalize();
        assert_eq!(low.explorer_row_height, super::MIN_EXPLORER_ROW_HEIGHT);

        let clamped = serde_json::from_str::<PortableFile>(r#"{"explorerRowHeight":80}"#)
            .unwrap()
            .normalize();
        assert_eq!(clamped.explorer_row_height, super::MAX_EXPLORER_ROW_HEIGHT);
    }

    #[test]
    fn folder_paths_ignore_case_and_a_trailing_slash() {
        assert!(same_folder(r"C:\Settings", r"c:\settings\"));
        assert!(same_folder(r"\\server\share\app", r"\\server\share\app\"));
        assert!(same_folder(r"C:\", r"C:"));
        assert!(!same_folder(r"C:\Settings", r"C:\Settings2"));
        assert_eq!(normalize_folder("  "), "");
    }

    #[test]
    fn preview_reads_an_existing_settings_file() {
        let directory = temp_folder("preview");
        let path = directory.join("ce-file-explorer.json");
        std::fs::write(
            &path,
            br#"{"fontZoom":130,"theme":"nord","colorMode":"light","explorer":{"paneCount":3}}"#,
        )
        .unwrap();

        let preview = super::preview_folder(&directory.to_string_lossy()).unwrap();
        assert!(preview.shared);
        assert_eq!(preview.font_zoom, 130);
        assert_eq!(preview.theme, "nord");
        assert_eq!(preview.color_mode, "light");
        assert_eq!(preview.explorer.pane_count, 3);
        assert!(preview.explorer.show_extensions);
        assert!(preview.settings_file.ends_with("ce-file-explorer.json"));

        let missing = directory.join("missing-folder");
        assert!(super::preview_folder(&missing.to_string_lossy()).is_err());

        let _ = std::fs::remove_dir_all(&directory);
    }

    #[test]
    fn an_existing_file_in_a_new_folder_is_adopted() {
        assert_eq!(folder_plan("", "", false), FolderPlan::Local);
        assert_eq!(folder_plan(r"C:\Old", "", true), FolderPlan::Local);
        assert_eq!(
            folder_plan(r"C:\Settings\", r"C:\Settings", true),
            FolderPlan::Write
        );
        assert_eq!(
            folder_plan(r"C:\Old", r"D:\Shared", true),
            FolderPlan::Adopt
        );
        assert_eq!(
            folder_plan(r"C:\Old", r"D:\Shared", false),
            FolderPlan::Write
        );
    }

    #[test]
    fn a_file_without_explorer_settings_loads_with_defaults_and_round_trips() {
        let directory = temp_folder("settings");
        let path = directory.join("ce-file-explorer.json");
        std::fs::write(
            &path,
            br#"{"fontZoom":130,"toolbarLabels":true,"vaultLockMinutes":45,"launcher":{"hotkey":"Win+Space"}}"#,
        )
        .unwrap();

        let loaded: PortableFile = super::read_portable_file(&path).unwrap().normalize();
        assert_eq!(loaded.font_zoom, 130);
        assert_eq!(loaded.explorer_zoom, 130);
        assert_eq!(loaded.density, "100");
        assert_eq!(loaded.theme, "zinc");
        assert_eq!(loaded.explorer, ExplorerFile::default());
        assert!(loaded.deep_search.show_ignore);
        assert_eq!(loaded.folder_rules["enabled"], true);
        assert!(
            loaded.folder_rules["folders"]
                .as_array()
                .unwrap()
                .is_empty()
        );

        let mut next = loaded;
        next.explorer.show_hidden = true;
        next.explorer.folder_sizes = true;
        next.explorer.pane_count = 1;
        next.explorer.default_view = "grid".into();
        assert!(next.explorer.favorite_groups.is_empty());
        next.explorer.favorite_groups.push(FavoriteGroup {
            id: "group".into(),
            name: "Aliases".into(),
            collapsed: false,
            items: vec![FavoriteItem {
                id: "repos".into(),
                label: String::new(),
                path: r"C:\Repos\".into(),
                icon: String::new(),
            }],
        });
        next.deep_search.ignore = "node_modules/\r\n*.log".into();
        next.folder_rules["folders"]
            .as_array_mut()
            .unwrap()
            .push(serde_json::json!({
                "id": "folder-downloads",
                "path": r"C:\Downloads",
                "enabled": true,
                "rules": []
            }));
        next.normalize_in_place();
        write_portable_file(&path, &next).unwrap();

        let saved: PortableFile = super::read_portable_file(&path).unwrap().normalize();
        assert!(saved.explorer.show_hidden);
        assert!(saved.explorer.folder_sizes);
        assert!(saved.explorer.folders_on_top);
        assert_eq!(saved.explorer.pane_count, 1);
        assert_eq!(saved.explorer.default_view, "grid");
        assert_eq!(saved.explorer.favorite_groups[0].items[0].label, "Repos");
        assert_eq!(saved.font_zoom, 130);
        assert_eq!(saved.deep_search.ignore, "node_modules/\n*.log");
        assert_eq!(saved.folder_rules["enabled"], true);
        assert_eq!(saved.folder_rules["folders"][0]["id"], "folder-downloads");
        assert_eq!(saved.folder_rules["folders"][0]["path"], r"C:\Downloads");
        let raw = std::fs::read_to_string(&path).unwrap();
        assert_eq!(saved.explorer_zoom, 130);
        assert_eq!(
            saved.explorer_row_height,
            super::DEFAULT_EXPLORER_ROW_HEIGHT
        );
        assert!(raw.contains("\"explorerZoom\""));
        assert!(raw.contains("\"explorerRowHeight\""));
        assert!(raw.contains("\"folderRules\""));
        assert!(raw.contains("\"explorer\""));
        assert!(raw.contains("\"favoriteGroups\""));
        assert!(!raw.contains("toolbarLabels"));
        assert!(!raw.contains("vaultLockMinutes"));
        assert_eq!(saved.clone().normalize(), saved);

        let _ = std::fs::remove_dir_all(&directory);
    }

    #[test]
    fn download_activity_defaults_on_and_preserves_opt_out() {
        let mut file: ExplorerFile = serde_json::from_str("{}").unwrap();
        assert!(file.show_download_activity);
        file.show_download_activity = false;
        let saved = serde_json::to_value(file).unwrap();
        assert_eq!(saved["showDownloadActivity"], false);
        assert!(!serde_json::from_value::<ExplorerFile>(saved).unwrap().show_download_activity);
    }

    #[test]
    fn context_menu_appearance_repairs_only_invalid_fields_and_round_trips() {
        let file: ExplorerFile = serde_json::from_str(
            r#"{"showHidden":true,"contextMenuAppearance":{"fontSize":20,"paddingY":0,"iconGap":"bad","iconSize":255}}"#,
        ).unwrap();
        assert!(file.show_hidden);
        assert_eq!(file.context_menu_appearance, super::ContextMenuAppearance {
            font_size: 20,
            padding_y: 0,
            ..Default::default()
        });
        let saved = serde_json::to_string(&file).unwrap();
        let loaded: ExplorerFile = serde_json::from_str(&saved).unwrap();
        assert_eq!(loaded.context_menu_appearance, file.context_menu_appearance);
    }

    #[test]
    fn an_older_file_without_a_context_menu_keeps_the_built_in_menu() {
        let mut file: ExplorerFile = serde_json::from_str(r#"{"showHidden":true}"#).unwrap();
        file.normalize();
        assert!(file.context_menu.is_empty());
        assert_eq!(file.context_menus, super::ContextMenus::default());
    }

    #[test]
    fn an_older_single_context_menu_is_split_into_modes() {
        let mut file: ExplorerFile = serde_json::from_str(
            r#"{"contextMenu":[
                {"id":"builtin:open","kind":"builtin","builtin":"open","enabled":true},
                {"id":"builtin:open-tab","kind":"builtin","builtin":"open-tab","enabled":false},
                {"id":"sep-1","kind":"separator"},
                {"id":"builtin:new-folder","kind":"builtin","builtin":"new-folder"},
                {"id":"script-1","kind":"script","label":"Echo","target":"echo {path}"}
            ]}"#,
        )
        .unwrap();
        file.normalize();
        assert!(file.context_menu.is_empty());
        let ids = |rows: &[super::ContextMenuEntry]| {
            rows.iter().map(|row| row.id.clone()).collect::<Vec<_>>()
        };
        assert_eq!(
            ids(&file.context_menus.file),
            ["builtin:open", "sep-1", "script-1"]
        );
        assert_eq!(
            ids(&file.context_menus.folder),
            [
                "builtin:open",
                "builtin:open-tab",
                "sep-1",
                "builtin:new-folder",
                "script-1"
            ]
        );
        assert!(!file.context_menus.folder[1].enabled);
        assert!(file.context_menus.background.is_empty());
        assert_eq!(file.context_menus.file[2].target, "echo {path}");

        let raw = serde_json::to_string(&file).unwrap();
        assert!(!raw.contains("\"contextMenu\""));
        assert!(!raw.contains("\"background\""));
        assert!(raw.contains("\"contextMenus\""));
        let mut again: ExplorerFile = serde_json::from_str(&raw).unwrap();
        again.normalize();
        assert_eq!(again, file);
    }

    #[test]
    fn open_in_arguments_round_trip() {
        let rows: Vec<super::ContextMenuEntry> = serde_json::from_str(
            r#"[{"kind":"open"},{"kind":"open","arguments":"--safe-mode"},{"kind":"open","arguments":42}]"#,
        ).unwrap();
        assert_eq!(rows[0].arguments, "");
        assert_eq!(rows[1].arguments, "--safe-mode");
        assert_eq!(rows[2].arguments, "");
        let saved = serde_json::to_string(&rows).unwrap();
        assert_eq!(serde_json::from_str::<Vec<super::ContextMenuEntry>>(&saved).unwrap(), rows);
    }

    #[test]
    fn an_older_background_context_menu_folds_custom_rows_into_folder() {
        let mut file: ExplorerFile = serde_json::from_str(
            r#"{"contextMenus":{
                "folder":[
                    {"id":"builtin:paste","kind":"builtin","builtin":"paste","enabled":true},
                    {"id":"builtin:terminal-here","kind":"builtin","builtin":"terminal-here","enabled":true}
                ],
                "background":[
                    {"id":"builtin:new-folder","kind":"builtin","builtin":"new-folder","enabled":true},
                    {"id":"open-vscode","kind":"open","label":"Open in VS Code","target":"C:\\VSCode\\Code.exe","enabled":true}
                ]
            }}"#,
        )
        .unwrap();
        file.normalize();
        assert!(file.context_menus.background.is_empty());
        let ids = |rows: &[super::ContextMenuEntry]| {
            rows.iter().map(|row| row.id.clone()).collect::<Vec<_>>()
        };
        assert_eq!(
            ids(&file.context_menus.folder),
            ["builtin:paste-into", "builtin:terminal", "open-vscode"]
        );
        assert_eq!(file.context_menus.folder[0].builtin, "paste-into");
        assert_eq!(file.context_menus.folder[1].builtin, "terminal");
        let raw = serde_json::to_string(&file).unwrap();
        assert!(!raw.contains("\"background\""));
    }

    #[test]
    fn script_commands_survive_a_custom_file_menu_round_trip() {
        let mut file: ExplorerFile = serde_json::from_str(
            r#"{"contextMenus":{"file":[
                {"id":"admin","kind":"builtin","builtin":"run-as-administrator","label":"Elevate"},
                {"id":"normal","kind":"builtin","builtin":"run","enabled":false}
            ]}}"#,
        )
        .unwrap();
        file.normalize();
        let mut saved: ExplorerFile = serde_json::from_str(&serde_json::to_string(&file).unwrap()).unwrap();
        saved.normalize();
        let rows = saved.context_menus.file;
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].builtin, "run-as-administrator");
        assert_eq!(rows[0].label, "Elevate");
        assert_eq!(rows[1].builtin, "run");
        assert!(!rows[1].enabled);
    }

    #[test]
    fn a_current_context_menu_file_is_left_alone() {
        let mut file: ExplorerFile = serde_json::from_str(
            r#"{"contextMenus":{"file":[{"id":"builtin:copy","kind":"builtin","builtin":"copy","label":"","target":"","enabled":true}]}}"#,
        )
        .unwrap();
        let before = file.clone();
        file.normalize();
        assert_eq!(file, before);
        assert!(file.context_menus.folder.is_empty());
    }

    #[test]
    fn folders_on_top_stays_on_when_an_older_file_omits_it() {
        let file: ExplorerFile = serde_json::from_str(r#"{"showHidden":true}"#).unwrap();
        assert!(file.folders_on_top);
        assert!(file.show_hidden);
    }

    #[test]
    fn close_tab_on_double_click_stays_on_when_an_older_file_omits_it() {
        let file: ExplorerFile = serde_json::from_str(r#"{"showHidden":true}"#).unwrap();
        assert!(file.close_tab_on_double_click);
    }

    #[test]
    fn close_tab_on_double_click_can_be_turned_off() {
        let file: ExplorerFile =
            serde_json::from_str(r#"{"closeTabOnDoubleClick":false}"#).unwrap();
        assert!(!file.close_tab_on_double_click);
    }

    #[test]
    fn favorite_icon_is_optional_and_a_bad_one_is_cleared() {
        let item: FavoriteItem =
            serde_json::from_str(r#"{"id":"a","label":"Repos","path":"C:\\Repos"}"#).unwrap();
        assert_eq!(item.icon, "");
        let kept: FavoriteItem = serde_json::from_str(
            r#"{"id":"a","label":"Repos","path":"C:\\Repos","icon":"folder-sky"}"#,
        )
        .unwrap();
        assert_eq!(kept.icon, "folder-sky");

        let mut file = ExplorerFile::default();
        file.favorite_groups.push(FavoriteGroup {
            id: "g".into(),
            name: "Aliases".into(),
            collapsed: false,
            items: vec![
                FavoriteItem {
                    id: "a".into(),
                    label: "Repos".into(),
                    path: r"C:\Repos".into(),
                    icon: "  Folder-Sky  ".into(),
                },
                FavoriteItem {
                    id: "b".into(),
                    label: "Bad".into(),
                    path: r"C:\Bad".into(),
                    icon: "../nope".into(),
                },
            ],
        });
        file.normalize();
        assert_eq!(file.favorite_groups[0].items[0].icon, "folder-sky");
        assert_eq!(file.favorite_groups[0].items[1].icon, "");
        let plain = serde_json::to_string(&file.favorite_groups[0].items[1]).unwrap();
        assert!(!plain.contains("icon"));
        let colored = serde_json::to_string(&file.favorite_groups[0].items[0]).unwrap();
        assert!(colored.contains("\"icon\":\"folder-sky\""));
    }

    #[test]
    fn hidden_columns_are_optional_and_unknown_ones_are_dropped() {
        let older: ExplorerFile = serde_json::from_str(r#"{"showHidden":true}"#).unwrap();
        assert!(older.hidden_columns.is_none());
        assert!(
            !serde_json::to_string(&ExplorerFile::default())
                .unwrap()
                .contains("hiddenColumns")
        );

        let mut chosen: ExplorerFile =
            serde_json::from_str(r#"{"hiddenColumns":["Size","name","nope","size","attributes"]}"#)
                .unwrap();
        chosen.normalize();
        assert_eq!(
            chosen.hidden_columns,
            Some(vec!["size".to_string(), "attributes".to_string()])
        );
        let raw = serde_json::to_string(&chosen).unwrap();
        assert!(raw.contains("\"hiddenColumns\":[\"size\",\"attributes\"]"));

        let mut shown = ExplorerFile::default();
        shown.hidden_columns = Some(Vec::new());
        shown.normalize();
        assert!(
            serde_json::to_string(&shown)
                .unwrap()
                .contains("\"hiddenColumns\":[]")
        );
    }

    #[test]
    fn bad_explorer_values_fall_back() {
        let mut file = ExplorerFile {
            default_view: "tiles".into(),
            pane_count: 7,
            preview_placement: "beside".into(),
            favorite_groups: vec![
                FavoriteGroup {
                    id: "a".into(),
                    name: "  ".into(),
                    collapsed: false,
                    items: vec![
                        FavoriteItem {
                            id: "x".into(),
                            label: "One".into(),
                            path: r"C:\One".into(),
                            icon: String::new(),
                        },
                        FavoriteItem {
                            id: "x".into(),
                            label: "Two".into(),
                            path: r"C:\Two".into(),
                            icon: String::new(),
                        },
                        FavoriteItem {
                            id: "y".into(),
                            label: "Empty".into(),
                            path: "  ".into(),
                            icon: String::new(),
                        },
                    ],
                },
                FavoriteGroup {
                    id: "a".into(),
                    ..FavoriteGroup::default()
                },
            ],
            ..ExplorerFile::default()
        };
        file.normalize();
        assert_eq!(file.default_view, "details");
        assert_eq!(file.pane_count, 2);
        assert_eq!(file.preview_placement, "side");
        file.preview_placement = "bottom".into();
        file.normalize();
        assert_eq!(file.preview_placement, "bottom");
        assert!(
            file.favorite_groups
                .iter()
                .all(|group| group.id != "places")
        );
        let custom = file
            .favorite_groups
            .iter()
            .find(|group| group.items.len() == 2)
            .unwrap();
        assert_eq!(custom.name, "Group");
        assert_ne!(custom.items[0].id, custom.items[1].id);
        assert_ne!(file.favorite_groups[0].id, file.favorite_groups[1].id);
    }

    #[test]
    fn known_themes_are_kept_and_unknown_themes_fall_back() {
        for theme in super::THEMES {
            let mut file = PortableFile::default();
            file.theme = (*theme).into();
            assert_eq!(file.normalize().theme, *theme);
        }
        let mut file = PortableFile::default();
        file.theme = "nope".into();
        file.color_mode = "sepia".into();
        file.density = "roomy".into();
        let normalized = file.normalize();
        assert_eq!(normalized.theme, "zinc");
        assert_eq!(normalized.color_mode, "dark");
        assert_eq!(normalized.density, "100");
    }

    #[test]
    fn theme_css_reads_a_stylesheet_from_the_settings_folder() {
        let directory = temp_folder("theme-css");
        let folder = directory.to_string_lossy().to_string();

        assert_eq!(super::read_theme_css_file("").unwrap(), "");
        let created = super::read_theme_css_file(&folder).unwrap();
        assert_eq!(created, super::THEME_CSS_TEMPLATE);

        let path = directory.join("ce-file-explorer.css");
        std::fs::write(&path, "\u{feff}html { color: red; }").unwrap();
        assert_eq!(
            super::read_theme_css_file(&folder).unwrap(),
            "html { color: red; }"
        );
        std::fs::write(&path, b"html { color: red; }\0").unwrap();
        assert!(
            super::read_theme_css_file(&folder)
                .unwrap_err()
                .contains("not a text stylesheet")
        );

        let _ = std::fs::remove_dir_all(&directory);
    }

    #[test]
    fn an_older_file_without_icon_overrides_keeps_windows_icons() {
        let mut file: ExplorerFile = serde_json::from_str(r#"{"showHidden":true}"#).unwrap();
        file.normalize();
        assert!(file.icon_overrides.is_empty());
        let raw = serde_json::to_string(&ExplorerFile::default()).unwrap();
        assert!(!raw.contains("iconOverrides"));

        let mut next = ExplorerFile::default();
        next.icon_overrides.push(IconOverride {
            id: String::new(),
            kind: "EXT".into(),
            value: ".TSX".into(),
            source: "system".into(),
            icon: ".TS".into(),
        });
        next.icon_overrides.push(IconOverride {
            id: "dup".into(),
            kind: "extension".into(),
            value: "tsx".into(),
            source: "system".into(),
            icon: "js".into(),
        });
        next.icon_overrides.push(IconOverride {
            id: "mime".into(),
            kind: "mime".into(),
            value: " Image/PNG ".into(),
            source: "file".into(),
            icon: "data:image/png;base64,aaaa".into(),
        });
        next.icon_overrides.push(IconOverride {
            id: "program".into(),
            kind: "extension".into(),
            value: "md".into(),
            source: "windows".into(),
            icon: r"  C:\Windows\notepad.exe  ".into(),
        });
        next.icon_overrides.push(IconOverride {
            id: "bad".into(),
            kind: "size".into(),
            value: "png".into(),
            source: "system".into(),
            icon: "png".into(),
        });
        next.normalize();
        assert_eq!(next.icon_overrides.len(), 3);
        assert_eq!(next.icon_overrides[0].kind, "extension");
        assert_eq!(next.icon_overrides[0].value, "tsx");
        assert_eq!(next.icon_overrides[0].source, "system");
        assert_eq!(next.icon_overrides[0].icon, "ts");
        assert!(!next.icon_overrides[0].id.is_empty());
        assert_eq!(next.icon_overrides[1].value, "image/png");
        assert_eq!(next.icon_overrides[1].source, "upload");
        assert_eq!(next.icon_overrides[1].icon, "data:image/png;base64,aaaa");
        assert_eq!(next.icon_overrides[2].icon, r"C:\Windows\notepad.exe");

        let again: ExplorerFile =
            serde_json::from_str(&serde_json::to_string(&next).unwrap()).unwrap();
        assert_eq!(again.icon_overrides, next.icon_overrides);
    }

    #[test]
    fn an_older_file_without_code_runners_gets_the_built_in_runners() {
        let mut file: ExplorerFile = serde_json::from_str(r#"{"showHidden":true}"#).unwrap();
        file.normalize();
        assert_eq!(file.code_runners, super::default_code_runners());

        let mut kept: ExplorerFile =
            serde_json::from_str(r#"{"codeRunners":[{"id":"py","extensions":".PY, pyw","command":" python {path} "}]}"#)
                .unwrap();
        kept.normalize();
        assert_eq!(kept.code_runners.len(), 1);
        assert_eq!(kept.code_runners[0].extensions, "py, pyw");
        assert_eq!(kept.code_runners[0].command, "python {path}");

        let mut empty: ExplorerFile = serde_json::from_str(r#"{"codeRunners":[]}"#).unwrap();
        empty.normalize();
        assert!(empty.code_runners.is_empty());
    }
}
