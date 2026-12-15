//! Reads folders with `FindFirstFileExW`, which also works past 260 characters
//! and for files Windows keeps open.

const ATTR_DIRECTORY: u32 = 0x10;
const ATTR_REPARSE: u32 = 0x400;

pub struct RawEntry {
    pub name: String,
    pub attributes: u32,
    pub reparse_tag: u32,
    pub size: u64,
    pub modified: u32,
    pub accessed: u32,
    pub created: u32,
}

impl RawEntry {
    pub fn is_dir(&self) -> bool {
        self.attributes & ATTR_DIRECTORY != 0
    }

    pub fn is_reparse(&self) -> bool {
        self.attributes & ATTR_REPARSE != 0
    }
}

pub(crate) fn join(folder: &str, name: &str) -> String {
    if folder.ends_with('\\') {
        format!("{folder}{name}")
    } else {
        format!("{folder}\\{name}")
    }
}

/// Paths past 260 characters need the `\\?\` prefix.
pub(crate) fn long_path(path: &str) -> String {
    if path.starts_with(r"\\?\") {
        path.to_string()
    } else if let Some(share) = path.strip_prefix(r"\\") {
        format!(r"\\?\UNC\{share}")
    } else {
        format!(r"\\?\{path}")
    }
}

#[cfg(windows)]
fn raw_entry(data: &windows::Win32::Storage::FileSystem::WIN32_FIND_DATAW) -> RawEntry {
    RawEntry {
        name: super::from_wide(&data.cFileName),
        attributes: data.dwFileAttributes,
        reparse_tag: data.dwReserved0,
        size: (u64::from(data.nFileSizeHigh) << 32) | u64::from(data.nFileSizeLow),
        modified: super::filetime_unix(data.ftLastWriteTime),
        accessed: super::filetime_unix(data.ftLastAccessTime),
        created: super::filetime_unix(data.ftCreationTime),
    }
}

#[cfg(windows)]
pub fn read_dir(path: &str) -> Result<Vec<RawEntry>, String> {
    use windows::Win32::Storage::FileSystem::{
        FIND_FIRST_EX_LARGE_FETCH, FindClose, FindExInfoBasic, FindExSearchNameMatch,
        FindFirstFileExW, FindNextFileW, WIN32_FIND_DATAW,
    };
    use windows::core::PCWSTR;

    let pattern = super::wide(&join(&long_path(path), "*"));
    let mut data = WIN32_FIND_DATAW::default();
    let handle = unsafe {
        FindFirstFileExW(
            PCWSTR(pattern.as_ptr()),
            FindExInfoBasic,
            (&mut data as *mut WIN32_FIND_DATAW).cast(),
            FindExSearchNameMatch,
            None,
            FIND_FIRST_EX_LARGE_FETCH,
        )
    }
    .map_err(|error| format!("Couldn't open {path}: {}", error.message()))?;
    let mut entries = Vec::new();
    loop {
        let entry = raw_entry(&data);
        if entry.name != "." && entry.name != ".." {
            entries.push(entry);
        }
        if unsafe { FindNextFileW(handle, &mut data) }.is_err() {
            break;
        }
    }
    let _ = unsafe { FindClose(handle) };
    Ok(entries)
}

/// Size and dates of one file or folder, including files Windows keeps open such as `pagefile.sys`.
#[cfg(windows)]
pub fn stat(path: &str) -> Option<RawEntry> {
    use windows::Win32::Storage::FileSystem::{
        FIND_FIRST_EX_FLAGS, FindClose, FindExInfoBasic, FindExSearchNameMatch, FindFirstFileExW,
        WIN32_FIND_DATAW,
    };
    use windows::core::PCWSTR;

    let target = super::wide(&long_path(path.trim_end_matches('\\')));
    let mut data = WIN32_FIND_DATAW::default();
    let handle = unsafe {
        FindFirstFileExW(
            PCWSTR(target.as_ptr()),
            FindExInfoBasic,
            (&mut data as *mut WIN32_FIND_DATAW).cast(),
            FindExSearchNameMatch,
            None,
            FIND_FIRST_EX_FLAGS(0),
        )
    }
    .ok()?;
    let _ = unsafe { FindClose(handle) };
    Some(raw_entry(&data))
}

/// Total size and file count under a path, read on the calling thread.
pub fn measure(path: &str) -> (u64, u32) {
    let Some(entry) = stat(path) else {
        // A drive root has no entry of its own.
        if read_dir(path).is_err() {
            return (0, 0);
        }
        return measure_folder(path);
    };
    if !entry.is_dir() {
        return (entry.size, 1);
    }
    measure_folder(path)
}

fn measure_folder(path: &str) -> (u64, u32) {
    let mut size = 0u64;
    let mut files = 0u32;
    let mut stack = vec![path.to_string()];
    while let Some(folder) = stack.pop() {
        let Ok(entries) = read_dir(&folder) else {
            continue;
        };
        for entry in entries {
            if entry.is_dir() {
                if !entry.is_reparse() {
                    stack.push(join(&folder, &entry.name));
                }
            } else {
                size += entry.size;
                files += 1;
            }
        }
    }
    (size, files)
}

#[cfg(not(windows))]
pub fn read_dir(_path: &str) -> Result<Vec<RawEntry>, String> {
    Err("ce-file-explorer only works on Windows.".into())
}

#[cfg(not(windows))]
pub fn stat(_path: &str) -> Option<RawEntry> {
    None
}

#[cfg(test)]
mod tests {
    use super::{join, long_path};

    #[test]
    fn paths_join_and_get_the_long_prefix() {
        assert_eq!(join(r"C:\", "Users"), r"C:\Users");
        assert_eq!(join(r"C:\Users", "me"), r"C:\Users\me");
        assert_eq!(long_path(r"C:\Users"), r"\\?\C:\Users");
        assert_eq!(long_path(r"\\server\share"), r"\\?\UNC\server\share");
    }

    #[cfg(windows)]
    #[test]
    fn a_folder_measures_its_files() {
        let folder =
            std::env::temp_dir().join(format!("ce-storage-measure-{}", std::process::id()));
        std::fs::create_dir_all(folder.join("inner")).unwrap();
        std::fs::write(folder.join("a.bin"), vec![0u8; 1000]).unwrap();
        std::fs::write(folder.join("inner").join("b.bin"), vec![0u8; 24]).unwrap();
        let (size, files) = super::measure(&folder.to_string_lossy());
        std::fs::remove_dir_all(&folder).unwrap();
        assert_eq!((size, files), (1024, 2));
    }
}
