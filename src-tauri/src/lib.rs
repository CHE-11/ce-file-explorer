mod app_settings;
mod code_run;
mod com;
mod deep_search;
mod default_explorer;
mod dev_feedback;
mod fs;
mod programs;
mod recycle_bin;
mod rename;
mod shred;
mod storage;
mod update;
mod window_place;

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use tauri::Manager;

/// A copy of the opener's tabs, waiting for the new window to boot.
/// The key stays until that window closes so a dev reload can read it twice.
struct WindowSeeds(Mutex<HashMap<String, serde_json::Value>>);

impl Default for WindowSeeds {
    fn default() -> Self {
        Self(Mutex::new(HashMap::new()))
    }
}

impl WindowSeeds {
    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<String, serde_json::Value>> {
        self.0.lock().unwrap_or_else(|error| error.into_inner())
    }

    /// Reserves `{prefix}-N` and stores `session` for that window to read.
    fn reserve(
        &self,
        app: &tauri::AppHandle,
        prefix: &str,
        session: serde_json::Value,
    ) -> Result<String, String> {
        let mut seeds = self.lock();
        for n in 2..100 {
            let label = format!("{prefix}-{n}");
            if app.get_webview_window(&label).is_some() || seeds.contains_key(&label) {
                continue;
            }
            seeds.insert(label.clone(), session);
            return Ok(label);
        }
        Err("Close a window before opening another.".into())
    }

    fn session_for(&self, label: &str) -> Option<serde_json::Value> {
        let value = self.lock().get(label)?.clone();
        value.is_object().then_some(value)
    }

    fn release(&self, label: &str) {
        self.lock().remove(label);
    }
}

fn forget_window(app: &tauri::AppHandle, window: &tauri::WebviewWindow) {
    let label = window.label().to_string();
    let app = app.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::Destroyed = event {
            if let Some(seeds) = app.try_state::<WindowSeeds>() {
                seeds.release(&label);
            }
            if let Some(watcher) = app.try_state::<fs::watch::FolderWatcher>() {
                watcher.release(&label);
            }
        }
    });
}

/// The main window's WebView2 folder, so another window shares its local settings.
///
/// A debug build uses its own folder. WebView2 keeps the profile locked for the
/// life of the process, and the installed app already holds `webview`.
fn shared_webview_data_dir() -> Option<std::path::PathBuf> {
    let folder = if cfg!(debug_assertions) {
        "webview-dev"
    } else {
        "webview"
    };
    std::env::var_os("LOCALAPPDATA")
        .map(|dir| std::path::PathBuf::from(dir).join("main").join(folder))
}

fn window_title() -> &'static str {
    if cfg!(debug_assertions) {
        "ce-file-explorer (dev)"
    } else {
        "ce-file-explorer"
    }
}

const APP_ICON_PNG: &[u8] = include_bytes!("../icons/icon.png");

fn apply_window_icon(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    #[cfg(all(windows, debug_assertions))]
    if let Some(icon) = dev_icon() {
        window.set_icon(tauri::image::Image::new(
            &icon.rgba,
            icon.width,
            icon.height,
        ))?;
        paint_taskbar_icon(window, icon.handle);
        return Ok(());
    }
    window.set_icon(tauri::image::Image::from_bytes(APP_ICON_PNG)?)
}

/// Yellow ring baked into the dev icon. The handle stays alive for the process:
/// Windows does not copy the icon it shows on the taskbar.
#[cfg(all(windows, debug_assertions))]
struct DevIcon {
    rgba: Vec<u8>,
    width: u32,
    height: u32,
    handle: isize,
}

#[cfg(all(windows, debug_assertions))]
fn dev_icon() -> Option<&'static DevIcon> {
    static ICON: std::sync::OnceLock<Option<DevIcon>> = std::sync::OnceLock::new();
    ICON.get_or_init(|| match build_dev_icon() {
        Ok(icon) => Some(icon),
        Err(error) => {
            eprintln!("ce-file-explorer dev icon kept the plain artwork: {error}");
            None
        }
    })
    .as_ref()
}

