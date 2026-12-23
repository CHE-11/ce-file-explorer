//! Drag files out of the window onto the desktop or another program.
//!
//! WebView2 keeps the mouse captured while the button is down, so a plain
//! `DoDragDrop` ends immediately. Releasing that capture, then offering copy,
//! move, and link, is what lets Explorer and other apps accept the files.

use std::path::Path;
#[cfg(windows)]
use std::sync::Once;

use serde::Serialize;
use tauri::AppHandle;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DragOutResult {
    pub effect: String,
}

/// Absolute filesystem paths. Archive entries (`zip::inner`) stay inside the app.
pub fn drag_paths(paths: &[String]) -> Vec<String> {
    paths
        .iter()
        .filter_map(|raw| {
            let trimmed = raw.trim().trim_matches('"');
            if trimmed.is_empty() || trimmed.contains("::") {
                return None;
            }
            let path = Path::new(trimmed);
            if path.is_absolute() {
                Some(trimmed.to_string())
            } else {
                None
            }
        })
        .collect()
}

#[tauri::command]
pub async fn fs_drag_out(
    app: AppHandle,
    paths: Vec<String>,
    icon_png: Option<String>,
) -> Result<DragOutResult, String> {
    let paths = drag_paths(&paths);
    if paths.is_empty() {
        return Err("Nothing here can be dragged to another program.".into());
    }
    let icon = icon_png.as_deref().and_then(decode_png);
    super::on_main(&app, move |_app| start(&paths, icon.as_deref())).await
}

fn decode_png(value: &str) -> Option<Vec<u8>> {
    use base64::Engine;
    let data = value
        .trim()
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(value.trim());
    if data.is_empty() {
        return None;
    }
    base64::engine::general_purpose::STANDARD.decode(data).ok()
}

#[cfg(windows)]
fn start(paths: &[String], icon: Option<&[u8]>) -> Result<DragOutResult, String> {
    use windows::Win32::Foundation::{DRAGDROP_S_CANCEL, DRAGDROP_S_DROP};
    use windows::Win32::System::Com::{IBindCtx, IDataObject};
    use windows::Win32::System::Ole::{
        DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_MOVE, DROPEFFECT_NONE, DoDragDrop, IDropSource,
    };
    use windows::Win32::UI::Input::KeyboardAndMouse::ReleaseCapture;
    use windows::Win32::UI::Shell::Common::ITEMIDLIST;
    use windows::Win32::UI::Shell::{
        BHID_DataObject, ILCreateFromPathW, ILFree, IShellItemArray,
        SHCreateShellItemArrayFromIDLists,
    };
    use windows::core::PCWSTR;

    ensure_ole();

    let mut pidls: Vec<*mut ITEMIDLIST> = Vec::new();
    for path in paths {
        let wide = crate::storage::wide(path);
        let pidl = unsafe { ILCreateFromPathW(PCWSTR(wide.as_ptr())) };
        if !pidl.is_null() {
            pidls.push(pidl);
        }
    }
    if pidls.is_empty() {
        return Err("Windows couldn't find those files.".into());
    }
    let refs: Vec<*const ITEMIDLIST> = pidls
        .iter()
        .copied()
        .map(|pidl| pidl as *const ITEMIDLIST)
        .collect();
    let array = unsafe { SHCreateShellItemArrayFromIDLists(&refs) };
    for pidl in pidls {
        unsafe { ILFree(Some(pidl)) };
    }
    let array: IShellItemArray = array.map_err(|error| error.message().to_string())?;
    let data: IDataObject = unsafe { array.BindToHandler(None::<&IBindCtx>, &BHID_DataObject) }
        .map_err(|error| format!("Windows couldn't prepare the drag: {error}"))?;

    // Freed after the drag so the preview stays valid until Windows is done with it.
    let drag_bitmap = icon.and_then(|png| attach_drag_image(&data, png));

    // WebView2 called SetCapture on the button press. DoDragDrop never sees the
    // pointer move until that capture is gone.
    let _ = unsafe { ReleaseCapture() };

    let allowed = DROPEFFECT_COPY | DROPEFFECT_MOVE | DROPEFFECT_LINK;
    let mut effect = DROPEFFECT_NONE;
    let source: IDropSource = FileDropSource.into();
    let result = unsafe { DoDragDrop(&data, &source, allowed, &mut effect) };
    if let Some(bitmap) = drag_bitmap {
        unsafe {
            let _ = windows::Win32::Graphics::Gdi::DeleteObject(
                windows::Win32::Graphics::Gdi::HGDIOBJ::from(bitmap),
            );
        }
    }
    if result == DRAGDROP_S_DROP {
        Ok(DragOutResult {
            effect: effect_name(effect).to_string(),
        })
    } else if result == DRAGDROP_S_CANCEL || result.is_ok() {
        Ok(DragOutResult {
            effect: "none".into(),
        })
    } else {
        Err(format!("Windows couldn't start the drag ({result})."))
    }
}

