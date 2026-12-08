//! Runs shell calls with COM started on the current thread.

#[cfg(windows)]
pub(crate) fn with_com<T>(body: impl FnOnce() -> T) -> Result<T, String> {
    use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx, CoUninitialize};

    let hr = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) };
    let fresh = hr.is_ok() && hr.0 == 0;
    if hr.is_err() {
        // Already initialized on this thread, including in a different apartment.
        let changed = hr.0 == 0x8001_0106_u32 as i32 || hr.0 == 0x8004_01F1_u32 as i32;
        if !changed {
            return Err(format!("Couldn't start COM: {hr}"));
        }
    }
    let result = body();
    if fresh {
        unsafe { CoUninitialize() };
    }
    Ok(result)
}

#[cfg(not(windows))]
pub(crate) fn with_com<T>(body: impl FnOnce() -> T) -> Result<T, String> {
    Ok(body())
}
