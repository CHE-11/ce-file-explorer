//! Change a local partition's Windows drive letter. Only Set-Partition and
//! its last-minute checks need to run outside the explorer's normal token.

use serde::Serialize;

#[cfg(any(windows, test))]
use super::drives::DriveKind;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveLetterOptions {
    volume_id: String,
    letters: Vec<String>,
}

#[cfg(any(windows, test))]
fn available_letters(mask: u32) -> Result<Vec<String>, String> {
    // The sidebar omits empty drives. Their letters are still taken.
    if mask == 0 {
        return Err("Windows could not list the assigned drive letters.".into());
    }
    Ok(('A'..='Z')
        .filter(|letter| mask & (1 << (*letter as u8 - b'A')) == 0)
        .map(|letter| format!("{letter}:"))
        .collect())
}

#[cfg(any(windows, test))]
fn check_source(
    letter: &str,
    system: &str,
    kind: DriveKind,
    serial: Option<u32>,
    expected_serial: u32,
) -> Result<(), String> {
    if system
        .get(..2)
        .is_some_and(|root| root.eq_ignore_ascii_case(letter))
    {
        return Err("You can’t change the letter of the drive that contains Windows.".into());
    }
    if !matches!(kind, DriveKind::Fixed | DriveKind::Removable) || serial != Some(expected_serial) {
        return Err("The drive changed or is unavailable. Refresh drives and try again.".into());
    }
    Ok(())
}

#[cfg(windows)]
fn volume_id(root: &[u16]) -> Option<String> {
    use windows::Win32::Storage::FileSystem::GetVolumeNameForVolumeMountPointW;
    use windows::core::PCWSTR;

    let mut name = [0u16; 50];
    unsafe { GetVolumeNameForVolumeMountPointW(PCWSTR(root.as_ptr()), &mut name) }.ok()?;
    Some(super::from_wide(&name))
}

#[cfg(windows)]
fn system_folder() -> Result<String, String> {
    crate::fs::list::known_folder_path(&windows::Win32::UI::Shell::FOLDERID_System)
        .ok_or_else(|| "Couldn’t locate the Windows system folder.".into())
}

#[cfg(windows)]
pub fn options(letter: &str, serial: u32) -> Result<DriveLetterOptions, String> {
    use super::drives::{drive_kind, volume_info};
    use windows::Win32::Storage::FileSystem::GetLogicalDrives;

    let letter = super::normalize_drive(letter)?;
    let root = super::wide(&format!("{letter}\\"));
    check_source(
        &letter,
        &system_folder()?,
        drive_kind(&root),
        volume_info(&root).2,
        serial,
    )?;
    Ok(DriveLetterOptions {
        volume_id: volume_id(&root).ok_or("Windows could not identify this local volume.")?,
        letters: available_letters(unsafe { GetLogicalDrives() })?,
    })
}

#[cfg(any(windows, test))]
fn check_target(
    current: &DriveLetterOptions,
    expected_id: &str,
    source: &str,
    target: &str,
) -> Result<(), String> {
    if !current.volume_id.eq_ignore_ascii_case(expected_id) {
        return Err("The volume changed. Reopen the drive menu and try again.".into());
    }
    if source == target || !current.letters.iter().any(|letter| letter == target) {
        return Err(format!(
            "{target} is already assigned. Choose a different letter."
        ));
    }
    Ok(())
}

#[cfg(windows)]
pub fn change(
    letter: &str,
    serial: u32,
    expected_id: &str,
    new_letter: &str,
    owner: Option<isize>,
) -> Result<(), String> {
    let source = super::normalize_drive(letter)?;
    let target = super::normalize_drive(new_letter)?;
    let current = options(&source, serial)?;
    check_target(&current, expected_id, &source, &target)?;

    // Only normalized ASCII letters and the GUID path read from Windows go
    // to the elevated process. Never interpolate the ID supplied over IPC.
    let args = format!(
        r#"-NoLogo -NoProfile -NonInteractive -Command "$source = '{}'; $target = '{}'; $volumeId = '{}'; {}""#,
        &source[..1],
        &target[..1],
        current.volume_id,
        include_str!("drive_letter.ps1")
    );
    match run_elevated(&args, owner)? {
        0 => {}
        10 => return Err("The drive changed or Windows could not identify its partition.".into()),
        11 => {
            return Err("Windows protects the drive letters of boot and system partitions.".into());
        }
        12 => return Err(format!("{target} is now in use. Choose another letter.")),
        13 => {
            return Err(
                "Windows couldn’t change the letter. Close apps using the drive and try again."
                    .into(),
            );
        }
        _ => return Err("Couldn’t run the Windows Storage commands as administrator.".into()),
    }

    // Verify the result in the user's own session, including local mappings.
    let matches = |letter: &str| {
        volume_id(&super::wide(&format!("{letter}\\")))
            .is_some_and(|id| id.eq_ignore_ascii_case(&current.volume_id))
    };
    if !matches(&target) || matches(&source) {
        return Err(format!(
            "Couldn’t verify the change from {source} to {target} in Windows. Check This PC before retrying."
        ));
    }
    Ok(())
}

