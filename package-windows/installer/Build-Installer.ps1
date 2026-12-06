param(
    [Parameter(Mandatory)][string]$PayloadDir,
    [Parameter(Mandatory)][string]$OutputExe
)
$ErrorActionPreference = 'Stop'
$payload = (Get-Item -LiteralPath $PayloadDir).FullName.TrimEnd('\')
$output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputExe)
if (![IO.File]::Exists((Join-Path $payload 'Inventro.exe'))) { throw 'The payload must contain Inventro.exe.' }
if ([IO.Path]::GetExtension($output) -ne '.exe' -or $output.StartsWith($payload + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choose an output .exe outside the payload directory.'
}
foreach ($entry in @(Get-Item -LiteralPath $payload) + @(Get-ChildItem -LiteralPath $payload -Recurse -Force)) {
    if ($entry.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Payload links are unsupported: $($entry.FullName)" }
}
foreach ($reserved in @('Inventro.Setup.ps1', '.inventro-files')) {
    if (Test-Path -LiteralPath (Join-Path $payload $reserved)) { throw "Reserved installer path: $reserved" }
}
$compiler = @('Framework64', 'Framework') | ForEach-Object {
    Join-Path $env:WINDIR "Microsoft.NET\$_\v4.0.30319\csc.exe"
} | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (!$compiler) { throw 'The .NET Framework 4.x C# compiler is required to build the installer.' }
Add-Type -AssemblyName System.IO.Compression.FileSystem
$work = [IO.Directory]::CreateDirectory((Join-Path ([IO.Path]::GetTempPath()) ('Inventro-Build-' + [guid]::NewGuid().ToString('N')))).FullName
$zip = Join-Path $work 'payload.zip'
$built = Join-Path $work 'Setup.exe'
try {
    [IO.Compression.ZipFile]::CreateFromDirectory($payload, $zip, [IO.Compression.CompressionLevel]::Optimal, $false)
    $engine = Join-Path $PSScriptRoot 'Install.ps1'
    $source = Join-Path $PSScriptRoot 'Setup.cs'
    $icon = Join-Path $PSScriptRoot '..\client\Inventro.ico'
    $branding = @()
    if (Test-Path -LiteralPath $icon -PathType Leaf) { $branding = @("/win32icon:$icon") }
    & $compiler /nologo /target:winexe /platform:anycpu /optimize+ /r:System.Windows.Forms.dll /r:System.Drawing.dll @branding "/out:$built" "/resource:$engine,Install.ps1" "/resource:$zip,payload.zip" $source
    if ($LASTEXITCODE -ne 0) { throw "C# compilation failed ($LASTEXITCODE)." }
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($output))
    [IO.File]::Copy($built, $output, $true)
    Write-Output $output
} finally {
    [IO.File]::Delete($zip)
    [IO.File]::Delete($built)
    [IO.Directory]::Delete($work)
}
