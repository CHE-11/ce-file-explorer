//! Shell icons and thumbnails as PNG data URLs.
//!
//! An icon key is `.ext` for an ordinary file type (read without touching the
//! disk), `<folder>` for the plain folder icon, or a full path. A path is read
//! from the shell, so a folder with its own icon (MEGA, OneDrive) keeps it.

use std::collections::HashMap;
use std::sync::Mutex;

use serde::Serialize;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IconResult {
    pub key: String,
    /// `data:image/png;base64,...`, or `None` when Windows had no icon.
    pub data: Option<String>,
}

static ICONS: Mutex<Option<HashMap<String, Option<String>>>> = Mutex::new(None);

/// The icons the page asks for first. Keep in step with `PRIMED` in `frontend/src/lib/icons.ts`.
const FIRST_ICONS: [&str; 43] = [
    "<folder>", ".txt", ".md", ".pdf", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp",
    ".ico", ".mp3", ".wav", ".mp4", ".mkv", ".mov", ".zip", ".7z", ".rar", ".json", ".xml", ".csv",
    ".yaml", ".yml", ".toml", ".ini", ".log", ".js", ".jsx", ".ts", ".tsx", ".css", ".html", ".rs",
    ".py", ".exe", ".dll", ".lnk", ".url", ".docx", ".xlsx", ".pptx",
];

/// Fills the cache on its own thread while WebView2 starts, so the first folder does not wait on the shell.
pub fn warm_first_icons() {
    let _ = std::thread::Builder::new()
        .name("first-icons".into())
        .spawn(|| {
            for keys in FIRST_ICONS.chunks(8) {
                icons(
                    &keys
                        .iter()
                        .map(|key| (*key).to_string())
                        .collect::<Vec<_>>(),
                );
            }
        });
}

pub fn icons(keys: &[String]) -> Vec<IconResult> {
    let mut found = Vec::with_capacity(keys.len());
    let mut missing = Vec::new();
    {
        let guard = ICONS.lock().unwrap_or_else(|error| error.into_inner());
        for key in keys {
            match guard.as_ref().and_then(|cache| cache.get(&cache_key(key))) {
                Some(data) => found.push(IconResult {
                    key: key.clone(),
                    data: data.clone(),
                }),
                None => missing.push(key.clone()),
            }
        }
    }
    if missing.is_empty() {
        return found;
    }
    let loaded: Vec<IconResult> = crate::com::with_com(|| {
        missing
            .iter()
            .map(|key| IconResult {
                key: key.clone(),
                data: load_icon(key).map(|png| data_url(&png)),
            })
            .collect()
    })
    .unwrap_or_default();
    let mut guard = ICONS.lock().unwrap_or_else(|error| error.into_inner());
    let cache = guard.get_or_insert_with(HashMap::new);
    for result in &loaded {
        cache.insert(cache_key(&result.key), result.data.clone());
    }
    found.extend(loaded);
    found
}

fn cache_key(key: &str) -> String {
    key.to_lowercase()
}

pub fn thumbnail(path: &str, size: u32) -> Option<String> {
    let size = size.clamp(16, 1024);
    crate::com::with_com(|| shell_image(path, size).map(|png| data_url(&png)))
        .ok()
        .flatten()
}

