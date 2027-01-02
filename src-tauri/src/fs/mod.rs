//! The file explorer's backend: listings, file operations, the folder watcher,
//! shell integration, icons, the clipboard, and previews.

pub mod archive;
pub mod clipboard;
pub mod drag_out;
pub mod icons;
pub mod images;
pub mod list;
pub mod ops;
pub mod preview;
pub mod progress;
pub mod shell;
pub mod seven_zip;

#[tauri::command]
pub async fn shell_seven_zip(
    app: AppHandle,
    manager: State<'_, Arc<transfer::TransferManager>>,
    action: seven_zip::Action,
    paths: Vec<String>,
) -> Result<(), String> {
    let manager = Arc::clone(manager.inner());
    blocking(move || seven_zip::run(action, paths, Some(&app), &manager)).await
}
pub mod transfer;
pub mod watch;

use std::sync::Arc;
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
pub(crate) async fn on_main<T: Send + 'static>(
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

pub(crate) fn hwnd_of(window: &tauri::WebviewWindow) -> Option<isize> {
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
    app.get_webview_window(label)
        .and_then(|window| hwnd_of(&window))
}

#[tauri::command]
pub async fn fs_list_dir(path: String) -> Result<list::DirListing, String> {
    blocking(move || list::list_dir(&path)).await
}