#[cfg(windows)]
fn effect_name(effect: windows::Win32::System::Ole::DROPEFFECT) -> &'static str {
    use windows::Win32::System::Ole::{DROPEFFECT_COPY, DROPEFFECT_LINK, DROPEFFECT_MOVE};
    if effect.contains(DROPEFFECT_MOVE) {
        "move"
    } else if effect.contains(DROPEFFECT_COPY) {
        "copy"
    } else if effect.contains(DROPEFFECT_LINK) {
        "link"
    } else {
        "none"
    }
}

#[cfg(windows)]
fn ensure_ole() {
    static START: Once = Once::new();
    START.call_once(|| {
        let _ = unsafe { windows::Win32::System::Ole::OleInitialize(None) };
    });
}

#[cfg(windows)]
fn key_down(key: windows::Win32::UI::Input::KeyboardAndMouse::VIRTUAL_KEY) -> bool {
    // DoDragDrop reports the button from the last queued message. WebView2 has
    // already eaten that message, so the physical button is the one that counts.
    unsafe { windows::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState(i32::from(key.0)) < 0 }
}

#[cfg(windows)]
#[windows::core::implement(windows::Win32::System::Ole::IDropSource)]
struct FileDropSource;

#[cfg(windows)]
impl windows::Win32::System::Ole::IDropSource_Impl for FileDropSource_Impl {
    fn QueryContinueDrag(
        &self,
        escape: windows::core::BOOL,
        _keys: windows::Win32::System::SystemServices::MODIFIERKEYS_FLAGS,
    ) -> windows::core::HRESULT {
        use windows::Win32::Foundation::{DRAGDROP_S_CANCEL, DRAGDROP_S_DROP, S_OK};
        use windows::Win32::UI::Input::KeyboardAndMouse::{VK_ESCAPE, VK_LBUTTON};
        if escape.as_bool() || key_down(VK_ESCAPE) {
            return DRAGDROP_S_CANCEL;
        }
        if key_down(VK_LBUTTON) {
            S_OK
        } else {
            DRAGDROP_S_DROP
        }
    }

    fn GiveFeedback(
        &self,
        _effect: windows::Win32::System::Ole::DROPEFFECT,
    ) -> windows::core::HRESULT {
        windows::Win32::Foundation::DRAGDROP_S_USEDEFAULTCURSORS
    }
}

