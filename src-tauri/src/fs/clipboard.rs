//! Files on the Windows clipboard, in the same form File Explorer uses: a
//! `CF_HDROP` list plus `Preferred DropEffect`, which marks a cut.

use serde::Serialize;

const DROPEFFECT_COPY: u32 = 1;
const DROPEFFECT_MOVE: u32 = 2;

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipboardFiles {
    pub paths: Vec<String>,
    /// True when the files were cut, so pasting moves them.
    pub cut: bool,
}

#[cfg(windows)]
pub fn set_files(paths: &[String], cut: bool) -> Result<(), String> {
    use clipboard_win::{Clipboard, raw};

    if paths.is_empty() {
        return Err("Nothing is selected.".into());
    }
    let _clipboard =
        Clipboard::new_attempts(10).map_err(|error| format!("The clipboard is busy: {error}"))?;
    raw::set_file_list(paths).map_err(|error| format!("Couldn't copy the files: {error}"))?;
    if let Some(format) = raw::register_format("Preferred DropEffect") {
        let effect = if cut {
            DROPEFFECT_MOVE
        } else {
            DROPEFFECT_COPY
        };
        let _ = raw::set_without_clear(format.get(), &effect.to_le_bytes());
    }
    Ok(())
}

#[cfg(windows)]
pub fn get_files() -> Result<ClipboardFiles, String> {
    use clipboard_win::{Clipboard, raw};

    const CF_HDROP: u32 = 15;
    if !raw::is_format_avail(CF_HDROP) {
        return Ok(ClipboardFiles::default());
    }
    let _clipboard =
        Clipboard::new_attempts(10).map_err(|error| format!("The clipboard is busy: {error}"))?;
    let mut paths = Vec::new();
    raw::get_file_list(&mut paths)
        .map_err(|error| format!("Couldn't read the clipboard: {error}"))?;
    let mut cut = false;
    if let Some(format) = raw::register_format("Preferred DropEffect") {
        if raw::is_format_avail(format.get()) {
            let mut bytes = Vec::new();
            if raw::get_vec(format.get(), &mut bytes).is_ok() && bytes.len() >= 4 {
                let effect = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
                cut = effect & DROPEFFECT_MOVE != 0 && effect & DROPEFFECT_COPY == 0;
            }
        }
    }
    Ok(ClipboardFiles { paths, cut })
}

/// Empties the clipboard after a cut has been pasted, as File Explorer does.
#[cfg(windows)]
pub fn clear() -> Result<(), String> {
    use clipboard_win::{Clipboard, raw};

    let _clipboard =
        Clipboard::new_attempts(10).map_err(|error| format!("The clipboard is busy: {error}"))?;
    raw::empty().map_err(|error| error.to_string())
}

#[cfg(windows)]
pub fn has_files() -> bool {
    clipboard_win::raw::is_format_avail(15)
}

/// Saves a picture on the clipboard, such as a screenshot, as a PNG in `parent`.
/// Returns nothing when the clipboard has no picture.
#[cfg(windows)]
pub fn save_image(parent: &str, name: &str) -> Result<Option<String>, String> {
    let Some(bytes) = read_image()? else {
        return Ok(None);
    };
    let name = super::ops::check_name(name)?;
    let target = super::ops::free_name(&super::list::normalize_path(parent), &name);
    std::fs::write(crate::storage::walk::long_path(&target), bytes)
        .map_err(|error| crate::storage::remove::describe(&error))?;
    Ok(Some(target))
}

#[cfg(windows)]
fn read_image() -> Result<Option<Vec<u8>>, String> {
    use clipboard_win::{Clipboard, raw};

    const CF_DIB: u32 = 8;
    const CF_DIBV5: u32 = 17;
    let _clipboard =
        Clipboard::new_attempts(10).map_err(|error| format!("The clipboard is busy: {error}"))?;
    for name in ["PNG", "image/png"] {
        let Some(format) = raw::register_format(name) else {
            continue;
        };
        if !raw::is_format_avail(format.get()) {
            continue;
        }
        let mut bytes = Vec::new();
        if raw::get_vec(format.get(), &mut bytes).is_ok() {
            let png = trim_png(&bytes);
            if png.starts_with(b"\x89PNG\r\n\x1a\n") {
                return Ok(Some(png.to_vec()));
            }
        }
    }
    for format in [CF_DIBV5, CF_DIB] {
        if !raw::is_format_avail(format) {
            continue;
        }
        let mut bytes = Vec::new();
        if raw::get_vec(format, &mut bytes).is_ok() && !bytes.is_empty() {
            return Ok(Some(dib_to_png(&bytes)?));
        }
    }
    Ok(None)
}

