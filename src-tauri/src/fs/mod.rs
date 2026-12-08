//! The file explorer's backend: listings, file operations, the folder watcher,
//! shell integration, icons, the clipboard, and previews.

pub mod clipboard;
pub mod icons;
pub mod list;
pub mod ops;
pub mod preview;
pub mod progress;
pub mod shell;
pub mod watch;

use tauri::{AppHandle, Manager, State};

use crate::storage::remove::RemoveResult;

async fn blocking<T: Send + 'static>(
    task: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|error| error.to_string())?
}

/// Runs `task` on the main thread, which owns the window and pumps its messages.
async fn on_main<T: Send + 'static>(
    app: &AppHandle,
    task: impl FnOnce(&AppHandle) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    let (sender, receiver) = std::sync::mpsc::channel();
    let handle = app.clone();
    app.run_on_main_thread(move || {
        let _ = sender.send(task(&handle));
    })
    .map_err(|error| error.to_string())?;
    blocking(move || {
        receiver
            .recv()
            .map_err(|_| "The window closed before Windows answered.".to_string())?
    })
    .await
}

fn hwnd_of(window: &tauri::WebviewWindow) -> Option<isize> {
    #[cfg(windows)]
    {
        window.hwnd().ok().map(|handle| handle.0 as isize)
    }
    #[cfg(not(windows))]
    {
        let _ = window;
        None
    }
}

fn hwnd_of_label(app: &AppHandle, label: &str) -> Option<isize> {
    app.get_webview_window(label).and_then(|window| hwnd_of(&window))
}

#[tauri::command]
pub async fn fs_list_dir(path: String) -> Result<list::DirListing, String> {
    blocking(move || list::list_dir(&path)).await
}

#[tauri::command]
pub async fn fs_stat(path: String) -> Result<list::FsEntry, String> {
    blocking(move || list::stat(&path)).await
}

#[tauri::command]
pub async fn fs_known_folders() -> Result<Vec<list::KnownFolder>, String> {
    blocking(|| Ok(list::known_folders())).await
}

/// `%APPDATA%`, `%Desktop%`, and any other set `%NAME%` become a real folder path.
#[tauri::command]
pub async fn fs_expand_path(path: String) -> Result<String, String> {
    blocking(move || Ok(list::expand_path(&path))).await
}

