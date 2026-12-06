[CmdletBinding()]
param([string]$SdkPackage, [string]$OutputDir = (Join-Path $PSScriptRoot 'payload'))

$ErrorActionPreference = 'Stop'
$sdkVersion = '1.0.2903.40'
$sdkHash = 'EF128016DD1E51C59178C827ED5B8AA3322C57AFA8675D930F8109505542AD74'
$tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath())
$workDir = Join-Path $tempRoot ('InventroWinBuild-' + [Guid]::NewGuid().ToString('N'))
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $compiler -PathType Leaf)) { throw 'The Windows .NET Framework C# compiler is required.' }
[void][IO.Directory]::CreateDirectory($workDir)

try {
    if (!$SdkPackage) {
        $SdkPackage = Join-Path $tempRoot "inventro-webview2-sdk-$sdkVersion.nupkg"
        if (!(Test-Path -LiteralPath $SdkPackage -PathType Leaf)) {
            $download = Join-Path $workDir 'sdk.nupkg'
            [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
            $uri = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$sdkVersion/microsoft.web.webview2.$sdkVersion.nupkg"
            Invoke-WebRequest -UseBasicParsing -Uri $uri -OutFile $download
            if ((Get-FileHash -LiteralPath $download -Algorithm SHA256).Hash -ne $sdkHash) { throw 'WebView2 SDK package hash mismatch.' }
            $SdkPackage = $download
        }
    }
    if ((Get-FileHash -LiteralPath $SdkPackage -Algorithm SHA256).Hash -ne $sdkHash) { throw 'WebView2 SDK package hash mismatch.' }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $files = [ordered]@{
        'lib/net462/Microsoft.Web.WebView2.Core.dll' = 'Microsoft.Web.WebView2.Core.dll'
        'lib/net462/Microsoft.Web.WebView2.WinForms.dll' = 'Microsoft.Web.WebView2.WinForms.dll'
        'LICENSE.txt' = 'licenses/WebView2-LICENSE.txt'
        'NOTICE.txt' = 'licenses/WebView2-NOTICE.txt'
    }
    foreach ($arch in @('x86','x64','arm64')) {
        $loader = "runtimes/win-$arch/native/WebView2Loader.dll"
        $files[$loader] = $loader
    }
    $archive = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $SdkPackage).Path)
    try {
        foreach ($entryName in $files.Keys) {
            $destination = Join-Path $workDir $files[$entryName]
            [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination))
            $entry = $archive.GetEntry($entryName)
            if (!$entry) { throw "Missing SDK file $entryName" }
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $destination)
        }
    } finally { $archive.Dispose() }

    $exe = Join-Path $workDir 'Inventro.exe'
    $sources = 'App.cs','ServiceAddress.cs','StoreWindow.cs','DeviceFiles.cs' | ForEach-Object {Join-Path $PSScriptRoot $_}
    $argsCsc = @('/nologo','/target:winexe','/platform:anycpu','/optimize+','/utf8output','/codepage:65001',
        "/out:$exe", "/win32icon:$(Join-Path $PSScriptRoot 'Inventro.ico')", "/win32manifest:$(Join-Path $PSScriptRoot 'Inventro.manifest')",
        '/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',
        "/reference:$(Join-Path $workDir 'Microsoft.Web.WebView2.Core.dll')", "/reference:$(Join-Path $workDir 'Microsoft.Web.WebView2.WinForms.dll')")
    & $compiler @argsCsc @sources
    if ($LASTEXITCODE -ne 0) { throw "Compilation failed with exit code $LASTEXITCODE." }
    foreach ($file in @('Inventro.exe') + @($files.Values)) {
        $target = [IO.Path]::GetFullPath((Join-Path $OutputDir $file))
        [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
        [IO.File]::Copy((Join-Path $workDir $file), $target, $true)
    }
    Write-Output (Join-Path $OutputDir 'Inventro.exe')
} finally {
    $actual = [IO.Path]::GetFullPath($workDir)
    if ([IO.Path]::GetDirectoryName($actual).TrimEnd('\') -ieq $tempRoot.TrimEnd('\') -and
        [IO.Path]::GetFileName($actual) -match '^InventroWinBuild-[0-9a-f]{32}$' -and [IO.Directory]::Exists($actual)) {
        Remove-Item -LiteralPath $actual -Recurse -Force
    }
}
