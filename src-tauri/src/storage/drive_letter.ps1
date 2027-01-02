# Embedded in the elevated PowerShell command. Recheck the partition after UAC.
$ErrorActionPreference = 'Stop'
Import-Module ($PSHOME + '\Modules\Storage\Storage.psd1')
try {
    $partition = Get-Partition -DriveLetter $source
    if (@($partition).Count -ne 1 -or $partition.DriveLetter -ne $source) {
        exit 10
    }
    $volume = Get-Volume -Partition $partition
    if (@($volume).Count -ne 1 -or $volume.Path -ne $volumeId) {
        exit 10
    }
    if ($partition.IsBoot -ne $false -or $partition.IsSystem -ne $false) {
        exit 11
    }
    if ([Environment]::GetLogicalDrives() -contains ($target + ':\')) {
        exit 12
    }
} catch {
    exit 10
}
try {
    Set-Partition -InputObject $partition -NewDriveLetter $target -Confirm:$false
} catch {
    exit 13
}
exit 0