/// Folders that exist, for restoring tabs and favorites.
#[tauri::command]
pub async fn fs_exists(paths: Vec<String>) -> Result<Vec<bool>, String> {
    blocking(move || {
        Ok(paths
            .iter()
            .map(|path| crate::storage::walk::stat(path).is_some() || list::stat(path).is_ok())
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn fs_copy(
    app: AppHandle,
    window: tauri::WebviewWindow,
    paths: Vec<String>,
    dest: String,
) -> Result<ops::OpResult, String> {
    let owner = hwnd_of(&window);
    blocking(move || ops::transfer(&app, &paths, &dest, ops::Transfer::Copy, owner)).await
}

#[tauri::command]
pub async fn fs_move(
    app: AppHandle,
    window: tauri::WebviewWindow,
    paths: Vec<String>,
    dest: String,
) -> Result<ops::OpResult, String> {
    let owner = hwnd_of(&window);
    blocking(move || ops::transfer(&app, &paths, &dest, ops::Transfer::Move, owner)).await
}

#[tauri::command]
pub fn fs_transfer_cancel() {
    progress::cancel();
}

#[tauri::command]
pub async fn fs_rename(path: String, name: String) -> Result<String, String> {
    blocking(move || ops::rename(&path, &name)).await
}

/// Sends `paths` to the Recycle Bin, or deletes them for good when `permanent`.
#[tauri::command]
pub async fn fs_delete(
    app: AppHandle,
    paths: Vec<String>,
    permanent: bool,
) -> Result<RemoveResult, String> {
    let guard = crate::storage::commands::guard(&app);
    blocking(move || {
        Ok(crate::storage::remove::remove(
            &paths,
            permanent,
            &guard,
            false,
            |_| 0,
        ))
    })
    .await
}

#[tauri::command]
pub async fn fs_create_folder(parent: String, name: String) -> Result<String, String> {
    blocking(move || ops::create_folder(&parent, &name)).await
}

#[tauri::command]
pub async fn fs_create_file(parent: String, name: String) -> Result<String, String> {
    blocking(move || ops::create_file(&parent, &name)).await
}

#[tauri::command]
pub async fn fs_write_text(parent: String, name: String, text: String) -> Result<String, String> {
    blocking(move || ops::write_text(&parent, &name, &text)).await
}

#[tauri::command]
pub async fn fs_download_url(parent: String, name: String, url: String) -> Result<String, String> {
    blocking(move || ops::download_url(&parent, &name, &url)).await
}

#[tauri::command]
pub async fn fs_extract_media(parent: String, url: String, audio: bool) -> Result<String, String> {
    blocking(move || ops::extract_media(&parent, &url, audio)).await
}

#[tauri::command]
pub async fn fs_copy_as(source: String, parent: String, name: String) -> Result<String, String> {
    blocking(move || ops::copy_as(&source, &parent, &name)).await
}

#[tauri::command]
pub async fn fs_create_shortcut(
    parent: String,
    name: String,
    target: String,
) -> Result<String, String> {
    blocking(move || ops::create_shortcut(&parent, &name, &target)).await
}

/// The folder that holds file templates, created next to the settings file.
#[tauri::command]
pub async fn fs_templates_dir(app: AppHandle) -> Result<String, String> {
    blocking(move || {
        let settings = crate::app_settings::app_settings(&app)?;
        let base = if settings.settings_folder.is_empty() {
            app.path()
                .app_data_dir()
                .map_err(|error| error.to_string())?
                .to_string_lossy()
                .to_string()
        } else {
            settings.settings_folder
        };
        let path = crate::storage::walk::join(&base, "File Templates");
        std::fs::create_dir_all(crate::storage::walk::long_path(&path))
            .map_err(|error| crate::storage::remove::describe(&error))?;
        Ok(list::normalize_path(&path))
    })
    .await
}

#[tauri::command]
pub fn fs_watch(
    app: AppHandle,
    window: tauri::WebviewWindow,
    watcher: State<'_, watch::FolderWatcher>,
    paths: Vec<String>,
) -> Result<(), String> {
    watcher.watch(&app, window.label(), &paths)
}

#[tauri::command]
pub async fn fs_icons(keys: Vec<String>) -> Result<Vec<icons::IconResult>, String> {
    blocking(move || Ok(icons::icons(&keys))).await
}

#[tauri::command]
pub async fn fs_thumbnail(path: String, size: u32) -> Result<Option<String>, String> {
    blocking(move || Ok(icons::thumbnail(&path, size))).await
}

#[tauri::command]
pub async fn fs_read_text(
    path: String,
    max_bytes: Option<usize>,
) -> Result<preview::TextPreview, String> {
    blocking(move || preview::read_text(&path, max_bytes)).await
}

#[tauri::command]
pub async fn fs_file_details(path: String) -> Result<preview::FileDetails, String> {
    blocking(move || Ok(preview::file_details(&path))).await
}

#[tauri::command]
pub async fn clipboard_set_files(paths: Vec<String>, cut: bool) -> Result<(), String> {
    blocking(move || clipboard::set_files(&paths, cut)).await
}

#[tauri::command]
pub async fn clipboard_get_files() -> Result<clipboard::ClipboardFiles, String> {
    blocking(clipboard::get_files).await
}

#[tauri::command]
pub async fn clipboard_save_image(parent: String, name: String) -> Result<Option<String>, String> {
    blocking(move || clipboard::save_image(&parent, &name)).await
}

#[tauri::command]
pub async fn clipboard_clear() -> Result<(), String> {
    blocking(clipboard::clear).await
}

#[tauri::command]
pub fn clipboard_has_files() -> bool {
    clipboard::has_files()
}

#[tauri::command]
pub async fn shell_open(window: tauri::WebviewWindow, path: String) -> Result<(), String> {
    let owner = hwnd_of(&window);
    blocking(move || shell::open(&path, owner)).await
}

#[tauri::command]
pub async fn shell_open_with(app: AppHandle, window: tauri::WebviewWindow, path: String) -> Result<(), String> {
    let label = window.label().to_string();
    on_main(&app, move |app| shell::open_with(&path, hwnd_of_label(app, &label))).await
}

#[tauri::command]
pub async fn shell_properties(app: AppHandle, window: tauri::WebviewWindow, paths: Vec<String>) -> Result<(), String> {
    let label = window.label().to_string();
    on_main(&app, move |app| shell::properties(&paths, hwnd_of_label(app, &label))).await
}

#[tauri::command]
pub async fn shell_reveal(path: String) -> Result<(), String> {
    blocking(move || shell::reveal(&path)).await
}

#[tauri::command]
pub async fn shell_open_terminal(path: String) -> Result<(), String> {
    blocking(move || shell::open_terminal(&path)).await
}

#[tauri::command]
pub async fn shell_context_menu(
    app: AppHandle,
    window: tauri::WebviewWindow,
    folder: String,
    paths: Vec<String>,
) -> Result<shell::MenuResult, String> {
    let label = window.label().to_string();
    on_main(&app, move |app| {
        let owner = hwnd_of_label(app, &label).ok_or("The window is not ready.")?;
        shell::context_menu(&folder, &paths, owner)
    })
    .await
}

#[tauri::command]
pub fn shell_modifier_keys() -> shell::ModifierKeys {
    shell::modifier_keys()
}

#[tauri::command]
pub async fn shell_run_program(program: String, args: Vec<String>) -> Result<(), String> {
    blocking(move || shell::run_program(&program, &args)).await
}

#[tauri::command]
pub async fn shell_run_script(command: String) -> Result<(), String> {
    blocking(move || shell::run_script(&command)).await
}
