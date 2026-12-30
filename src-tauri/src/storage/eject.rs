//! Match drive letters to removable Plug and Play devices. A USB disk
//! can have a fixed drive type even when Windows supports safe removal.

use std::collections::HashMap;
use std::fs::OpenOptions;
use std::mem::size_of_val;
use std::os::windows::{fs::OpenOptionsExt, io::AsRawHandle};

use windows::Win32::Devices::DeviceAndDriverInstallation::*;
use windows::Win32::Devices::Properties::{
    DEVPKEY_Device_InstanceId, DEVPKEY_Device_Service, DEVPROP_TYPE_STRING, DEVPROPTYPE,
};
use windows::Win32::Foundation::HANDLE;
use windows::Win32::System::IO::DeviceIoControl;
use windows::Win32::System::Ioctl::{
    GUID_DEVINTERFACE_DISK, IOCTL_STORAGE_GET_DEVICE_NUMBER, STORAGE_DEVICE_NUMBER,
};
use windows::core::PCWSTR;

fn disk_number(path: &str) -> Option<u32> {
    let file = OpenOptions::new().access_mode(0).open(path).ok()?;
    let mut number = STORAGE_DEVICE_NUMBER::default();
    let mut bytes = 0;
    unsafe {
        DeviceIoControl(
            HANDLE(file.as_raw_handle()),
            IOCTL_STORAGE_GET_DEVICE_NUMBER,
            None,
            0,
            Some(std::ptr::from_mut(&mut number).cast()),
            size_of_val(&number) as u32,
            Some(&mut bytes),
            None,
        )
    }
    .ok()?;
    (bytes as usize == size_of_val(&number)).then_some(number.DeviceNumber)
}

fn removable(node: u32) -> bool {
    let mut status = CM_DEVNODE_STATUS_FLAGS::default();
    let mut problem = CM_PROB::default();
    (unsafe { CM_Get_DevNode_Status(&mut status, &mut problem, node, 0) } == CR_SUCCESS)
        && status.contains(DN_STARTED | DN_REMOVABLE)
}

fn removable_node(interface: PCWSTR) -> Option<u32> {
    let mut id = [0u16; MAX_DEVICE_ID_LEN as usize];
    let mut ty = DEVPROPTYPE::default();
    let mut size = size_of_val(&id) as u32;
    let mut disk = 0;
    unsafe {
        if CM_Get_Device_Interface_PropertyW(
            interface,
            &DEVPKEY_Device_InstanceId,
            &mut ty,
            Some(id.as_mut_ptr().cast()),
            &mut size,
            0,
        ) != CR_SUCCESS
            || ty != DEVPROP_TYPE_STRING
            || CM_Locate_DevNodeW(&mut disk, PCWSTR(id.as_ptr()), CM_LOCATE_DEVNODE_NORMAL)
                != CR_SUCCESS
        {
            return None;
        }
    }
    if removable(disk) {
        return Some(disk);
    }
    // Some USB storage drivers mark the bridge as removable. Only accept
    // a direct storage parent, never a hub or a shared host controller.
    let mut parent = 0;
    let mut service = [0u16; 64];
    size = size_of_val(&service) as u32;
    unsafe {
        if CM_Get_Parent(&mut parent, disk, 0) != CR_SUCCESS
            || !removable(parent)
            || CM_Get_DevNode_PropertyW(
                parent,
                &DEVPKEY_Device_Service,
                &mut ty,
                Some(service.as_mut_ptr().cast()),
                &mut size,
                0,
            ) != CR_SUCCESS
            || ty != DEVPROP_TYPE_STRING
        {
            return None;
        }
    }
    let service = super::from_wide(&service);
    (service.eq_ignore_ascii_case("USBSTOR") || service.eq_ignore_ascii_case("UASPStor"))
        .then_some(parent)
}

/// Enumerate once per drive snapshot. No device handles survive the probe.
pub(super) fn devices() -> HashMap<u32, u32> {
    let mut devices = HashMap::new();
    let flags = CM_GET_DEVICE_INTERFACE_LIST_PRESENT;
    let mut len = 0;
    let class = &GUID_DEVINTERFACE_DISK;
    unsafe {
        if CM_Get_Device_Interface_List_SizeW(&mut len, class, PCWSTR::null(), flags) != CR_SUCCESS
        {
            return devices;
        }
    }
    let mut paths = vec![0u16; len as usize];
    unsafe {
        if CM_Get_Device_Interface_ListW(class, PCWSTR::null(), &mut paths, flags) != CR_SUCCESS {
            return devices;
        }
    }
    for path in paths
        .split_inclusive(|&c| c == 0)
        .take_while(|s| s.len() > 1)
    {
        if let Some(node) = removable_node(PCWSTR(path.as_ptr()))
            && let Some(number) = disk_number(&super::from_wide(path))
        {
            devices.insert(number, node);
        }
    }
    devices
}

pub(super) fn device_for(letter: &str, devices: &HashMap<u32, u32>) -> Option<u32> {
    if devices.is_empty() {
        return None;
    }
    let number = disk_number(&format!(r"\\.\{letter}"))?;
    devices.get(&number).copied()
}

pub(crate) fn request(node: u32) -> Result<(), String> {
    let mut veto = PNP_VETO_TYPE::default();
    let mut reason = [0u16; 260];
    match unsafe { CM_Request_Device_EjectW(node, Some(&mut veto), Some(&mut reason), 0) } {
        CR_SUCCESS => Ok(()),
        CR_REMOVE_VETOED => Err(
            "Windows couldn't eject the drive. Close any files or apps using it and try again."
                .into(),
        ),
        CR_ACCESS_DENIED => Err("Windows denied permission to eject the drive.".into()),
        code => Err(format!(
            "Windows couldn't eject the drive (error {}).",
            code.0
        )),
    }
}