fn data_url(bytes: &[u8]) -> String {
    use base64::Engine;
    format!(
        "data:image/png;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    )
}

#[cfg(not(windows))]
fn load_icon(_key: &str) -> Option<Vec<u8>> {
    None
}

#[cfg(not(windows))]
fn shell_image(_path: &str, _size: u32) -> Option<Vec<u8>> {
    None
}

#[cfg(windows)]
const SHGFI_ICON: u32 = 0x100;
#[cfg(windows)]
const SHGFI_ADDOVERLAYS: u32 = 0x20;
#[cfg(windows)]
const SHGFI_USEFILEATTRIBUTES: u32 = 0x10;
#[cfg(windows)]
const FILE_ATTRIBUTE_DIRECTORY: u32 = 0x10;
#[cfg(windows)]
const FILE_ATTRIBUTE_NORMAL: u32 = 0x80;

#[cfg(windows)]
fn load_icon(key: &str) -> Option<Vec<u8>> {
    if key == "<folder>" {
        return file_png("folder", FILE_ATTRIBUTE_DIRECTORY, SHGFI_USEFILEATTRIBUTES);
    }
    if let Some(extension) = key.strip_prefix('.') {
        return file_png(
            &format!("file.{extension}"),
            FILE_ATTRIBUTE_NORMAL,
            SHGFI_USEFILEATTRIBUTES,
        );
    }
    file_png(key, 0, SHGFI_ADDOVERLAYS)
}

#[cfg(windows)]
fn file_png(path: &str, attributes: u32, flags: u32) -> Option<Vec<u8>> {
    use windows::Win32::UI::Shell::SHFILEINFOW;
    use windows::Win32::UI::WindowsAndMessaging::DestroyIcon;
    use windows::core::PCWSTR;

    let wide = crate::storage::wide(path);
    let mut info = SHFILEINFOW::default();
    let got = unsafe {
        SHGetFileInfoW(
            PCWSTR(wide.as_ptr()),
            attributes,
            &mut info,
            std::mem::size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | flags,
        )
    };
    if got == 0 || info.hIcon.is_invalid() {
        return None;
    }
    let png = hicon_to_png(info.hIcon);
    unsafe {
        let _ = DestroyIcon(info.hIcon);
    }
    png
}

#[cfg(windows)]
#[link(name = "shell32")]
unsafe extern "system" {
    fn SHGetFileInfoW(
        path: windows::core::PCWSTR,
        attributes: u32,
        info: *mut windows::Win32::UI::Shell::SHFILEINFOW,
        size: u32,
        flags: u32,
    ) -> usize;
}

/// A thumbnail for pictures, videos, and documents Windows can preview, or the
/// file's icon at that size for everything else.
#[cfg(windows)]
fn shell_image(path: &str, size: u32) -> Option<Vec<u8>> {
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{DeleteObject, HGDIOBJ};
    use windows::Win32::UI::Shell::{
        IShellItem, IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF,
        SIIGBF_BIGGERSIZEOK,
    };
    use windows::core::{HSTRING, Interface};

    let item: IShellItem = unsafe {
        SHCreateItemFromParsingName(
            &HSTRING::from(path),
            None::<&windows::Win32::System::Com::IBindCtx>,
        )
    }
    .ok()?;
    let factory: IShellItemImageFactory = item.cast().ok()?;
    let bitmap = unsafe {
        factory.GetImage(
            SIZE {
                cx: size as i32,
                cy: size as i32,
            },
            SIIGBF(SIIGBF_BIGGERSIZEOK.0),
        )
    }
    .ok()?;
    let png = hbitmap_to_png(bitmap, true);
    unsafe {
        let _ = DeleteObject(HGDIOBJ::from(bitmap));
    }
    png
}

#[cfg(windows)]
fn hicon_to_png(icon: windows::Win32::UI::WindowsAndMessaging::HICON) -> Option<Vec<u8>> {
    use windows::Win32::Graphics::Gdi::{DeleteObject, HGDIOBJ};
    use windows::Win32::UI::WindowsAndMessaging::{GetIconInfo, ICONINFO};

    let mut info = ICONINFO::default();
    unsafe { GetIconInfo(icon, &mut info).ok()? };
    let png = if info.hbmColor.is_invalid() {
        None
    } else {
        hbitmap_to_png(info.hbmColor, false)
    };
    if !info.hbmColor.is_invalid() {
        unsafe {
            let _ = DeleteObject(HGDIOBJ::from(info.hbmColor));
        }
    }
    if !info.hbmMask.is_invalid() {
        unsafe {
            let _ = DeleteObject(HGDIOBJ::from(info.hbmMask));
        }
    }
    png
}

#[cfg(windows)]
fn hbitmap_to_png(
    bitmap: windows::Win32::Graphics::Gdi::HBITMAP,
    unpremultiply: bool,
) -> Option<Vec<u8>> {
    use windows::Win32::Graphics::Gdi::{
        BITMAP, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS, GetDC, GetDIBits, GetObjectW,
        HGDIOBJ, ReleaseDC,
    };

    let mut description = BITMAP::default();
    let written = unsafe {
        GetObjectW(
            HGDIOBJ::from(bitmap),
            std::mem::size_of::<BITMAP>() as i32,
            Some((&mut description as *mut BITMAP).cast()),
        )
    };
    if written == 0 {
        return None;
    }
    let width = description.bmWidth;
    let height = description.bmHeight.unsigned_abs();
    if width <= 0 || height == 0 || width > 2048 || height > 2048 {
        return None;
    }
    let mut info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width,
            biHeight: -(height as i32),
            biPlanes: 1,
            biBitCount: 32,
            ..BITMAPINFOHEADER::default()
        },
        ..BITMAPINFO::default()
    };
    let mut pixels = vec![0u8; width as usize * height as usize * 4];
    let hdc = unsafe { GetDC(None) };
    if hdc.is_invalid() {
        return None;
    }
    let lines = unsafe {
        GetDIBits(
            hdc,
            bitmap,
            0,
            height,
            Some(pixels.as_mut_ptr().cast()),
            &mut info,
            DIB_RGB_COLORS,
        )
    };
    unsafe {
        ReleaseDC(None, hdc);
    }
    if lines <= 0 {
        return None;
    }
    for chunk in pixels.chunks_exact_mut(4) {
        chunk.swap(0, 2);
    }
    if pixels.chunks_exact(4).all(|chunk| chunk[3] == 0) {
        for chunk in pixels.chunks_exact_mut(4) {
            chunk[3] = 255;
        }
    } else if unpremultiply {
        for chunk in pixels.chunks_exact_mut(4) {
            let alpha = chunk[3] as u32;
            if alpha == 0 || alpha == 255 {
                continue;
            }
            for channel in &mut chunk[..3] {
                *channel = ((*channel as u32) * 255 / alpha).min(255) as u8;
            }
        }
    }
    encode_rgba(width as u32, height, &pixels)
}

