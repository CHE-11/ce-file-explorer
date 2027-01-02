//! Tauri commands for drives, folder sizes, and the Recycle Bin. Anything that reads the disk runs on a blocking thread.

use rayon::prelude::*;
use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::drive_letter::{self, DriveLetterOptions};
use super::drives::DriveInfo;
use super::remove::{Guard, RemoveResult};

async fn blocking<T: Send + 'static>(
    task: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(task)
        .await
        .map_err(|error| error.to_string())?
}

pub(crate) fn guard(app: &AppHandle) -> Guard {
    let mut sealed = Vec::new();
    if let Ok(folder) = crate::app_settings::settings_folder(app) {
        if !folder.trim().is_empty() {
            sealed.push(folder);
        }
    }
    for dir in [
        app.path().app_data_dir(),
        app.path().app_config_dir(),
        app.path().app_local_data_dir(),
    ]
    .into_iter()
    .flatten()
    {
        sealed.push(dir.to_string_lossy().into_owned());
    }
    let own_files: Vec<String> = std::env::current_exe()
        .map(|exe| vec![exe.to_string_lossy().into_owned()])
        .unwrap_or_default();
    Guard::new(&sealed, &own_files)
}

#[tauri::command]
pub async fn storage_drives() -> Result<Vec<DriveInfo>, String> {
    blocking(|| Ok(super::drives::list())).await
}

#[tauri::command]
pub async fn storage_set_drive_label(
    letter: String,
    serial: u32,
    label: String,
) -> Result<(), String> {
    blocking(move || super::drives::set_label(&letter, serial, &label)).await
}

#[tauri::command]
pub async fn storage_drive_letter_options(
    letter: String,
    serial: u32,
) -> Result<DriveLetterOptions, String> {
    blocking(move || drive_letter::options(&letter, serial)).await
}

#[tauri::command]
pub async fn storage_set_drive_letter(
    window: tauri::WebviewWindow,
    letter: String,
    serial: u32,
    volume_id: String,
    new_letter: String,
) -> Result<(), String> {
    let owner = crate::fs::hwnd_of(&window);
    blocking(move || drive_letter::change(&letter, serial, &volume_id, &new_letter, owner)).await
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeasuredPath {
    pub path: String,
    pub size: u64,
    pub files: u64,
}

/// Size and file count under each path. Does not change anything.
#[tauri::command]
pub async fn storage_measure(paths: Vec<String>) -> Result<Vec<MeasuredPath>, String> {
    blocking(move || {
        Ok(paths
            .into_par_iter()
            .map(|path| {
                let (size, files) = super::walk::measure(path.trim());
                MeasuredPath {
                    path,
                    size,
                    files: u64::from(files),
                }
            })
            .collect())
    })
    .await
}

#[tauri::command]
pub async fn storage_empty_recycle_bin() -> Result<RemoveResult, String> {
    blocking(super::remove::empty_recycle_bin).await
}
