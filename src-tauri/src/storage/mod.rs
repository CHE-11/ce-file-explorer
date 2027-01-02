//! Drives, folder reads, folder sizes, and safe removal shared by the explorer,
//! Deep Search, and the Recycle Bin view.

pub mod commands;
mod drive_letter;
pub(crate) mod drives;
#[cfg(windows)]
pub(crate) mod eject;
pub(crate) mod exclude;
pub(crate) mod remove;
pub(crate) mod walk;

/// `c`, `C:`, and `C:\` all become `C:`.
pub fn normalize_drive(text: &str) -> Result<String, String> {
    let letter = text.trim().chars().next().filter(char::is_ascii_alphabetic);
    let rest = text.trim().get(1..).unwrap_or("");
    match letter {
        Some(letter) if rest.is_empty() || rest == ":" || rest == ":\\" => {
            Ok(format!("{}:", letter.to_ascii_uppercase()))
        }
        _ => Err(format!("\"{text}\" is not a drive. Pick one such as C:.")),
    }
}

/// Roots Deep Search can walk, like `C:\`.
pub(crate) fn drive_roots() -> Vec<std::path::PathBuf> {
    drives::list()
        .into_iter()
        .filter(|drive| {
            drive.kind == drives::DriveKind::Fixed || drive.kind == drives::DriveKind::Removable
        })
        .map(|drive| std::path::PathBuf::from(format!("{}\\", drive.letter)))
        .collect()
}

pub(crate) fn drive_root(drive: &str) -> Result<std::path::PathBuf, String> {
    let letter = normalize_drive(drive)?;
    drives::list()
        .into_iter()
        .map(|drive| std::path::PathBuf::from(format!("{}\\", drive.letter)))
        .find(|path| {
            path.to_string_lossy()
                .to_ascii_uppercase()
                .starts_with(&letter.to_ascii_uppercase())
        })
        .ok_or_else(|| format!("{letter} is not a drive on this computer."))
}

pub(crate) fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

pub(crate) fn from_wide(units: &[u16]) -> String {
    let end = units
        .iter()
        .position(|unit| *unit == 0)
        .unwrap_or(units.len());
    String::from_utf16_lossy(&units[..end])
}

#[cfg(windows)]
pub(crate) fn filetime_unix(time: windows::Win32::Foundation::FILETIME) -> u32 {
    let ticks = (u64::from(time.dwHighDateTime) << 32) | u64::from(time.dwLowDateTime);
    (ticks / 10_000_000)
        .saturating_sub(11_644_473_600)
        .min(u64::from(u32::MAX)) as u32
}

#[cfg(test)]
mod tests {
    use super::normalize_drive;

    #[test]
    fn drives_are_named_one_way() {
        assert_eq!(normalize_drive("c").unwrap(), "C:");
        assert_eq!(normalize_drive(" D:\\ ").unwrap(), "D:");
        assert!(normalize_drive("C:\\Users").is_err());
        assert!(normalize_drive("1:").is_err());
    }
}