#[cfg(all(windows, debug_assertions))]
fn build_dev_icon() -> Result<DevIcon, String> {
    let image = image::load_from_memory(APP_ICON_PNG)
        .map_err(|error| error.to_string())?
        .into_rgba8();
    let outlined = yellow_outline(image);
    let scaled =
        image::imageops::resize(&outlined, 256, 256, image::imageops::FilterType::Lanczos3);
    let (width, height) = scaled.dimensions();
    let rgba = scaled.into_raw();
    let handle = hicon_from_rgba(&rgba, width, height)?;
    Ok(DevIcon {
        rgba,
        width,
        height,
        handle,
    })
}

/// A yellow stroke just inside the rounded icon, thick enough to survive the taskbar's downscale.
#[cfg(all(windows, debug_assertions))]
fn yellow_outline(mut image: image::RgbaImage) -> image::RgbaImage {
    let (width, height) = image.dimensions();
    let count = (width * height) as usize;
    let mut dist = vec![u32::MAX; count];
    for (index, pixel) in image.chunks_exact(4).enumerate() {
        if pixel[3] <= 16 {
            dist[index] = 0;
        }
    }
    let w = width as i32;
    let h = height as i32;
    let at = |x: i32, y: i32| (y * w + x) as usize;
    for y in 0..h {
        for x in 0..w {
            let index = at(x, y);
            if dist[index] == 0 {
                continue;
            }
            let mut best = dist[index];
            if x > 0 {
                best = best.min(dist[at(x - 1, y)].saturating_add(3));
            }
            if y > 0 {
                best = best.min(dist[at(x, y - 1)].saturating_add(3));
            }
            if x > 0 && y > 0 {
                best = best.min(dist[at(x - 1, y - 1)].saturating_add(4));
            }
            if x + 1 < w && y > 0 {
                best = best.min(dist[at(x + 1, y - 1)].saturating_add(4));
            }
            dist[index] = best;
        }
    }
    for y in (0..h).rev() {
        for x in (0..w).rev() {
            let index = at(x, y);
            if dist[index] == 0 {
                continue;
            }
            let mut best = dist[index];
            if x + 1 < w {
                best = best.min(dist[at(x + 1, y)].saturating_add(3));
            }
            if y + 1 < h {
                best = best.min(dist[at(x, y + 1)].saturating_add(3));
            }
            if x + 1 < w && y + 1 < h {
                best = best.min(dist[at(x + 1, y + 1)].saturating_add(4));
            }
            if x > 0 && y + 1 < h {
                best = best.min(dist[at(x - 1, y + 1)].saturating_add(4));
            }
            dist[index] = best;
        }
    }

    let stroke = ((width.min(height) as f32) * 0.055).round().max(8.0) as u32;
    let limit = stroke.saturating_mul(3);
    const YELLOW: [u8; 3] = [255, 208, 0];
    for (index, pixel) in image.chunks_mut(4).enumerate() {
        let distance = dist[index];
        if pixel[3] <= 16 || distance == 0 || distance > limit {
            continue;
        }
        let fade = if distance + 9 <= limit {
            1.0
        } else {
            (limit - distance) as f32 / 9.0
        };
        for channel in 0..3 {
            let base = pixel[channel] as f32;
            pixel[channel] = (YELLOW[channel] as f32 * fade + base * (1.0 - fade)).round() as u8;
        }
    }
    image
}

#[cfg(all(windows, debug_assertions))]
fn hicon_from_rgba(rgba: &[u8], width: u32, height: u32) -> Result<isize, String> {
    use windows::Win32::UI::WindowsAndMessaging::CreateIcon;

    let mut bgra = rgba.to_vec();
    let mut mask = Vec::with_capacity(bgra.len() / 4);
    for pixel in bgra.chunks_exact_mut(4) {
        pixel.swap(0, 2);
        mask.push(pixel[3].wrapping_sub(u8::MAX));
    }
    let icon = unsafe {
        CreateIcon(
            None,
            width as i32,
            height as i32,
            1,
            32,
            mask.as_ptr(),
            bgra.as_ptr(),
        )
    }
    .map_err(|error| error.to_string())?;
    Ok(icon.0 as isize)
}