#[tauri::command]
pub async fn fs_hard_links(paths: Vec<String>) -> Result<Vec<String>, String> {
    blocking(move || {
        Ok(paths
            .into_iter()
            .filter(|path| list::is_hard_link(path))
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn fs_list_dir_flat(
    path: String,
    max_entries: Option<usize>,
) -> Result<list::DirListing, String> {
    blocking(move || list::list_dir_flat(&path, max_entries)).await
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
    manager: State<'_, Arc<transfer::TransferManager>>,
    paths: Vec<String>,
    dest: String,
    in_app: Option<bool>,
) -> Result<ops::OpResult, String> {
    let owner = hwnd_of(&window);
    let manager = Arc::clone(&manager);
    let use_in_app = in_app.unwrap_or(true);
    blocking(move || transfer::run_transfer(&manager, &app, &paths, &dest, true, use_in_app, owner))
        .await
}

#[tauri::command]
pub async fn fs_move(
    app: AppHandle,
    window: tauri::WebviewWindow,
    manager: State<'_, Arc<transfer::TransferManager>>,
    paths: Vec<String>,
    dest: String,
    in_app: Option<bool>,
) -> Result<ops::OpResult, String> {
    let owner = hwnd_of(&window);
    let manager = Arc::clone(&manager);
    let use_in_app = in_app.unwrap_or(true);
    blocking(move || {
        transfer::run_transfer(&manager, &app, &paths, &dest, false, use_in_app, owner)
    })
    .await
}

#[tauri::command]
pub fn fs_transfer_cancel(manager: State<'_, Arc<transfer::TransferManager>>) {
    progress::cancel();
    manager.cancel_all();
}

#[tauri::command]
pub fn fs_transfer_pause(manager: State<'_, Arc<transfer::TransferManager>>, id: u64) {
    manager.pause(id);
}

#[tauri::command]
pub fn fs_transfer_resume(manager: State<'_, Arc<transfer::TransferManager>>, id: u64) {
    manager.resume(id);
}

#[tauri::command]
pub fn fs_transfer_cancel_job(manager: State<'_, Arc<transfer::TransferManager>>, id: u64) {
    if !progress::cancel_recycle(id) {
        manager.cancel_job(id);
    }
}

#[tauri::command]
pub fn fs_transfer_set_parallel(
    manager: State<'_, Arc<transfer::TransferManager>>,
    parallel: bool,
) {
    manager.set_parallel(parallel);
}

#[tauri::command]
pub fn fs_transfer_resolve_conflict(
    manager: State<'_, Arc<transfer::TransferManager>>,
    job_id: u64,
    resolution: String,
    apply_all: bool,
) -> Result<(), String> {
    manager.resolve_conflict(job_id, resolution, apply_all)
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
        let reporter = progress::Reporter::deletion(app, &paths, permanent);
        let result = crate::storage::remove::remove(
            &paths,
            permanent,
            &guard,
            false,
            |_| 0,
            Some(&reporter),
        );
        reporter.finish_deletion(&result);
        Ok(result)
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
pub async fn fs_save_text(path: String, text: String, encoding: preview::TextEncoding, original: Option<String>) -> Result<u64, String> {
    blocking(move || ops::save_text(&path, &text, encoding, original.as_deref())).await
}

#[tauri::command]
pub async fn fs_save_png_copy(path: String, png_base64: String) -> Result<(), String> {
    blocking(move || images::save_png_copy(&path, &png_base64)).await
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
pub async fn fs_shortcut_target(path: String) -> Result<list::FsEntry, String> {
    blocking(move || ops::shortcut_target(&path)).await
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
pub async fn fs_content_types(
    extensions: Vec<String>,
) -> Result<Vec<icons::ContentTypeResult>, String> {
    blocking(move || Ok(icons::content_types(&extensions))).await
}

#[tauri::command]
pub async fn fs_icon_image(path: String) -> Result<String, String> {
    blocking(move || icons::custom_icon(&path)).await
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
pub async fn fs_image_transform(
    request: images::ImageTransformRequest,
) -> Result<images::ImageTransformResult, String> {
    blocking(move || Ok(images::transform(request))).await
}

#[tauri::command]
pub async fn fs_archive_list(archive: String, inner: String) -> Result<list::DirListing, String> {
    blocking(move || archive::list_archive(&archive, &inner)).await
}

#[tauri::command]
pub async fn fs_archive_read_text(
    archive: String,
    inner: String,
    max_bytes: Option<usize>,
) -> Result<preview::TextPreview, String> {
    blocking(move || archive::read_archive_text(&archive, &inner, max_bytes)).await
}

#[tauri::command]
pub async fn fs_archive_extract_temp(archive: String, inner: String) -> Result<String, String> {
    blocking(move || archive::extract_to_temp(&archive, &inner)).await
}

#[tauri::command]
pub async fn fs_archive_extract_smart(
    app: AppHandle,
    manager: State<'_, Arc<transfer::TransferManager>>,
    archive: String,
    dest_dir: String,
    force_subfolder: Option<bool>,
) -> Result<ops::OpResult, String> {
    let manager = Arc::clone(&manager);
    let force = force_subfolder.unwrap_or(false);
    blocking(move || archive::extract_smart(&manager, Some(&app), &archive, &dest_dir, force)).await
}

#[tauri::command]
pub async fn fs_archive_extract_entries(
    app: AppHandle,
    manager: State<'_, Arc<transfer::TransferManager>>,
    archive: String,
    entries: Vec<String>,
    dest_dir: String,
) -> Result<ops::OpResult, String> {
    let manager = Arc::clone(&manager);
    blocking(move || archive::extract_entries(&manager, Some(&app), &archive, &entries, &dest_dir))
        .await
}

#[tauri::command]
pub async fn fs_archive_compress_zip(
    app: AppHandle,
    manager: State<'_, Arc<transfer::TransferManager>>,
    paths: Vec<String>,
    output_zip: String,
) -> Result<ops::OpResult, String> {
    let manager = Arc::clone(&manager);
    blocking(move || archive::compress_zip(&manager, Some(&app), &paths, &output_zip)).await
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
pub async fn shell_eject(path: String, serial: Option<u32>) -> Result<(), String> {
    use crate::storage::drives::EjectTarget;

    blocking(move || {
        let letter = crate::storage::normalize_drive(&path)?;
        let drive = crate::storage::drives::list()
            .into_iter()
            .find(|drive| drive.letter == letter && drive.volume_serial == serial)
            .ok_or_else(|| "The drive changed or is no longer available.".to_string())?;
        match drive.eject_target {
            #[cfg(windows)]
            Some(EjectTarget::Device(node)) => crate::storage::eject::request(node),
            Some(EjectTarget::Media) => shell::eject(&format!("{letter}\\")),
            _ => Err(format!("Windows cannot eject {letter}")),
        }
    })
    .await
}

#[tauri::command]
pub async fn shell_open_with(
    app: AppHandle,
    window: tauri::WebviewWindow,
    path: String,
) -> Result<(), String> {
    let label = window.label().to_string();
    on_main(&app, move |app| {
        shell::open_with(&path, hwnd_of_label(app, &label))
    })
    .await
}

#[tauri::command]
pub async fn shell_properties(
    app: AppHandle,
    window: tauri::WebviewWindow,
    paths: Vec<String>,
) -> Result<(), String> {
    let label = window.label().to_string();
    on_main(&app, move |app| {
        shell::properties(&paths, hwnd_of_label(app, &label))
    })
    .await
}

#[tauri::command]
pub async fn shell_reveal(path: String) -> Result<(), String> {
    blocking(move || shell::reveal(&path)).await
}

#[tauri::command]
pub async fn shell_run_file(
    window: tauri::WebviewWindow,
    path: String,
    command: String,
    as_administrator: bool,
) -> Result<(), String> {
    let owner = hwnd_of(&window);
    blocking(move || shell::run_file(&path, &command, as_administrator, owner)).await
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
