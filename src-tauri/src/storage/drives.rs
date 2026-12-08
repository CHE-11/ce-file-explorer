//! Drives shown in the sidebar and walked by Deep Search.

use serde::Serialize;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum DriveKind {
    Fixed,
    Removable,
    Network,
    Optical,
    Ram,
    Unknown,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    /// Like `C:`.
    pub letter: String,
    pub label: String,
    pub file_system: String,
    pub total: u64,
    pub free: u64,
    pub removable: bool,
    pub kind: DriveKind,
    pub ntfs: bool,
}

#[cfg(windows)]
pub fn list() -> Vec<DriveInfo> {
    use windows::Win32::Storage::FileSystem::{
        GetDiskFreeSpaceExW, GetDriveTypeW, GetLogicalDrives,
    };
    use windows::core::PCWSTR;

    let mask = unsafe { GetLogicalDrives() };
    let mut drives = Vec::new();
    for index in 0..26u32 {
        if mask & (1 << index) == 0 {
            continue;
        }
        let letter = format!("{}:", (b'A' + index as u8) as char);
        let root = super::wide(&format!("{letter}\\"));
        let kind = match unsafe { GetDriveTypeW(PCWSTR(root.as_ptr())) } {
            2 => DriveKind::Removable,
            3 => DriveKind::Fixed,
            4 => DriveKind::Network,
            5 => DriveKind::Optical,
            6 => DriveKind::Ram,
            _ => DriveKind::Unknown,
        };
        let mut free = 0u64;
        let mut total = 0u64;
        let read = unsafe {
            GetDiskFreeSpaceExW(
                PCWSTR(root.as_ptr()),
                Some(&mut free),
                Some(&mut total),
                None,
            )
        };
        // An empty card reader or disc drive has no size. Keep network drives
        // that are offline so they still show up.
        if (read.is_err() || total == 0) && kind != DriveKind::Network {
            continue;
        }
        let (label, file_system) = volume_names(&letter);
        drives.push(DriveInfo {
            ntfs: file_system.eq_ignore_ascii_case("NTFS"),
            letter,
            label,
            file_system,
            total,
            free,
            removable: kind == DriveKind::Removable,
            kind,
        });
    }
    drives
}

#[cfg(windows)]
fn volume_names(letter: &str) -> (String, String) {
    use windows::Win32::Storage::FileSystem::GetVolumeInformationW;
    use windows::core::PCWSTR;

    let root = super::wide(&format!("{letter}\\"));
    let mut label = [0u16; 261];
    let mut file_system = [0u16; 261];
    let read = unsafe {
        GetVolumeInformationW(
            PCWSTR(root.as_ptr()),
            Some(&mut label),
            None,
            None,
            None,
            Some(&mut file_system),
        )
    };
    if read.is_err() {
        return (String::new(), String::new());
    }
    (super::from_wide(&label), super::from_wide(&file_system))
}

/// Free and total bytes on the volume that holds `path`.
#[cfg(windows)]
pub fn space_for(path: &str) -> Option<(u64, u64)> {
    use windows::Win32::Storage::FileSystem::GetDiskFreeSpaceExW;
    use windows::core::PCWSTR;

    let mut folder = path.trim_end_matches('\\').to_string();
    folder.push('\\');
    let wide = super::wide(&folder);
    let mut free = 0u64;
    let mut total = 0u64;
    unsafe {
        GetDiskFreeSpaceExW(
            PCWSTR(wide.as_ptr()),
            Some(&mut free),
            Some(&mut total),
            None,
        )
    }
    .ok()?;
    Some((free, total))
}

#[cfg(not(windows))]
pub fn list() -> Vec<DriveInfo> {
    Vec::new()
}

#[cfg(not(windows))]
pub fn space_for(_path: &str) -> Option<(u64, u64)> {
    None
}
