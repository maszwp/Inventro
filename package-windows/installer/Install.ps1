param([string]$Archive, [switch]$Uninstall, [switch]$Silent, [string]$TestRoot)
$ErrorActionPreference = 'Stop'
$comparison = [StringComparison]::OrdinalIgnoreCase
$manifestName = '.inventro-files'
$engineName = 'Inventro.Setup.ps1'
$productMarker = 'Inventro Desktop package v1'
$registryPath = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\InventroDesktopClient'
$shellExe = Join-Path ([Environment]::GetFolderPath('System')) 'WindowsPowerShell\v1.0\powershell.exe'
$links = @('Inventro.lnk', 'Uninstall Inventro.lnk')
$work = $null
$mutex = $null
$locked = $false
$keepWork = $false
$exitCode = 0

function Assert-NoLink([string]$path) {
    while ($path) {
        $item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
        if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "A link or junction cannot be used as an installation path: $path"
        }
        $path = [IO.Path]::GetDirectoryName($path)
    }
}

function Resolve-PackageFile([string]$base, [string]$relative) {
    foreach ($part in $relative.Split([char[]]'\/')) {
        if (!$part -or $part.EndsWith('.') -or $part.EndsWith(' ') -or
            $part.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or
            $part -match '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(\.|$)') { throw "Invalid package path: $relative" }
    }
    $target = [IO.Path]::GetFullPath([IO.Path]::Combine($base, $relative))
    if (!$target.StartsWith($base + '\', $comparison)) { throw "Path outside the install directory: $relative" }
    return $target
}

function Make-Folder([string]$path) { [void][IO.Directory]::CreateDirectory($path) }

function Move-File([string]$from, [string]$to) {
    Make-Folder ([IO.Path]::GetDirectoryName($to))
    [IO.File]::Move($from, $to)
}

function Remove-Empty([string]$path) {
    if ([IO.Directory]::Exists($path) -and ![IO.Directory]::GetFileSystemEntries($path).Length) {
        [IO.Directory]::Delete($path)
    }
}

function Make-Shortcut([string]$path, [string]$target, [string]$arguments) {
    $shortcut = $shell.CreateShortcut($path)
    $shortcut.TargetPath = $target
    $shortcut.WorkingDirectory = $appDir
    $shortcut.IconLocation = $appExe + ',0'
    if ($arguments) { $shortcut.Arguments = $arguments }
    $shortcut.Save()
}

try {
    if ($TestRoot) {
        $tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\') + '\'
        $test = [IO.Path]::GetFullPath($TestRoot).TrimEnd('\')
        if (!$test.StartsWith($tempRoot, $comparison)) { throw '--test-root must be a subdirectory of TEMP.' }
        $appDir = Join-Path $test 'Programs\Inventro'
        $menu = Join-Path $test 'Start Menu\Inventro'
        $desktop = Join-Path $test 'Desktop'
    } else {
        $appDir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs\Inventro'
        $menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'Inventro'
        $desktop = [Environment]::GetFolderPath('DesktopDirectory')
    }
    $appExe = Join-Path $appDir 'Inventro.exe'
    $installedEngine = Join-Path $appDir $engineName
    $manifest = Join-Path $appDir $manifestName
    $uninstallArgs = '-NoLogo -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $installedEngine + '" -Uninstall'
    if ($TestRoot) { $uninstallArgs += ' -TestRoot "' + $test + '"' }
    if (!$Silent) {
        Add-Type -AssemblyName System.Windows.Forms
        $question = if ($Uninstall) { 'Uninstall Inventro? Your local store and orders will be kept.' }
                    else { "Install or update Inventro for your Windows account?`r`n`r`n$appDir" }
        if ([Windows.Forms.MessageBox]::Show($question, 'Inventro Setup', 'OKCancel', 'Question') -ne 'OK') { exit 2 }
    }
    $mutex = [Threading.Mutex]::new($false, 'Local\Inventro-Desktop-Setup-v1')
    try { $locked = $mutex.WaitOne(15000) } catch [Threading.AbandonedMutexException] { $locked = $true }
    if (!$locked) { throw 'Another Inventro installation is in progress.' }
    Assert-NoLink $appDir
    Assert-NoLink $menu
    Assert-NoLink $manifest
    $old = @()
    if ([IO.File]::Exists($manifest)) {
        $lines = [IO.File]::ReadAllLines($manifest)
        if (!$lines.Length -or $lines[0] -cne $productMarker) { throw 'The installation manifest is unrecognized.' }
        $old = @($lines | Select-Object -Skip 1) + @($manifestName)
    } elseif ($Uninstall) { exit 0 }

    $running = @(Get-Process -Name Inventro -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $appExe })
    if ($running.Count) { throw 'Close Inventro and try again.' }
    if (!$TestRoot -and (Test-Path -LiteralPath $registryPath)) {
        $registered = (Get-ItemProperty -LiteralPath $registryPath).InstallLocation
        if ($registered -ne $appDir) { throw 'A different installation already owns the Inventro uninstall entry.' }
    }
    $appParent = [IO.Path]::GetDirectoryName($appDir)
    Make-Folder $appParent
    $work = Join-Path $appParent ('.inventro-setup-' + [guid]::NewGuid().ToString('N'))
    $stage = Join-Path $work 'files'
    Make-Folder $stage
    $new = @()
    if (!$Uninstall) {
        if (!$Archive) { throw 'Run the Inventro setup executable to install or update.' }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip = [IO.Compression.ZipFile]::OpenRead($Archive)
        try {
            foreach ($entry in $zip.Entries) {
                if (!$entry.Name) { continue }
                $relative = $entry.FullName.Replace('/', '\')
                if ($relative -in @($manifestName, $engineName)) { throw "Reserved package path: $relative" }
                $staged = Resolve-PackageFile $stage $relative
                Make-Folder ([IO.Path]::GetDirectoryName($staged))
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $staged, $false)
                $new += $relative
            }
        } finally { $zip.Dispose() }
        if ($new -notcontains 'Inventro.exe') { throw 'The installer is missing Inventro.exe.' }
        [IO.File]::Copy($PSCommandPath, (Join-Path $stage $engineName))
        $new += $engineName
        [IO.File]::WriteAllLines((Join-Path $stage $manifestName), [string[]](@($productMarker) + $new))
        $new += $manifestName
    }

    $managed = @{}
    foreach ($name in $old) { $managed[(Resolve-PackageFile $appDir $name)] = $true }
    foreach ($name in $new) {
        $dest = Resolve-PackageFile $appDir $name
        Assert-NoLink $dest
        if ((Test-Path -LiteralPath $dest) -and !$managed.ContainsKey($dest)) { throw "An existing file would be overwritten: $dest" }
    }
    $shortcutStage = Join-Path $work 'shortcuts'
    $shell = New-Object -ComObject WScript.Shell
    $desktopLink = if ($desktop) { Join-Path $desktop 'Inventro.lnk' }
    if ($desktopLink -and (Test-Path -LiteralPath $desktopLink)) {
        $existing = $shell.CreateShortcut($desktopLink)
        if ($existing.TargetPath -eq $appExe -and !$existing.Arguments) { $managed[$desktopLink] = $true }
        else { $desktopLink = $null }
    }
    $legacy = Join-Path $menu 'Inventro Settings.lnk'
    if ($old.Count -and [IO.File]::Exists($legacy)) {
        $previousShortcut = $shell.CreateShortcut($legacy)
        if ($previousShortcut.TargetPath -eq $appExe -and $previousShortcut.Arguments -eq '--settings') {
            $managed[$legacy] = $true
        }
    }
    if (!$Uninstall) {
        Make-Folder $shortcutStage
        Make-Shortcut (Join-Path $shortcutStage $links[0]) $appExe ''
        Make-Shortcut (Join-Path $shortcutStage $links[1]) $shellExe $uninstallArgs
        if ($desktopLink) { Make-Shortcut (Join-Path $shortcutStage 'Desktop.lnk') $appExe '' }
    }
    foreach ($name in $links) {
        $dest = Join-Path $menu $name
        Assert-NoLink $dest
        if ($old.Count) { $managed[$dest] = $true }
        elseif (Test-Path -LiteralPath $dest) { throw "A Start menu shortcut with this name already exists: $dest" }
    }
    $saved = @{}
    $placed = [Collections.Generic.List[string]]::new()
    try {
        foreach ($dest in $managed.Keys) {
            Assert-NoLink $dest
            if ([IO.Directory]::Exists($dest)) { throw "A directory occupies a managed file path: $dest" }
            if ([IO.File]::Exists($dest)) {
                $backup = Join-Path $work ('saved-' + $saved.Count)
                Move-File $dest $backup
                $saved[$dest] = $backup
            }
        }
        foreach ($name in $new) {
            $dest = Resolve-PackageFile $appDir $name
            Move-File (Join-Path $stage $name) $dest
            $placed.Add($dest)
        }
        if (!$Uninstall) {
            foreach ($name in $links) {
                $dest = Join-Path $menu $name
                Move-File (Join-Path $shortcutStage $name) $dest
                $placed.Add($dest)
            }
            if ($desktopLink) {
                Move-File (Join-Path $shortcutStage 'Desktop.lnk') $desktopLink
                $placed.Add($desktopLink)
            }
            if (!$TestRoot) {
                $version = [Diagnostics.FileVersionInfo]::GetVersionInfo($appExe).FileVersion
                if (!$version) { $version = '1.0' }
                $reg = [Microsoft.Win32.Registry]::CurrentUser.CreateSubKey($registryPath.Substring(6))
                try {
                    $reg.SetValue('InstallLocation', $appDir)
                    $reg.SetValue('DisplayName', 'Inventro')
                    $reg.SetValue('DisplayVersion', $version)
                    $reg.SetValue('DisplayIcon', $appExe)
                    $reg.SetValue('UninstallString', '"' + $shellExe + '" ' + $uninstallArgs)
                    $reg.SetValue('QuietUninstallString', '"' + $shellExe + '" ' + $uninstallArgs + ' -Silent')
                    $reg.SetValue('NoModify', 1)
                    $reg.SetValue('NoRepair', 1)
                } finally { $reg.Dispose() }
            }
        } elseif (!$TestRoot -and (Test-Path -LiteralPath $registryPath)) {
            Remove-Item -LiteralPath $registryPath
        }
    } catch {
        $failure = $_
        try {
            foreach ($dest in $placed) { [IO.File]::Delete($dest) }
            foreach ($dest in $saved.Keys) { Move-File $saved[$dest] $dest }
        } catch { $keepWork = $true; throw "Unable to restore all files. Saved files remain at $work. $($_.Exception.Message)" }
        throw $failure
    }

    foreach ($name in $old) {
        $folder = [IO.Path]::GetDirectoryName((Resolve-PackageFile $appDir $name))
        while ($folder.StartsWith($appDir + '\', $comparison)) {
            Remove-Empty $folder
            $folder = [IO.Path]::GetDirectoryName($folder)
        }
    }
    if ($Uninstall) { Remove-Empty $appDir; Remove-Empty $menu }
    if (!$Silent) {
        $message = if ($Uninstall) { 'Inventro has been uninstalled.' } else { 'Inventro is ready. Open Inventro from the Start menu.' }
        [void][Windows.Forms.MessageBox]::Show($message, 'Inventro Setup', 'OK', 'Information')
    }
} catch {
    $exitCode = 1
    $detail = $_.Exception.Message
    if ($Silent) {
        [IO.File]::AppendAllText((Join-Path ([IO.Path]::GetTempPath()) 'Inventro-Setup.log'), [DateTime]::UtcNow.ToString('o') + ' ' + $detail + [Environment]::NewLine)
        [Console]::Error.WriteLine($detail)
    } else {
        Add-Type -AssemblyName System.Windows.Forms
        [void][Windows.Forms.MessageBox]::Show($detail, 'Inventro Setup', 'OK', 'Error')
    }
} finally {
    if ($work -and !$keepWork -and [IO.Directory]::Exists($work)) {
        $full = [IO.Path]::GetFullPath($work)
        if ([IO.Path]::GetDirectoryName($full) -eq $appParent -and [IO.Path]::GetFileName($full) -match '^\.inventro-setup-[a-f0-9]{32}$') {
            Remove-Item -LiteralPath $full -Recurse -Force
        }
    }
    if ($locked) { $mutex.ReleaseMutex() }
    if ($mutex) { $mutex.Dispose() }
}
exit $exitCode