#[cfg(windows)]
fn run_elevated(args: &str, owner: Option<isize>) -> Result<u32, String> {
    use std::os::windows::io::{FromRawHandle, OwnedHandle};
    use windows::Win32::Foundation::{ERROR_CANCELLED, HWND, WAIT_OBJECT_0};
    use windows::Win32::System::Threading::{GetExitCodeProcess, INFINITE, WaitForSingleObject};
    use windows::Win32::UI::Shell::{
        SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
        ShellExecuteExW,
    };
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;
    use windows::core::{PCWSTR, w};

    let system = system_folder()?;
    let exe = super::wide(&format!(r"{system}\WindowsPowerShell\v1.0\powershell.exe"));
    let directory = super::wide(&system);
    let params = super::wide(args);
    let mut info = SHELLEXECUTEINFOW {
        cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS | SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI,
        hwnd: owner
            .map(|handle| HWND(handle as *mut _))
            .unwrap_or_default(),
        lpVerb: w!("runas"),
        lpFile: PCWSTR(exe.as_ptr()),
        lpParameters: PCWSTR(params.as_ptr()),
        lpDirectory: PCWSTR(directory.as_ptr()),
        nShow: SW_HIDE.0,
        ..Default::default()
    };
    crate::com::with_com(|| unsafe { ShellExecuteExW(&mut info) })?.map_err(|error| {
        if error.code() == ERROR_CANCELLED.to_hresult() {
            "Administrator approval was cancelled. The drive letter is unchanged.".to_string()
        } else {
            format!("Couldn’t start Windows PowerShell as administrator. {error}")
        }
    })?;
    let process = info.hProcess;
    if process.is_invalid() {
        return Err("Windows did not return a process to monitor.".into());
    }
    let _handle = unsafe { OwnedHandle::from_raw_handle(process.0) };
    if unsafe { WaitForSingleObject(process, INFINITE) } != WAIT_OBJECT_0 {
        return Err("Couldn’t wait for Windows to finish. Check This PC before retrying.".into());
    }
    let mut code = 0;
    unsafe { GetExitCodeProcess(process, &mut code) }.map_err(|error| error.to_string())?;
    Ok(code)
}

#[cfg(not(windows))]
pub fn options(_: &str, _: u32) -> Result<DriveLetterOptions, String> {
    Err("Changing drive letters requires Windows.".into())
}

#[cfg(not(windows))]
pub fn change(_: &str, _: u32, _: &str, _: &str, _: Option<isize>) -> Result<(), String> {
    Err("Changing drive letters requires Windows.".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn offers_only_unassigned_letters_and_fails_closed_on_api_error() {
        assert!(available_letters(0).is_err());
        assert!(available_letters(u32::MAX).unwrap().is_empty());
        let mask = !(1 | (1 << 25));
        assert_eq!(available_letters(mask).unwrap(), ["A:", "Z:"]);
    }

    #[test]
    fn requires_the_original_local_drive_and_excludes_windows() {
        let check =
            |letter, kind, serial| check_source(letter, r"e:\Windows\System32", kind, serial, 7);
        for kind in [DriveKind::Fixed, DriveKind::Removable] {
            assert!(check("C:", kind, Some(7)).is_ok());
            assert!(check("E:", kind, Some(7)).is_err());
            assert!(check("D:", kind, Some(8)).is_err());
            assert!(check("D:", kind, None).is_err());
        }
        for kind in [
            DriveKind::Network,
            DriveKind::Optical,
            DriveKind::Ram,
            DriveKind::Unknown,
        ] {
            assert!(check("D:", kind, Some(7)).is_err());
        }
    }

    #[test]
    fn rechecks_identity_and_letter_availability_at_confirmation() {
        let current = DriveLetterOptions {
            volume_id: "volume-1".into(),
            letters: vec!["Z:".into()],
        };
        assert!(check_target(&current, "volume-1", "D:", "Z:").is_ok());
        assert!(check_target(&current, "volume-2", "D:", "Z:").is_err());
        assert!(check_target(&current, "volume-1", "D:", "E:").is_err());
        assert!(check_target(&current, "volume-1", "D:", "D:").is_err());
    }

    #[cfg(windows)]
    #[test]
    fn reads_the_windows_volume_but_never_offers_to_reassign_it() {
        let system = system_folder().unwrap();
        let letter = &system[..2];
        let root = super::super::wide(&format!("{letter}\\"));
        let serial = super::super::drives::volume_info(&root).2.unwrap();
        assert!(volume_id(&root).unwrap().starts_with(r"\\?\Volume{"));
        assert!(options(letter, serial).is_err());
    }
}
