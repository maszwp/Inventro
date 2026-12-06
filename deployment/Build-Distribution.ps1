[CmdletBinding()]
param(
    # Keep the optional argument accepted by earlier Windows build commands.
    [Parameter(DontShow)][string]$SdkPackage,
    [string]$DeviceCache = (Join-Path ([IO.Path]::GetTempPath()) 'inventro-device-build'),
    [string]$Python = (Join-Path $env:LOCALAPPDATA 'Inventro\venv\Scripts\python.exe')
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$release = Join-Path $root 'release'
$installer = Join-Path $release 'Inventro-Setup.exe'
if (!(Test-Path -LiteralPath $Python -PathType Leaf)) {
    throw 'Set -Python to a Python 3 executable.'
}
$tempBase = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$work = [IO.Directory]::CreateDirectory((Join-Path $tempBase ('Inventro-Distribution-' + [guid]::NewGuid().ToString('N')))).FullName
try {
    $web = Join-Path $work 'web'
    $deviceWeb = Join-Path $work 'device-web'
    Push-Location (Join-Path $root 'frontend')
    try {
        & pnpm.cmd exec tsc --noEmit
        if ($LASTEXITCODE) { throw 'The TypeScript check failed.' }
        & pnpm.cmd exec vite build --mode distribution --outDir $web
        if ($LASTEXITCODE) { throw 'The installable web build failed.' }
        & pnpm.cmd exec vite build --mode device --outDir $deviceWeb
        if ($LASTEXITCODE) { throw 'The offline device build failed.' }
    } finally { Pop-Location }
    & $Python -B (Join-Path $root 'package-windows/offline/build.py') --output $installer
    if ($LASTEXITCODE) { throw 'The standalone Windows installer could not be built.' }
    & $Python -B (Join-Path $PSScriptRoot 'package_device.py') --web $deviceWeb --cache $DeviceCache --zip (Join-Path $release 'Inventro-Mobile.zip')
    if ($LASTEXITCODE) { throw 'The offline application could not be packaged.' }
    & $Python -B (Join-Path $PSScriptRoot 'package_host.py') --web $web --device $deviceWeb --installer $installer --output (Join-Path $release 'Inventro-Hostinger.zip')
    if ($LASTEXITCODE) { throw 'The Hostinger package could not be created.' }
} finally {
    $item = Get-Item -LiteralPath $work
    if ($item.Parent.FullName -eq $tempBase -and $item.Name -match '^Inventro-Distribution-[0-9a-f]{32}$' -and !($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $item.FullName -Recurse -Force
    }
}
Write-Output "Release files: $installer, $release\Inventro-Mobile.zip and $release\Inventro-Hostinger.zip"
