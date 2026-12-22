//! Text previews and program version details for the preview panel.

use std::io::Read;

use serde::Serialize;

const DEFAULT_PREVIEW_BYTES: usize = 256 * 1024;
const MAX_PREVIEW_BYTES: usize = 4 * 1024 * 1024;

#[derive(Clone, Copy, Debug, serde::Deserialize, Serialize, PartialEq)]
pub enum TextEncoding {
    Utf8,
    Utf8Bom,
    Utf16Le,
    Utf16Be,
}

impl TextEncoding {
    pub fn encode(self, text: &str) -> Vec<u8> {
        match self {
            Self::Utf8 => text.as_bytes().to_vec(),
            Self::Utf8Bom => [b"\xef\xbb\xbf".as_slice(), text.as_bytes()].concat(),
            Self::Utf16Le => std::iter::once(0xfeff).chain(text.encode_utf16()).flat_map(u16::to_le_bytes).collect(),
            Self::Utf16Be => std::iter::once(0xfeff).chain(text.encode_utf16()).flat_map(u16::to_be_bytes).collect(),
        }
    }
}

fn editable_encoding(bytes: &[u8], text: &str, truncated: bool) -> Option<TextEncoding> {
    if truncated || text.contains('\0') {
        return None;
    }
    let encoding = match bytes {
        [0xff, 0xfe, ..] => TextEncoding::Utf16Le,
        [0xfe, 0xff, ..] => TextEncoding::Utf16Be,
        [0xef, 0xbb, 0xbf, ..] => TextEncoding::Utf8Bom,
        _ => TextEncoding::Utf8,
    };
    // Lossy preview decoding must never become an editable document.
    (encoding.encode(text) == bytes).then_some(encoding)
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextPreview {
    pub text: String,
    pub encoding: Option<TextEncoding>,
    /// True when the file is longer than what was read.
    pub truncated: bool,
    /// True when the start of the file looks like binary data.
    pub binary: bool,
    pub size: u64,
}

pub fn read_text(path: &str, max_bytes: Option<usize>) -> Result<TextPreview, String> {
    let limit = max_bytes
        .unwrap_or(DEFAULT_PREVIEW_BYTES)
        .clamp(1024, MAX_PREVIEW_BYTES);
    let long = crate::storage::walk::long_path(&super::list::normalize_path(path));
    let file =
        std::fs::File::open(&long).map_err(|error| crate::storage::remove::describe(&error))?;
    let size = file.metadata().map(|meta| meta.len()).unwrap_or(0);
    let mut bytes = Vec::with_capacity(limit.min(size as usize));
    file.take(limit as u64)
        .read_to_end(&mut bytes)
        .map_err(|error| crate::storage::remove::describe(&error))?;
    let truncated = (bytes.len() as u64) < size;
    let binary = looks_binary(&bytes);
    let text = if binary {
        String::new()
    } else {
        decode(&bytes)
    };
    Ok(TextPreview {
        encoding: editable_encoding(&bytes, &text, truncated),
        text,
        truncated,
        binary,
        size,
    })
}

fn looks_binary(bytes: &[u8]) -> bool {
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        return false;
    }
    let sample = &bytes[..bytes.len().min(8192)];
    sample.contains(&0)
}