/// Attaches a preview image and returns the bitmap so the caller can free it after the drag.
#[cfg(windows)]
fn attach_drag_image(
    data: &windows::Win32::System::Com::IDataObject,
    png: &[u8],
) -> Option<windows::Win32::Graphics::Gdi::HBITMAP> {
    use windows::Win32::Foundation::{COLORREF, POINT, SIZE};
    use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, CoCreateInstance};
    use windows::Win32::UI::Shell::{CLSID_DragDropHelper, IDragSourceHelper, SHDRAGIMAGE};

    let (bitmap, width, height) = png_bitmap(png)?;
    let image = SHDRAGIMAGE {
        sizeDragImage: SIZE {
            cx: width,
            cy: height,
        },
        ptOffset: POINT {
            x: width / 2,
            y: height / 2,
        },
        hbmpDragImage: bitmap,
        crColorKey: COLORREF(0),
    };
    let attached = unsafe {
        CoCreateInstance::<_, IDragSourceHelper>(&CLSID_DragDropHelper, None, CLSCTX_INPROC_SERVER)
            .and_then(|helper| helper.InitializeFromBitmap(&image, data))
            .is_ok()
    };
    if attached {
        Some(bitmap)
    } else {
        unsafe {
            let _ = windows::Win32::Graphics::Gdi::DeleteObject(
                windows::Win32::Graphics::Gdi::HGDIOBJ::from(bitmap),
            );
        }
        None
    }
}

/// A 32-bit top-down bitmap. The drag helper copies it, so the caller deletes it.
#[cfg(windows)]
fn png_bitmap(bytes: &[u8]) -> Option<(windows::Win32::Graphics::Gdi::HBITMAP, i32, i32)> {
    use std::mem::size_of;
    use windows::Win32::Graphics::Gdi::{
        BI_RGB, BITMAPINFO, BITMAPINFOHEADER, CreateDIBSection, DIB_RGB_COLORS,
    };

    let image = image::load_from_memory(bytes).ok()?.into_rgba8();
    let width = image.width();
    let height = image.height();
    if width == 0 || height == 0 || width > 256 || height > 256 {
        return None;
    }
    let info = BITMAPINFO {
        bmiHeader: BITMAPINFOHEADER {
            biSize: size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: width as i32,
            biHeight: -(height as i32),
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB.0,
            biSizeImage: width * height * 4,
            ..BITMAPINFOHEADER::default()
        },
        ..BITMAPINFO::default()
    };
    let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
    let bitmap =
        unsafe { CreateDIBSection(None, &info, DIB_RGB_COLORS, &mut bits, None, 0) }.ok()?;
    if bits.is_null() {
        unsafe {
            let _ = windows::Win32::Graphics::Gdi::DeleteObject(
                windows::Win32::Graphics::Gdi::HGDIOBJ::from(bitmap),
            );
        }
        return None;
    }
    let dest =
        unsafe { std::slice::from_raw_parts_mut(bits as *mut u8, (width * height * 4) as usize) };
    for (index, pixel) in image.pixels().enumerate() {
        let [red, green, blue, alpha] = pixel.0;
        let alpha = u32::from(alpha);
        let offset = index * 4;
        // The drag image wants premultiplied BGRA.
        dest[offset] = (u32::from(blue) * alpha / 255) as u8;
        dest[offset + 1] = (u32::from(green) * alpha / 255) as u8;
        dest[offset + 2] = (u32::from(red) * alpha / 255) as u8;
        dest[offset + 3] = alpha as u8;
    }
    Some((bitmap, width as i32, height as i32))
}

#[cfg(not(windows))]
fn start(_paths: &[String], _icon: Option<&[u8]>) -> Result<DragOutResult, String> {
    Err("Dragging files out of the window is only available on Windows.".into())
}

#[cfg(test)]
mod tests {
    use super::drag_paths;

    #[test]
    fn keeps_real_absolute_paths() {
        let paths = drag_paths(&[
            r"C:\files\a.txt".into(),
            r"C:\files\pack.zip::inner\b.txt".into(),
            "relative.txt".into(),
            "  ".into(),
            r"  D:\notes  ".into(),
        ]);
        #[cfg(windows)]
        assert_eq!(
            paths,
            vec![r"C:\files\a.txt".to_string(), r"D:\notes".to_string()]
        );
        #[cfg(not(windows))]
        assert!(paths.is_empty());
    }
}
