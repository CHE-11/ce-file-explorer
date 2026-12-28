//! Opening files, Open with, Properties, and the native Windows context menu.
//! Calls that show Windows UI run on the main thread, which owns the window
//! and keeps pumping messages while a menu or dialog is up.

use serde::Serialize;

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MenuResult {
    /// The canonical verb of the chosen item, such as `open`, `delete`, or `rename`.
    pub verb: Option<String>,
    /// True when Windows ran the item. A `rename` is left for the app to do inline.
    pub invoked: bool,
}

#[derive(Clone, Copy, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModifierKeys {
    pub ctrl: bool,
    pub shift: bool,
    pub alt: bool,
}

#[cfg(windows)]
pub fn modifier_keys() -> ModifierKeys {
    use windows::Win32::UI::Input::KeyboardAndMouse::{
        GetAsyncKeyState, VK_CONTROL, VK_MENU, VK_SHIFT,
    };
    let down = |key: u16| unsafe { GetAsyncKeyState(i32::from(key)) } < 0;
    ModifierKeys {
        ctrl: down(VK_CONTROL.0),
        shift: down(VK_SHIFT.0),
        alt: down(VK_MENU.0),
    }
}

#[cfg(not(windows))]
pub fn modifier_keys() -> ModifierKeys {
    ModifierKeys::default()
}

#[cfg(windows)]
fn hwnd(owner: Option<isize>) -> Option<windows::Win32::Foundation::HWND> {
    owner.map(|value| windows::Win32::Foundation::HWND(value as *mut _))
}

#[cfg(windows)]
pub fn open(path: &str, owner: Option<isize>) -> Result<(), String> {
    shell_execute("open", path, None, owner)
}

#[cfg(windows)]
pub fn eject(path: &str) -> Result<(), String> {
    shell_execute("eject", path, None, None)
}