fn decode(bytes: &[u8]) -> String {
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        let units: Vec<u16> = rest
            .chunks_exact(2)
            .map(|pair| u16::from_le_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        let units: Vec<u16> = rest
            .chunks_exact(2)
            .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
            .collect();
        return String::from_utf16_lossy(&units);
    }
    let bytes = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    String::from_utf8_lossy(bytes).into_owned()
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileDetails {
    pub company: Option<String>,
    pub description: Option<String>,
    pub product: Option<String>,
    pub version: Option<String>,
}

#[cfg(not(windows))]
pub fn file_details(_path: &str) -> FileDetails {
    FileDetails::default()
}

/// Version resource fields of a program or library. Empty for other files.
#[cfg(windows)]
pub fn file_details(path: &str) -> FileDetails {
    use windows::core::PCWSTR;

    let wide = crate::storage::wide(path);
    let name = PCWSTR(wide.as_ptr());
    let size = unsafe { GetFileVersionInfoSizeW(name, std::ptr::null_mut()) };
    if size == 0 {
        return FileDetails::default();
    }
    let mut block = vec![0u8; size as usize];
    if unsafe { GetFileVersionInfoW(name, 0, size, block.as_mut_ptr().cast()) } == 0 {
        return FileDetails::default();
    }
    let (lang, page) = translation(&block);
    let field = |name: &str| {
        query_version(
            &block,
            &format!("\\StringFileInfo\\{lang:04x}{page:04x}\\{name}"),
        )
        .or_else(|| query_version(&block, &format!("\\StringFileInfo\\040904b0\\{name}")))
    };
    FileDetails {
        company: field("CompanyName"),
        description: field("FileDescription"),
        product: field("ProductName"),
        version: field("FileVersion")
            .or_else(|| field("ProductVersion"))
            .map(|version| match version.find(" (") {
                Some(index) => version[..index].trim().to_string(),
                None => version,
            }),
    }
}

#[cfg(windows)]
fn translation(block: &[u8]) -> (u16, u16) {
    use windows::core::PCWSTR;

    let key = crate::storage::wide("\\VarFileInfo\\Translation");
    let mut ptr = std::ptr::null_mut();
    let mut len = 0u32;
    let ok = unsafe {
        VerQueryValueW(
            block.as_ptr().cast(),
            PCWSTR(key.as_ptr()),
            &mut ptr,
            &mut len,
        )
    };
    if ok == 0 || ptr.is_null() || len < 4 {
        return (0x0409, 0x04b0);
    }
    unsafe {
        let lang = (ptr as *const u16).read_unaligned();
        let page = (ptr as *const u16).add(1).read_unaligned();
        (lang, page)
    }
}

#[cfg(windows)]
fn query_version(block: &[u8], path: &str) -> Option<String> {
    use windows::core::PCWSTR;

    let key = crate::storage::wide(path);
    let mut ptr = std::ptr::null_mut();
    let mut len = 0u32;
    let ok = unsafe {
        VerQueryValueW(
            block.as_ptr().cast(),
            PCWSTR(key.as_ptr()),
            &mut ptr,
            &mut len,
        )
    };
    if ok == 0 || ptr.is_null() {
        return None;
    }
    let mut units = Vec::new();
    unsafe {
        let mut cursor = ptr as *const u16;
        for _ in 0..512 {
            let unit = cursor.read();
            if unit == 0 {
                break;
            }
            units.push(unit);
            cursor = cursor.add(1);
        }
    }
    let text = String::from_utf16_lossy(&units).trim().to_string();
    (!text.is_empty()).then_some(text)
}

#[cfg(windows)]
#[link(name = "version")]
unsafe extern "system" {
    fn GetFileVersionInfoSizeW(filename: windows::core::PCWSTR, handle: *mut u32) -> u32;
    fn GetFileVersionInfoW(
        filename: windows::core::PCWSTR,
        handle: u32,
        len: u32,
        data: *mut core::ffi::c_void,
    ) -> i32;
    fn VerQueryValueW(
        block: *const core::ffi::c_void,
        sub: windows::core::PCWSTR,
        buffer: *mut *mut core::ffi::c_void,
        len: *mut u32,
    ) -> i32;
}

#[cfg(test)]
mod tests {
    use super::{decode, looks_binary, editable_encoding, TextEncoding};

    #[test]
    fn editing_requires_complete_lossless_text() {
        for enc in [TextEncoding::Utf8, TextEncoding::Utf8Bom, TextEncoding::Utf16Le, TextEncoding::Utf16Be] {
            let bytes = enc.encode("hello \u{1f30e}\r\n");
            assert_eq!(editable_encoding(&bytes, &decode(&bytes), false), Some(enc));
            assert_eq!(editable_encoding(&bytes, &decode(&bytes), true), None);
        }
        for bytes in [&[0xff][..], &[0xff, 0xfe, 1], &[0, 1]] {
            assert!(editable_encoding(bytes, &decode(bytes), false).is_none());
        }
    }

    #[test]
    fn text_decodes_from_common_encodings() {
        assert_eq!(decode(b"\xEF\xBB\xBFhello"), "hello");
        assert_eq!(decode(&[0xFF, 0xFE, b'h', 0, b'i', 0]), "hi");
        assert_eq!(decode(&[0xFE, 0xFF, 0, b'h', 0, b'i']), "hi");
        assert_eq!(decode(b"plain"), "plain");
    }

    #[test]
    fn binary_is_spotted_by_zero_bytes() {
        assert!(looks_binary(b"MZ\x90\x00\x03"));
        assert!(!looks_binary(b"fn main() {}"));
        assert!(!looks_binary(&[0xFF, 0xFE, b'h', 0]));
    }
}