#[cfg(windows)]
fn encode_rgba(width: u32, height: u32, pixels: &[u8]) -> Option<Vec<u8>> {
    use image::ImageEncoder;
    use image::codecs::png::{CompressionType, FilterType, PngEncoder};

    let mut output = Vec::new();
    // Icons are tiny. Fast compression keeps a directory of new file types from stalling on deflate.
    let encoder =
        PngEncoder::new_with_quality(&mut output, CompressionType::Fast, FilterType::NoFilter);
    encoder
        .write_image(pixels, width, height, image::ExtendedColorType::Rgba8)
        .ok()?;
    Some(output)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ContentTypeResult {
    pub extension: String,
    /// The MIME type Windows associates with the extension, such as `image/png`.
    pub mime: Option<String>,
}

pub fn content_types(extensions: &[String]) -> Vec<ContentTypeResult> {
    extensions
        .iter()
        .take(64)
        .map(|extension| ContentTypeResult {
            extension: extension.clone(),
            mime: content_type(extension),
        })
        .collect()
}

/// The MIME type Windows associates with an extension. `png` and `.png` are the same.
pub fn content_type(extension: &str) -> Option<String> {
    let extension = extension
        .trim()
        .trim_start_matches('.')
        .to_ascii_lowercase();
    if extension.is_empty() || extension.len() > 32 || extension.contains(['\\', '/', ' ', '.']) {
        return None;
    }
    #[cfg(windows)]
    {
        windows_content_type(&extension)
    }
    #[cfg(not(windows))]
    {
        let _ = extension;
        None
    }
}

/// Reads an image the user chose and returns a data URL small enough to keep in settings.
pub fn custom_icon(path: &str) -> Result<String, String> {
    let path = path.trim();
    if path.is_empty() {
        return Err("Choose an image.".into());
    }
    let metadata =
        std::fs::metadata(path).map_err(|error| format!("Couldn't read that image: {error}"))?;
    if !metadata.is_file() {
        return Err("Choose an image file.".into());
    }
    if metadata.len() > 1_048_576 {
        return Err("Choose an image smaller than 1 MB.".into());
    }
    let bytes =
        std::fs::read(path).map_err(|error| format!("Couldn't read that image: {error}"))?;
    let svg = std::path::Path::new(path)
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("svg"));
    if svg {
        return svg_data_url(&bytes);
    }
    #[cfg(windows)]
    {
        raster_icon(&bytes)
    }
    #[cfg(not(windows))]
    {
        let _ = bytes;
        Err("Choosing an icon image needs Windows.".into())
    }
}

