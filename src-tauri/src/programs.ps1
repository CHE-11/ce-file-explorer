$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$programs = [System.Collections.Generic.List[object]]::new()
$seen = [System.Collections.Generic.HashSet[string]]::new([System.StringComparer]::OrdinalIgnoreCase)
function Add-Program([string]$name, [string]$path) {
    $path = [Environment]::ExpandEnvironmentVariables($path.Trim().Trim('"'))
    if ([IO.Path]::GetExtension($path) -ine '.exe' -or !(Test-Path -LiteralPath $path -PathType Leaf)) { return }
    if ($name -match '(?i)\b(uninstall|uninstaller)\b' -or [IO.Path]::GetFileName($path) -match '^(?i:unins|uninstall)') { return }
    if ($seen.Add($path)) { $programs.Add([pscustomobject]@{ name = $name; path = $path }) }
}

# Resolve shortcuts without launching their targets. User entries take precedence.
$shell = New-Object -ComObject WScript.Shell
try {
    foreach ($folder in @([Environment]::GetFolderPath('Programs'), [Environment]::GetFolderPath('CommonPrograms'))) {
        if (!$folder) { continue }
        Get-ChildItem -LiteralPath $folder -Filter '*.lnk' -Recurse -File -ErrorAction SilentlyContinue | ForEach-Object {
            $shortcut = $null
            try {
                $shortcut = $shell.CreateShortcut($_.FullName)
                Add-Program $_.BaseName $shortcut.TargetPath
            } catch { } finally {
                if ($null -ne $shortcut) { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shortcut) }
            }
        }
    }
} finally { [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($shell) }

# Include registered desktop programs that do not have a Start menu shortcut.
foreach ($hive in @([Microsoft.Win32.RegistryHive]::CurrentUser, [Microsoft.Win32.RegistryHive]::LocalMachine)) {
    foreach ($view in @([Microsoft.Win32.RegistryView]::Registry64, [Microsoft.Win32.RegistryView]::Registry32)) {
        $base = $null
        $apps = $null
        try {
            $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey($hive, $view)
            $apps = $base.OpenSubKey('Software\Microsoft\Windows\CurrentVersion\App Paths')
            if ($null -eq $apps) { continue }
            foreach ($keyName in $apps.GetSubKeyNames()) {
                $key = $null
                try {
                    $key = $apps.OpenSubKey($keyName)
                    $path = [string]$key.GetValue('')
                    if (!$path) { continue }
                    $path = [Environment]::ExpandEnvironmentVariables($path.Trim().Trim('"'))
                    $name = [IO.Path]::GetFileNameWithoutExtension($path)
                    if (Test-Path -LiteralPath $path -PathType Leaf) {
                        $description = [Diagnostics.FileVersionInfo]::GetVersionInfo($path).FileDescription
                        if ($description) { $name = $description }
                    }
                    Add-Program $name $path
                } catch { } finally { if ($null -ne $key) { $key.Dispose() } }
            }
        } catch { } finally {
            if ($null -ne $apps) { $apps.Dispose() }
            if ($null -ne $base) { $base.Dispose() }
        }
    }
}
ConvertTo-Json -InputObject @($programs | Sort-Object name, path) -Compress