#[cfg(windows)]
fn trim_png(bytes: &[u8]) -> &[u8] {
    let Some(index) = bytes.windows(4).position(|window| window == b"IEND") else {
        return bytes;
    };
    let end = (index + 8).min(bytes.len());
    &bytes[..end]
}

/// Turns a clipboard `CF_DIB` or `CF_DIBV5` into PNG bytes.
#[cfg(windows)]
fn dib_to_png(dib: &[u8]) -> Result<Vec<u8>, String> {
    use image::ImageEncoder;

    if dib.len() < 40 {
        return Err("The clipboard image is incomplete.".into());
    }
    let header_size = u32::from_le_bytes(dib[0..4].try_into().unwrap()) as usize;
    if header_size < 40 || dib.len() < header_size {
        return Err("The clipboard image is incomplete.".into());
    }
    let width = i32::from_le_bytes(dib[4..8].try_into().unwrap());
    let height_raw = i32::from_le_bytes(dib[8..12].try_into().unwrap());
    let planes = u16::from_le_bytes(dib[12..14].try_into().unwrap());
    let bit_count = u16::from_le_bytes(dib[14..16].try_into().unwrap());
    let compression = u32::from_le_bytes(dib[16..20].try_into().unwrap());
    let top_down = height_raw < 0;
    let height = height_raw.unsigned_abs();
    if planes != 1 || width <= 0 || width > 16_000 || height == 0 || height > 16_000 {
        return Err("The clipboard image is too large to paste.".into());
    }
    if compression != 0 && compression != 3 {
        return Err("The clipboard image uses a format this app can't save.".into());
    }
    if bit_count != 24 && bit_count != 32 {
        return Err("The clipboard image uses a format this app can't save.".into());
    }
    let width = width as u32;
    let stride = ((width as usize * bit_count as usize + 31) / 32) * 4;
    let starts = if compression == 3 && header_size == 40 {
        [header_size + 12, header_size + 16, header_size]
    } else {
        [header_size, header_size, header_size]
    };
    let need = stride.saturating_mul(height as usize);
    let Some(start) = starts.into_iter().find(|start| dib.len() >= start + need) else {
        return Err("The clipboard image is incomplete.".into());
    };
    let pixels = &dib[start..start + need];
    let mut rgba = vec![0u8; width as usize * height as usize * 4];
    for y in 0..height as usize {
        let source_y = if top_down { y } else { height as usize - 1 - y };
        let row = &pixels[source_y * stride..];
        for x in 0..width as usize {
            let index = (y * width as usize + x) * 4;
            if bit_count == 32 {
                let pixel = x * 4;
                rgba[index] = row[pixel + 2];
                rgba[index + 1] = row[pixel + 1];
                rgba[index + 2] = row[pixel];
                rgba[index + 3] = row[pixel + 3];
            } else {
                let pixel = x * 3;
                rgba[index] = row[pixel + 2];
                rgba[index + 1] = row[pixel + 1];
                rgba[index + 2] = row[pixel];
                rgba[index + 3] = 255;
            }
        }
    }
    if rgba.chunks_exact(4).all(|pixel| pixel[3] == 0) {
        for pixel in rgba.chunks_exact_mut(4) {
            pixel[3] = 255;
        }
    }
    let mut output = Vec::new();
    image::codecs::png::PngEncoder::new(&mut output)
        .write_image(&rgba, width, height, image::ExtendedColorType::Rgba8)
        .map_err(|error| format!("Couldn't save the clipboard image. {error}"))?;
    Ok(output)
}

#[cfg(not(windows))]
pub fn set_files(_paths: &[String], _cut: bool) -> Result<(), String> {
    Err("ce-file-explorer only works on Windows.".into())
}

#[cfg(not(windows))]
pub fn get_files() -> Result<ClipboardFiles, String> {
    Ok(ClipboardFiles::default())
}

#[cfg(not(windows))]
pub fn clear() -> Result<(), String> {
    Ok(())
}

#[cfg(not(windows))]
pub fn has_files() -> bool {
    false
}

#[cfg(not(windows))]
pub fn save_image(_parent: &str, _name: &str) -> Result<Option<String>, String> {
    Ok(None)
}