#[cfg(windows)]
fn shell_execute(
    verb: &str,
    path: &str,
    parameters: Option<&str>,
    owner: Option<isize>,
) -> Result<(), String> {
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    use windows::core::PCWSTR;

    let verb_wide = crate::storage::wide(verb);
    let path_wide = crate::storage::wide(path);
    let args_wide = parameters.map(crate::storage::wide);
    let result = crate::com::with_com(|| unsafe {
        ShellExecuteW(
            hwnd(owner),
            PCWSTR(verb_wide.as_ptr()),
            PCWSTR(path_wide.as_ptr()),
            args_wide
                .as_ref()
                .map(|wide| PCWSTR(wide.as_ptr()))
                .unwrap_or(PCWSTR::null()),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    })?;
    let code = result.0 as isize;
    if code > 32 {
        return Ok(());
    }
    Err(match code {
        2 | 3 => format!("{path} no longer exists."),
        5 => "Windows denied access.".into(),
        31 => "No app is set to open this kind of file. Try Open with.".into(),
        _ => format!("Windows couldn't open {path} (error {code})."),
    })
}

#[cfg(windows)]
pub fn open_with(path: &str, owner: Option<isize>) -> Result<(), String> {
    use windows::Win32::UI::Shell::{
        OAIF_ALLOW_REGISTRATION, OAIF_EXEC, OAIF_REGISTER_EXT, OPENASINFO, SHOpenWithDialog,
    };
    use windows::core::PCWSTR;

    let wide = crate::storage::wide(path);
    let info = OPENASINFO {
        pcszFile: PCWSTR(wide.as_ptr()),
        pcszClass: PCWSTR::null(),
        oaifInFlags: OAIF_ALLOW_REGISTRATION | OAIF_REGISTER_EXT | OAIF_EXEC,
    };
    crate::com::with_com(|| unsafe { SHOpenWithDialog(hwnd(owner), &info) })?.or_else(|error| {
        // Closing the dialog without a choice reports "cancelled".
        if error.code().0 as u32 == 0x800704C7 {
            Ok(())
        } else {
            Err(error.message().to_string())
        }
    })
}

/// Run a Code Runner command in a separate console, including after a UAC prompt.
#[cfg(windows)]
pub fn run_file(
    path: &str,
    command: &str,
    as_administrator: bool,
    owner: Option<isize>,
) -> Result<(), String> {
    use windows::Win32::UI::Shell::FOLDERID_System;

    let file = std::path::Path::new(path);
    if !file.is_absolute() || !file.is_file() || path.contains("::") {
        return Err("That file cannot be run.".into());
    }
    let args = run_file_args(path, command)?;
    let system = super::list::known_folder_path(&FOLDERID_System)
        .ok_or("Couldn't locate the Windows system folder.")?;
    let verb = if as_administrator { "runas" } else { "open" };
    shell_execute(verb, &format!(r"{system}\cmd.exe"), Some(&args), owner)
}

#[cfg(any(windows, test))]
fn run_file_args(path: &str, command: &str) -> Result<String, String> {
    // cmd expands percent references even inside double quotes.
    if path.contains(['%', '"', '\r', '\n', '\0']) {
        return Err("The command terminal cannot run this path safely. Check for % in the file or folder name.".into());
    }
    let folder = super::list::parent_of(path).ok_or("That file has no folder to run in.")?;
    let command = command.trim();
    if command.is_empty() || command.contains(['\0', '\r', '\n']) {
        return Err("Set a single-line command in Code Runner settings.".into());
    }
    // Elevation can reset the working directory. /S strips the outer quotes only.
    let args = format!(r#"/D /V:OFF /S /K "pushd "{folder}" && {command}""#);
    if args.encode_utf16().count() > 8191 {
        return Err("The command is too long for Command Prompt.".into());
    }
    Ok(args)
}

#[test]
fn run_file_keeps_quoted_batch_paths_and_rejects_percent_expansion() {
    let path = r"C:\A & B\hello world.cmd";
    assert_eq!(
        run_file_args(path, &format!(r#""{path}""#)).unwrap(),
        r#"/D /V:OFF /S /K "pushd "C:\A & B" && "C:\A & B\hello world.cmd"""#
    );
    assert!(run_file_args(r"C:\%test%\run.py", "python").is_err());
    assert!(run_file_args(path, " ").is_err());
}

/// Opens Windows Terminal in `folder`, or PowerShell when Terminal is not installed.
#[cfg(windows)]
pub fn open_terminal(folder: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NEW_CONSOLE: u32 = 0x10;

    let launched = std::process::Command::new("wt.exe")
        .arg("-d")
        .arg(folder)
        .creation_flags(CREATE_NEW_CONSOLE)
        .spawn();
    if launched.is_ok() {
        return Ok(());
    }
    std::process::Command::new("powershell.exe")
        .arg("-NoExit")
        .current_dir(folder)
        .creation_flags(CREATE_NEW_CONSOLE)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Couldn't open a terminal: {error}"))
}

#[cfg(windows)]
pub fn reveal(path: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    std::process::Command::new("explorer.exe")
        .raw_arg(format!("/select,\"{path}\""))
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Couldn't open File Explorer: {error}"))
}

/// Absolute item ID lists for `paths`, freed on drop.
#[cfg(windows)]
struct Pidls(Vec<*mut windows::Win32::UI::Shell::Common::ITEMIDLIST>);

#[cfg(windows)]
impl Pidls {
    fn parse(paths: &[String]) -> Result<Self, String> {
        use windows::Win32::UI::Shell::SHParseDisplayName;
        use windows::core::PCWSTR;

        let mut pidls = Pidls(Vec::new());
        for path in paths {
            let wide = crate::storage::wide(path);
            let mut pidl = std::ptr::null_mut();
            unsafe {
                SHParseDisplayName(
                    PCWSTR(wide.as_ptr()),
                    None::<&windows::Win32::System::Com::IBindCtx>,
                    &mut pidl,
                    0,
                    None,
                )
            }
            .map_err(|_| format!("Windows couldn't find {path}."))?;
            pidls.0.push(pidl);
        }
        Ok(pidls)
    }
}

#[cfg(windows)]
impl Drop for Pidls {
    fn drop(&mut self) {
        for pidl in &self.0 {
            unsafe { windows::Win32::UI::Shell::ILFree(Some(*pidl)) };
        }
    }
}

/// A shell UI object, such as a context menu or data object, for items that share a folder.
#[cfg(windows)]
fn ui_object<T: windows::core::Interface>(
    paths: &[String],
    owner: windows::Win32::Foundation::HWND,
) -> Result<T, String> {
    use windows::Win32::UI::Shell::{ILFindLastID, IShellFolder, SHBindToParent};

    if paths.is_empty() {
        return Err("Nothing is selected.".into());
    }
    let pidls = Pidls::parse(paths)?;
    let folder: IShellFolder =
        unsafe { SHBindToParent(pidls.0[0], None) }.map_err(|error| error.message().to_string())?;
    let children: Vec<*const _> = pidls
        .0
        .iter()
        .map(|pidl| unsafe { ILFindLastID(*pidl) } as *const _)
        .collect();
    unsafe { folder.GetUIObjectOf::<T>(owner, &children, None) }
        .map_err(|error| error.message().to_string())
}

#[cfg(windows)]
pub fn properties(paths: &[String], owner: Option<isize>) -> Result<(), String> {
    use windows::Win32::System::Com::IDataObject;
    use windows::Win32::UI::Shell::{SHMultiFileProperties, SHOP_FILEPATH, SHObjectProperties};
    use windows::core::PCWSTR;

    match paths {
        [] => Err("Nothing is selected.".into()),
        [path] => {
            let wide = crate::storage::wide(path);
            let shown = crate::com::with_com(|| unsafe {
                SHObjectProperties(
                    hwnd(owner),
                    SHOP_FILEPATH,
                    PCWSTR(wide.as_ptr()),
                    PCWSTR::null(),
                )
            })?;
            if shown.as_bool() {
                Ok(())
            } else {
                Err(format!("Windows couldn't show properties for {path}."))
            }
        }
        _ => crate::com::with_com(|| {
            let data: IDataObject = ui_object(paths, hwnd(owner).unwrap_or_default())?;
            unsafe { SHMultiFileProperties(&data, 0) }.map_err(|error| error.message().to_string())
        })?,
    }
}

#[cfg(windows)]
mod menu_hook {
    use std::cell::RefCell;

    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Shell::{DefSubclassProc, IContextMenu2, IContextMenu3};

    thread_local! {
        pub static MENU2: RefCell<Option<IContextMenu2>> = const { RefCell::new(None) };
        pub static MENU3: RefCell<Option<IContextMenu3>> = const { RefCell::new(None) };
    }

    const WM_DRAWITEM: u32 = 0x2B;
    const WM_MEASUREITEM: u32 = 0x2C;
    const WM_INITMENUPOPUP: u32 = 0x117;
    const WM_MENUCHAR: u32 = 0x120;

    /// Lets "Send to", "Open with", and other submenus fill themselves in.
    pub unsafe extern "system" fn proc(
        hwnd: HWND,
        message: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        if matches!(
            message,
            WM_DRAWITEM | WM_MEASUREITEM | WM_INITMENUPOPUP | WM_MENUCHAR
        ) {
            let mut result = LRESULT(0);
            let handled = MENU3.with(|menu| {
                menu.borrow().as_ref().is_some_and(|menu| unsafe {
                    menu.HandleMenuMsg2(message, wparam, lparam, Some(&mut result))
                        .is_ok()
                })
            }) || MENU2.with(|menu| {
                menu.borrow().as_ref().is_some_and(|menu| unsafe {
                    menu.HandleMenuMsg(message, wparam, lparam).is_ok()
                })
            });
            if handled {
                return result;
            }
        }
        unsafe { DefSubclassProc(hwnd, message, wparam, lparam) }
    }
}

/// Shows the Windows context menu for `paths` (or for the folder background
/// when `paths` is empty) at the cursor, and runs the chosen item.
#[cfg(windows)]
pub fn context_menu(folder: &str, paths: &[String], owner: isize) -> Result<MenuResult, String> {
    use windows::Win32::Foundation::{HWND, POINT};
    use windows::Win32::UI::Shell::{
        CMF_CANRENAME, CMF_EXPLORE, CMF_NORMAL, CMIC_MASK_PTINVOKE, CMINVOKECOMMANDINFO,
        CMINVOKECOMMANDINFOEX, GCS_VERBW, IContextMenu, IContextMenu2, IContextMenu3, IShellFolder,
        RemoveWindowSubclass, SHGetDesktopFolder, SetWindowSubclass,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        CreatePopupMenu, DestroyMenu, GetCursorPos, SW_SHOWNORMAL, TPM_RETURNCMD, TPM_RIGHTBUTTON,
        TrackPopupMenuEx,
    };
    use windows::core::{Interface, PCSTR, PCWSTR, PSTR};

    const FIRST: u32 = 1;
    const LAST: u32 = 0x7FFF;
    const SUBCLASS_ID: usize = 0xCEF1;
    const CMIC_MASK_UNICODE: u32 = 0x4000;

    let owner = HWND(owner as *mut _);
    crate::com::with_com(|| unsafe {
        let menu: IContextMenu = if paths.is_empty() {
            let desktop = SHGetDesktopFolder().map_err(|error| error.message().to_string())?;
            let pidls = Pidls::parse(&[folder.to_string()])?;
            let target: IShellFolder = desktop
                .BindToObject(pidls.0[0], None::<&windows::Win32::System::Com::IBindCtx>)
                .map_err(|error| error.message().to_string())?;
            target
                .CreateViewObject(owner)
                .map_err(|error| error.message().to_string())?
        } else {
            ui_object(paths, owner)?
        };

        let popup = CreatePopupMenu().map_err(|error| error.message().to_string())?;
        let flags = CMF_NORMAL | CMF_EXPLORE | if paths.is_empty() { 0 } else { CMF_CANRENAME };
        if menu.QueryContextMenu(popup, 0, FIRST, LAST, flags).is_err() {
            let _ = DestroyMenu(popup);
            return Err("Windows couldn't build the menu.".to_string());
        }

        menu_hook::MENU3.with(|slot| *slot.borrow_mut() = menu.cast::<IContextMenu3>().ok());
        menu_hook::MENU2.with(|slot| *slot.borrow_mut() = menu.cast::<IContextMenu2>().ok());
        let hooked = SetWindowSubclass(owner, Some(menu_hook::proc), SUBCLASS_ID, 0).as_bool();

        let mut point = POINT::default();
        let _ = GetCursorPos(&mut point);
        let chosen = TrackPopupMenuEx(
            popup,
            (TPM_RETURNCMD | TPM_RIGHTBUTTON).0,
            point.x,
            point.y,
            owner,
            None,
        )
        .0 as u32;

        if hooked {
            let _ = RemoveWindowSubclass(owner, Some(menu_hook::proc), SUBCLASS_ID);
        }
        menu_hook::MENU3.with(|slot| *slot.borrow_mut() = None);
        menu_hook::MENU2.with(|slot| *slot.borrow_mut() = None);

        if chosen < FIRST {
            let _ = DestroyMenu(popup);
            return Ok(MenuResult::default());
        }
        let offset = (chosen - FIRST) as usize;
        let mut verb_buffer = [0u16; 128];
        let verb = menu
            .GetCommandString(
                offset,
                GCS_VERBW,
                None,
                PSTR(verb_buffer.as_mut_ptr().cast()),
                verb_buffer.len() as u32,
            )
            .ok()
            .map(|_| crate::storage::from_wide(&verb_buffer))
            .filter(|verb| !verb.is_empty());

        if verb
            .as_deref()
            .is_some_and(|verb| verb.eq_ignore_ascii_case("rename"))
        {
            let _ = DestroyMenu(popup);
            return Ok(MenuResult {
                verb,
                invoked: false,
            });
        }

        let directory = crate::storage::wide(folder);
        let info = CMINVOKECOMMANDINFOEX {
            cbSize: std::mem::size_of::<CMINVOKECOMMANDINFOEX>() as u32,
            fMask: CMIC_MASK_UNICODE | CMIC_MASK_PTINVOKE,
            hwnd: owner,
            lpVerb: PCSTR(offset as *const u8),
            lpVerbW: PCWSTR(offset as *const u16),
            lpDirectoryW: PCWSTR(directory.as_ptr()),
            nShow: SW_SHOWNORMAL.0,
            ptInvoke: point,
            ..Default::default()
        };
        let invoked = menu
            .InvokeCommand((&info as *const CMINVOKECOMMANDINFOEX).cast::<CMINVOKECOMMANDINFO>())
            .is_ok();
        let _ = DestroyMenu(popup);
        Ok(MenuResult { verb, invoked })
    })?
}

/// Starts a program with the selected paths. Used by Open in rows in the right-click menu.
#[cfg(windows)]
pub fn run_program(program: &str, args: &[String]) -> Result<(), String> {
    let program = program.trim();
    if program.is_empty() {
        return Err("Choose a program.".into());
    }
    std::process::Command::new(program)
        .args(args)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Couldn't start {program}: {error}"))
}

/// Runs a command line in a new console. `{path}` placeholders are filled in by the app first.
#[cfg(windows)]
pub fn run_script(command: &str) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NEW_CONSOLE: u32 = 0x10;
    let command = command.trim();
    if command.is_empty() {
        return Err("The script is empty.".into());
    }
    std::process::Command::new("cmd.exe")
        .arg("/C")
        .arg(command)
        .creation_flags(CREATE_NEW_CONSOLE)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("Couldn't run the script: {error}"))
}

#[cfg(not(windows))]
mod fallback {
    const MESSAGE: &str = "ce-file-explorer only works on Windows.";
    pub fn open(_path: &str, _owner: Option<isize>) -> Result<(), String> {
        Err(MESSAGE.into())
    }
    pub fn eject(_path: &str) -> Result<(), String> {
        Err(MESSAGE.into())
    }
    pub fn open_with(_path: &str, _owner: Option<isize>) -> Result<(), String> {
        Err(MESSAGE.into())
    }
    pub fn run_file(
        _path: &str,
        _command: &str,
        _as_administrator: bool,
        _owner: Option<isize>,
    ) -> Result<(), String> {
        Err(MESSAGE.into())
    }
    pub fn open_terminal(_folder: &str) -> Result<(), String> {
        Err(MESSAGE.into())
    }
    pub fn reveal(_path: &str) -> Result<(), String> {
        Err(MESSAGE.into())
    }
    pub fn properties(_paths: &[String], _owner: Option<isize>) -> Result<(), String> {
        Err(MESSAGE.into())
    }
    pub fn context_menu(
        _folder: &str,
        _paths: &[String],
        _owner: isize,
    ) -> Result<super::MenuResult, String> {
        Err(MESSAGE.into())
    }
    pub fn run_program(_program: &str, _args: &[String]) -> Result<(), String> {
        Err(MESSAGE.into())
    }
    pub fn run_script(_command: &str) -> Result<(), String> {
        Err(MESSAGE.into())
    }
}

#[cfg(not(windows))]
pub use fallback::*;