#[cfg(all(windows, debug_assertions))]
fn paint_taskbar_icon(window: &tauri::WebviewWindow, icon: isize) {
    use windows::Win32::Foundation::{HWND, LPARAM, WPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        GCLP_HICON, GCLP_HICONSM, ICON_BIG, ICON_SMALL, ICON_SMALL2, SendMessageW,
        SetClassLongPtrW, WM_SETICON,
    };

    let Ok(hwnd) = window.hwnd() else {
        return;
    };
    let hwnd = HWND(hwnd.0 as *mut core::ffi::c_void);
    unsafe {
        SetClassLongPtrW(hwnd, GCLP_HICON, icon);
        SetClassLongPtrW(hwnd, GCLP_HICONSM, icon);
        for kind in [ICON_SMALL, ICON_BIG, ICON_SMALL2] {
            SendMessageW(
                hwnd,
                WM_SETICON,
                Some(WPARAM(kind as usize)),
                Some(LPARAM(icon)),
            );
        }
    }
}

/// Opens another explorer window in this process.
///
/// A second process would be handed back here by the single-instance plugin and
/// then exit. Creating the window on the async thread avoids the WebView2
/// deadlock that happens when a window is created on the UI thread.
#[tauri::command]
async fn open_explorer_window(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    session: serde_json::Value,
) -> Result<(), String> {
    let label = app
        .state::<WindowSeeds>()
        .reserve(&app, "explorer", session)?;
    let mut builder = tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::default())
        .title(window_title())
        .inner_size(1440.0, 900.0)
        .min_inner_size(900.0, 560.0)
        .decorations(false)
        .focused(true)
        .visible(true)
        .devtools(cfg!(debug_assertions));
    if let Some(data_directory) = shared_webview_data_dir() {
        builder = builder.data_directory(data_directory);
    }
    let maximized = window.is_maximized().unwrap_or(false);
    if let (Ok(position), Ok(scale)) = (window.outer_position(), window.scale_factor()) {
        let scale = if scale == 0.0 { 1.0 } else { scale };
        builder = builder.position(
            position.x as f64 / scale + 32.0,
            position.y as f64 / scale + 32.0,
        );
        if !maximized {
            if let Ok(size) = window.outer_size() {
                builder = builder.inner_size(size.width as f64 / scale, size.height as f64 / scale);
            }
        }
    }
    show_created(&app, &label, builder)
}

/// Opens Deep Search in its own window. The seed carries the query and the
/// window that opened it, so a result can be shown back in that explorer.
#[tauri::command]
async fn open_deep_search_window(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    query: String,
) -> Result<(), String> {
    let seed = serde_json::json!({ "query": query, "opener": window.label() });
    let label = app
        .state::<WindowSeeds>()
        .reserve(&app, "deep-search", seed)?;
    let title = if cfg!(debug_assertions) {
        "Deep Search - ce-file-explorer (dev)"
    } else {
        "Deep Search - ce-file-explorer"
    };
    let mut builder = tauri::WebviewWindowBuilder::new(&app, &label, tauri::WebviewUrl::default())
        .title(title)
        .inner_size(1200.0, 800.0)
        .min_inner_size(640.0, 420.0)
        .decorations(false)
        .focused(true)
        .visible(true)
        .devtools(cfg!(debug_assertions));
    if let Some(data_directory) = shared_webview_data_dir() {
        builder = builder.data_directory(data_directory);
    }
    if let (Ok(position), Ok(scale)) = (window.outer_position(), window.scale_factor()) {
        let scale = if scale == 0.0 { 1.0 } else { scale };
        builder = builder.position(
            position.x as f64 / scale + 48.0,
            position.y as f64 / scale + 48.0,
        );
    }
    show_created(&app, &label, builder)
}

fn show_created(
    app: &tauri::AppHandle,
    label: &str,
    builder: tauri::WebviewWindowBuilder<'_, tauri::Wry, tauri::AppHandle>,
) -> Result<(), String> {
    let created = match builder.build() {
        Ok(created) => created,
        Err(error) => {
            app.state::<WindowSeeds>().release(label);
            return Err(format!("Couldn't open another window. {error}"));
        }
    };
    let _ = apply_window_icon(&created);
    forget_window(app, &created);
    let _ = created.show();
    let _ = created.set_focus();
    Ok(())
}