fn svg_data_url(bytes: &[u8]) -> Result<String, String> {
    if bytes.len() > 256 * 1024 {
        return Err("Choose an SVG smaller than 256 KB.".into());
    }
    let text = std::str::from_utf8(bytes).map_err(|_| "That SVG is not valid text.".to_string())?;
    if !text.to_ascii_lowercase().contains("<svg") {
        return Err("That file is not an SVG.".into());
    }
    use base64::Engine;
    Ok(format!(
        "data:image/svg+xml;base64,{}",
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}

#[cfg(windows)]
fn windows_content_type(extension: &str) -> Option<String> {
    use windows::Win32::UI::Shell::{ASSOCF_NONE, ASSOCSTR_CONTENTTYPE, AssocQueryStringW};
    use windows::core::{PCWSTR, PWSTR};

    let wide = crate::storage::wide(&format!(".{extension}"));
    let name = PCWSTR(wide.as_ptr());
    let mut chars = 0u32;
    unsafe {
        let _ = AssocQueryStringW(
            ASSOCF_NONE,
            ASSOCSTR_CONTENTTYPE,
            name,
            PCWSTR::null(),
            None,
            &mut chars,
        );
    }
    if chars == 0 || chars > 256 {
        return None;
    }
    let mut buffer = vec![0u16; chars as usize];
    let hr = unsafe {
        AssocQueryStringW(
            ASSOCF_NONE,
            ASSOCSTR_CONTENTTYPE,
            name,
            PCWSTR::null(),
            Some(PWSTR(buffer.as_mut_ptr())),
            &mut chars,
        )
    };
    if hr.is_err() {
        return None;
    }
    let mime = crate::storage::from_wide(&buffer)
        .trim()
        .to_ascii_lowercase();
    if mime.contains('/') { Some(mime) } else { None }
}

#[cfg(windows)]
fn raster_icon(bytes: &[u8]) -> Result<String, String> {
    use image::GenericImageView;
    use image::imageops::FilterType;

    let image = image::load_from_memory(bytes)
        .map_err(|_| "Choose a PNG, JPEG, WebP, GIF, BMP, ICO, or SVG.".to_string())?;
    let (width, height) = image.dimensions();
    let image = if width > 256 || height > 256 {
        image.resize(256, 256, FilterType::Lanczos3)
    } else {
        image
    };
    let rgba = image.into_rgba8();
    let png = encode_rgba(rgba.width(), rgba.height(), rgba.as_raw())
        .ok_or_else(|| "Couldn't prepare that image.".to_string())?;
    if png.len() > 300_000 {
        return Err("That image is too large to keep as an icon.".into());
    }
    Ok(data_url(&png))
}

#[cfg(windows)]
#[cfg(test)]
mod tests {
    #[test]
    fn text_files_have_a_mime_type() {
        let mime = super::content_type("txt").expect("txt");
        assert!(mime.contains('/'), "{mime}");
        assert_eq!(super::content_type(".TXT"), Some(mime));
        assert_eq!(super::content_type(""), None);
    }
}
