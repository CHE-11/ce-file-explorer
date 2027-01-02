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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EjectTarget {
    Media,
    Device(u32),
}

// Keep the native device handle out of IPC. Resolve it again on click.
fn serialize_ejectable<S: serde::Serializer>(
    target: &Option<EjectTarget>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    serializer.serialize_bool(target.is_some())
}

#[cfg(any(windows, test))]
fn eject_target(kind: DriveKind, device: Option<u32>) -> Option<EjectTarget> {
    match kind {
        DriveKind::Fixed => device.map(EjectTarget::Device),
        DriveKind::Removable => Some(device.map_or(EjectTarget::Media, EjectTarget::Device)),
        DriveKind::Optical => Some(EjectTarget::Media),
        _ => None,
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    /// Like `C:`.
    pub letter: String,
    pub label: String,
    pub volume_serial: Option<u32>,
    pub file_system: String,
    pub total: u64,
    pub free: u64,
    pub removable: bool,
    #[serde(rename = "ejectable", serialize_with = "serialize_ejectable")]
    pub eject_target: Option<EjectTarget>,
    pub kind: DriveKind,
    pub ntfs: bool,
}

#[cfg(windows)]
pub(super) fn drive_kind(root: &[u16]) -> DriveKind {
    use windows::Win32::Storage::FileSystem::GetDriveTypeW;
    use windows::core::PCWSTR;

    match unsafe { GetDriveTypeW(PCWSTR(root.as_ptr())) } {
        2 => DriveKind::Removable,
        3 => DriveKind::Fixed,
        4 => DriveKind::Network,
        5 => DriveKind::Optical,
        6 => DriveKind::Ram,
        _ => DriveKind::Unknown,
    }
}

#[cfg(windows)]
pub fn list() -> Vec<DriveInfo> {
    use windows::Win32::Storage::FileSystem::{GetDiskFreeSpaceExW, GetLogicalDrives};
    use windows::core::PCWSTR;

    let mask = unsafe { GetLogicalDrives() };
    let devices = super::eject::devices();
    let mut drives = Vec::new();
    for index in 0..26u32 {
        if mask & (1 << index) == 0 {
            continue;
        }
        let letter = format!("{}:", (b'A' + index as u8) as char);
        let root = super::wide(&format!("{letter}\\"));
        let kind = drive_kind(&root);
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
        let (label, file_system, volume_serial) = volume_info(&root);
        let device = match kind {
            DriveKind::Fixed | DriveKind::Removable => super::eject::device_for(&letter, &devices),
            _ => None,
        };
        drives.push(DriveInfo {
            eject_target: eject_target(kind, device),
            ntfs: file_system.eq_ignore_ascii_case("NTFS"),
            letter,
            label,
            volume_serial,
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
pub(super) fn volume_info(root: &[u16]) -> (String, String, Option<u32>) {
    use windows::Win32::Storage::FileSystem::GetVolumeInformationW;
    use windows::core::PCWSTR;

    let mut serial = 0;
    let mut label = [0u16; 261];
    let mut file_system = [0u16; 261];
    let read = unsafe {
        GetVolumeInformationW(
            PCWSTR(root.as_ptr()),
            Some(&mut label),
            Some(&mut serial),
            None,
            None,
            Some(&mut file_system),
        )
    };
    if read.is_err() {
        return (String::new(), String::new(), None);
    }
    (
        super::from_wide(&label),
        super::from_wide(&file_system),
        Some(serial),
    )
}

#[cfg(any(windows, test))]
fn validate_label_change(
    kind: DriveKind,
    serial: Option<u32>,
    expected: u32,
    label: &str,
) -> Result<(), String> {
    if !matches!(
        kind,
        DriveKind::Fixed | DriveKind::Removable | DriveKind::Ram
    ) {
        return Err("Choose an available local drive.".into());
    }
    if serial != Some(expected) {
        return Err("The drive changed or is unavailable. Refresh drives and try again.".into());
    }
    if label.chars().any(char::is_control) || label.encode_utf16().count() > 32 {
        return Err("Use up to 32 characters without control characters.".into());
    }
    Ok(())
}

#[cfg(windows)]
pub fn set_label(letter: &str, serial: u32, label: &str) -> Result<(), String> {
    use windows::Win32::Storage::FileSystem::SetVolumeLabelW;
    use windows::core::PCWSTR;

    let letter = super::normalize_drive(letter)?;
    let root = super::wide(&format!("{letter}\\"));
    // A different USB volume may have taken this letter while the dialog was open.
    validate_label_change(drive_kind(&root), volume_info(&root).2, serial, label)?;
    let name = super::wide(label);
    let value = if label.is_empty() {
        PCWSTR::null()
    } else {
        PCWSTR(name.as_ptr())
    };
    unsafe { SetVolumeLabelW(PCWSTR(root.as_ptr()), value) }
        .map_err(|error| format!("Could not change the name of {letter} {error}"))
}

#[cfg(not(windows))]
pub fn set_label(_letter: &str, _serial: u32, _label: &str) -> Result<(), String> {
    Err("Changing drive names requires Windows.".into())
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_eject_media_or_an_identified_removable_device() {
        use EjectTarget::{Device, Media};
        assert_eq!(eject_target(DriveKind::Fixed, None), None);
        assert_eq!(eject_target(DriveKind::Fixed, Some(7)), Some(Device(7)));
        assert_eq!(eject_target(DriveKind::Removable, Some(7)), Some(Device(7)));
        assert_eq!(eject_target(DriveKind::Removable, None), Some(Media));
        assert_eq!(eject_target(DriveKind::Optical, None), Some(Media));
        for kind in [DriveKind::Network, DriveKind::Ram, DriveKind::Unknown] {
            assert_eq!(eject_target(kind, Some(7)), None);
        }
    }

    #[test]
    fn label_change_requires_the_original_local_volume() {
        for kind in [DriveKind::Fixed, DriveKind::Removable, DriveKind::Ram] {
            assert!(validate_label_change(kind, Some(7), 7, "Backup").is_ok());
            assert!(validate_label_change(kind, Some(8), 7, "Backup").is_err());
            assert!(validate_label_change(kind, None, 7, "Backup").is_err());
        }
        for kind in [DriveKind::Network, DriveKind::Optical, DriveKind::Unknown] {
            assert!(validate_label_change(kind, Some(7), 7, "Backup").is_err());
        }
    }

    #[test]
    fn drive_labels_allow_clearing_and_check_utf16_length() {
        let check = |label: &str| validate_label_change(DriveKind::Fixed, Some(0), 0, label);
        assert!(check("").is_ok());
        assert!(check(&"📁".repeat(16)).is_ok());
        assert!(check(&"📁".repeat(17)).is_err());
        assert!(check("A\0B").is_err());
    }
}