/// The tabs copied from the window that opened this one. Empty for the main window.
#[tauri::command]
fn window_session(
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
) -> Option<serde_json::Value> {
    app.state::<WindowSeeds>().session_for(window.label())
}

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
    explorer_row_height: u32,
    font_family: String,
    font_weight: u32,
    explorer_font_weight: u32,
    sidebar_font_weight: u32,
    sidebar_zoom: u32,
    sidebar_density: String,
    sidebar_group_spacing: u32,
    theme: String,
    color_mode: String,
) -> Result<app_settings::AppSettings, String> {
    let saved = app_settings::save_app_settings(
        &app,
        settings_folder,
        app_settings::Appearance {
            font_zoom,
            density,
            explorer_density,
            explorer_zoom,
            explorer_row_height,
            font_family,
            font_weight,
            explorer_font_weight,
            sidebar_font_weight,
            sidebar_zoom,
            sidebar_density,
            sidebar_group_spacing,
            theme,
            color_mode,
        },
    )?;
    Ok(saved)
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

/// Keeps the page's background color, so the next launch opens in it.
#[tauri::command]
async fn remember_window_color(app: tauri::AppHandle, color: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || app_settings::save_window_color(&app, &color))
        .await
        .map_err(|error| error.to_string())?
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

/// Lets `pnpm tauri dev` run while the installed app is open.
///
/// The single-instance lock is named from the bundle id, so a debug build with
/// the same id finds the installed process, hands off, and exits. The id here
/// is only that lock. Settings stay in the installed app's folders.
#[cfg(all(windows, debug_assertions))]
fn separate_dev_instance(context: &mut tauri::Context<tauri::Wry>) {
    use tauri::utils::config::{AppDirectoriesOverride, AppDirectoryOverrides};

    const RELEASE_ID: &str = "com.ce.file-explorer";
    let config = context.config_mut();
    config.identifier = format!("{RELEASE_ID}.dev");
    for window in &mut config.app.windows {
        window.data_directory = Some(std::path::PathBuf::from("webview-dev"));
        window.title = window_title().to_string();
    }

    let roaming = std::env::var_os("APPDATA").map(std::path::PathBuf::from);
    let local = std::env::var_os("LOCALAPPDATA").map(std::path::PathBuf::from);
    let (Some(roaming), Some(local)) = (roaming, local) else {
        eprintln!(
            "ce-file-explorer dev is using its own settings folders because APPDATA is unset"
        );
        return;
    };
    config.app.app_directories_override =
        Some(AppDirectoriesOverride::Directories(AppDirectoryOverrides {
            config: Some(roaming.join(RELEASE_ID)),
            data: Some(roaming.join(RELEASE_ID)),
            local_data: Some(local.join(RELEASE_ID)),
            cache: None,
            log: None,
        }));
}

/// Opens the main window on screen before its page exists.
///
/// Starting WebView2 takes most of a launch, and `build` waits for it. The native
/// window is created first, so making it visible, in place, and in the theme's
/// color shows it right away. `create` is off in `tauri.conf.json` because Tauri
/// builds those windows before `setup` can read the saved bounds.
fn open_main_window(app: &tauri::AppHandle, hidden: bool) -> tauri::Result<()> {
    let Some(config) = app
        .config()
        .app
        .windows
        .iter()
        .find(|window| window.label == "main")
        .cloned()
    else {
        return Ok(());
    };
    let (red, green, blue) = app_settings::window_color(app);
    let mut builder = tauri::WebviewWindowBuilder::from_config(app, &config)?
        .visible(!hidden)
        .background_color(tauri::window::Color(red, green, blue, 255));
    let opening = window_place::opening(app);
    if let Some((place, scale)) = &opening {
        builder = window_place::place_builder(builder, place, *scale);
    }
    let window = builder.build()?;
    if let Some((place, _)) = &opening {
        window_place::settle(&window, place);
    }
    forget_window(app, &window);
    window_place::watch(app, &window, opening.map(|(place, _)| place));
    // Decoding the icon would hold up the page: the UI thread serves its files.
    std::thread::spawn(move || {
        let _ = apply_window_icon(&window);
    });
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let context = tauri::generate_context!();
    #[cfg(all(windows, debug_assertions))]
    let context = {
        let mut context = context;
        separate_dev_instance(&mut context);
        context
    };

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
        .manage(WindowSeeds::default())
        .manage(fs::watch::FolderWatcher::default())
        .manage(Arc::new(fs::transfer::TransferManager::default()))
        .manage(shred::Shredder::default())
        .manage(code_run::CodeRunner::default())
        .manage(deep_search::DeepSearch::default())
        .setup(|app| {
            // Creating the window lets the page call commands, so managed state comes first.
            app.manage(default_explorer::LaunchQueue::capture());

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

            let hidden = cfg!(debug_assertions)
                && std::env::var("CE_FILE_EXPLORER_DEV_HIDDEN").as_deref() == Ok("1");
            fs::icons::warm_first_icons();
            open_main_window(app.handle(), hidden)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            programs::installed_programs,
            app_settings,
            save_app_settings,
            preview_app_settings,
            patch_app_settings,
            theme_css,
            explorer_settings_save,
            explorer_session_load,
            explorer_session_save,
            remember_window_color,
            open_explorer_window,
            open_deep_search_window,
            window_session,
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
            fs::fs_hard_links,
            fs::fs_list_dir_flat,
            fs::fs_stat,
            fs::fs_known_folders,
            fs::fs_expand_path,
            fs::fs_exists,
            fs::fs_copy,
            fs::fs_move,
            fs::drag_out::fs_drag_out,
            fs::fs_transfer_cancel,
            fs::fs_transfer_pause,
            fs::fs_transfer_resume,
            fs::fs_transfer_cancel_job,
            fs::fs_transfer_set_parallel,
            fs::fs_transfer_resolve_conflict,
            fs::fs_rename,
            fs::fs_delete,
            fs::fs_create_folder,
            fs::fs_create_file,
            fs::fs_write_text,
            fs::fs_save_text,
            fs::fs_save_png_copy,
            fs::fs_download_url,
            fs::fs_extract_media,
            fs::fs_copy_as,
            fs::fs_shortcut_target,
            fs::fs_create_shortcut,
            fs::fs_templates_dir,
            fs::fs_watch,
            fs::fs_icons,
            fs::fs_content_types,
            fs::fs_icon_image,
            fs::fs_thumbnail,
            fs::fs_read_text,
            fs::fs_file_details,
            fs::fs_image_transform,
            fs::fs_archive_list,
            fs::fs_archive_read_text,
            fs::fs_archive_extract_temp,
            fs::fs_archive_extract_smart,
            fs::fs_archive_extract_entries,
            fs::fs_archive_compress_zip,
            fs::clipboard_set_files,
            fs::clipboard_get_files,
            fs::clipboard_save_image,
            fs::clipboard_clear,
            fs::clipboard_has_files,
            fs::shell_open,
            fs::shell_eject,
            fs::shell_open_with,
            fs::shell_properties,
            fs::shell_reveal,
            fs::shell_open_terminal,
            fs::shell_run_file,
            fs::shell_context_menu,
            fs::shell_modifier_keys,
            fs::shell_run_program,
            fs::shell_seven_zip,
            fs::shell_run_script,
            storage::commands::storage_drives,
            storage::commands::storage_set_drive_label,
            storage::commands::storage_drive_letter_options,
            storage::commands::storage_set_drive_letter,
            storage::commands::storage_measure,
            storage::commands::storage_empty_recycle_bin,
            shred::shred_measure,
            shred::shred_paths,
            shred::shred_cancel,
            code_run::code_run_start,
            code_run::code_run_stop,
            code_run::code_run_input,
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
        .build(context)
        .expect("error while building ce-file-explorer");

    app.run(|_app, event| {
        if let tauri::RunEvent::Exit = event {
            #[cfg(debug_assertions)]
            dev_feedback::clear_port_file();
        }
    });
}
