mod app_settings;
mod com;
mod deep_search;
mod default_explorer;
mod dev_feedback;
mod fs;
mod recycle_bin;
mod rename;
mod shred;
mod storage;
mod update;

use std::sync::Arc;

use tauri::Manager;

#[tauri::command]
fn app_settings(app: tauri::AppHandle) -> Result<app_settings::AppSettings, String> {
    app_settings::app_settings(&app)
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn save_app_settings(
    app: tauri::AppHandle,
    settings_folder: String,
    font_zoom: u32,
    density: String,
    explorer_density: String,
    explorer_zoom: u32,
    font_family: String,
    sidebar_zoom: u32,
    sidebar_density: String,
    sidebar_group_spacing: u32,
    theme: String,
    color_mode: String,
) -> Result<app_settings::AppSettings, String> {
    app_settings::save_app_settings(
        &app,
        settings_folder,
        app_settings::Appearance {
            font_zoom,
            density,
            explorer_density,
            explorer_zoom,
            font_family,
            sidebar_zoom,
            sidebar_density,
            sidebar_group_spacing,
            theme,
            color_mode,
        },
    )
}

#[tauri::command]
fn preview_app_settings(settings_folder: String) -> Result<app_settings::AppSettings, String> {
    app_settings::preview_app_settings(settings_folder)
}

#[tauri::command]
fn patch_app_settings(
    app: tauri::AppHandle,
    patch: app_settings::AppSettingsPatch,
) -> Result<(), String> {
    app_settings::patch_app_settings(&app, patch)
}

#[tauri::command]
fn theme_css(app: tauri::AppHandle) -> Result<String, String> {
    app_settings::theme_css(&app)
}

#[tauri::command]
async fn explorer_settings_save(
    app: tauri::AppHandle,
    settings: app_settings::ExplorerFile,
) -> Result<app_settings::ExplorerFile, String> {
    tauri::async_runtime::spawn_blocking(move || app_settings::save_explorer(&app, settings))
        .await
        .map_err(|error| error.to_string())?
}

#[tauri::command]
fn explorer_session_load(app: tauri::AppHandle) -> Option<serde_json::Value> {
    app_settings::load_session(&app)
}

#[tauri::command]
fn explorer_session_save(app: tauri::AppHandle, session: serde_json::Value) -> Result<(), String> {
    app_settings::save_session(&app, session)
}

#[tauri::command]
fn default_explorer_status() -> default_explorer::DefaultExplorerStatus {
    default_explorer::status()
}

#[tauri::command]
fn set_default_explorer(enabled: bool) -> Result<default_explorer::DefaultExplorerStatus, String> {
    default_explorer::set_registered(enabled)
}

#[tauri::command]
fn pending_launch_paths(
    queue: tauri::State<'_, default_explorer::LaunchQueue>,
) -> Vec<default_explorer::LaunchRequest> {
    queue.drain()
}

#[tauri::command]
fn app_executable() -> Result<String, String> {
    std::env::current_exe()
        .map(|path| path.to_string_lossy().into_owned())
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let url = url.trim();
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("That address needs to start with http:// or https://.".into());
    }
    fs::shell::open(url, None)
}

#[tauri::command]
fn reveal_path(path: String) -> Result<(), String> {
    let path = path.trim();
    if path.is_empty() {
        return Err("There is no file to show.".into());
    }
    fs::shell::reveal(path)
}

#[tauri::command]
fn preview_rename(plan: rename::RenamePlan) -> Vec<rename::RenameRow> {
    rename::preview(plan)
}

#[tauri::command]
fn apply_rename(rows: Vec<rename::RenameRow>) -> Result<Vec<rename::RenameRow>, String> {
    rename::apply(rows)
}

#[tauri::command]
async fn app_release() -> Result<update::AppRelease, String> {
    update::app_release().await
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Registered first so a second launch hands its folder to this window and exits.
    #[cfg(windows)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
        default_explorer::accept_launch(app, &args, &cwd);
    }));

    let app = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_drag::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(fs::watch::FolderWatcher::default())
        .manage(shred::Shredder::default())
        .manage(deep_search::DeepSearch::default())
        .setup(|app| {
            app.manage(default_explorer::LaunchQueue::capture());
            let icon = tauri::image::Image::from_bytes(include_bytes!("../icons/icon.png"))?;
            if let Some(window) = app.get_webview_window("main") {
                window.set_icon(icon)?;
            }

            #[cfg(debug_assertions)]
            {
                let feedback = Arc::new(dev_feedback::DevFeedback::enabled());
                if let Err(error) = dev_feedback::start(Arc::clone(&feedback)) {
                    eprintln!("ce-file-explorer dev feedback bridge did not start: {error}");
                }
                app.manage(feedback);
            }
            #[cfg(not(debug_assertions))]
            {
                app.manage(Arc::new(dev_feedback::DevFeedback::disabled()));
            }

            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_settings,
            save_app_settings,
            preview_app_settings,
            patch_app_settings,
            theme_css,
            explorer_settings_save,
            explorer_session_load,
            explorer_session_save,
            default_explorer_status,
            set_default_explorer,
            pending_launch_paths,
            app_executable,
            app_release,
            open_url,
            reveal_path,
            preview_rename,
            apply_rename,
            fs::fs_list_dir,
            fs::fs_stat,
            fs::fs_known_folders,
            fs::fs_expand_path,
            fs::fs_exists,
            fs::fs_copy,
            fs::fs_move,
            fs::fs_transfer_cancel,
            fs::fs_rename,
            fs::fs_delete,
            fs::fs_create_folder,
            fs::fs_create_file,
            fs::fs_write_text,
            fs::fs_download_url,
            fs::fs_extract_media,
            fs::fs_copy_as,
            fs::fs_create_shortcut,
            fs::fs_templates_dir,
            fs::fs_watch,
            fs::fs_icons,
            fs::fs_thumbnail,
            fs::fs_read_text,
            fs::fs_file_details,
            fs::clipboard_set_files,
            fs::clipboard_get_files,
            fs::clipboard_save_image,
            fs::clipboard_clear,
            fs::clipboard_has_files,
            fs::shell_open,
            fs::shell_open_with,
            fs::shell_properties,
            fs::shell_reveal,
            fs::shell_open_terminal,
            fs::shell_context_menu,
            fs::shell_modifier_keys,
            fs::shell_run_program,
            fs::shell_run_script,
            storage::commands::storage_drives,
            storage::commands::storage_measure,
            storage::commands::storage_empty_recycle_bin,
            shred::shred_measure,
            shred::shred_paths,
            shred::shred_cancel,
            recycle_bin::recycle_bin_list,
            recycle_bin::recycle_bin_shred,
            recycle_bin::recycle_bin_restore,
            deep_search::deep_search_start,
            deep_search::deep_search_cancel,
            deep_search::deep_search_open,
            deep_search::deep_search_settings,
            deep_search::deep_search_settings_save,
            deep_search::deep_search_check_ignore,
            dev_feedback::dev_feedback_probe,
            dev_feedback::dev_feedback_push,
        ])
        .build(tauri::generate_context!())
        .expect("error while building ce-file-explorer");

    app.run(|_app, event| {
        if let tauri::RunEvent::Exit = event {
            #[cfg(debug_assertions)]
            dev_feedback::clear_port_file();
        }
    });
}
