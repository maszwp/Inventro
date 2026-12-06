[CmdletBinding()]
param(
    [string]$MobileZip = (Join-Path $PSScriptRoot '..\release\Inventro-Mobile.zip'),
    [string]$Output = (Join-Path $PSScriptRoot '..\release\Inventro-Android.apk'),
    [string]$JavaHome = $env:JAVA_HOME,
    [string]$BuildTools = (Join-Path "$env:ANDROID_HOME" 'build-tools\35.0.0'),
    [string]$AndroidJar = (Join-Path "$env:ANDROID_HOME" 'platforms\android-35\android.jar'),
    [string]$EcjJar,
    [string]$SigningDir = (Join-Path $env:LOCALAPPDATA 'Inventro\AndroidSigning')
)
$ErrorActionPreference = 'Stop'
function Checked([string]$program, [string[]]$arguments) {
    & $program @arguments
    if ($LASTEXITCODE) { throw "$([IO.Path]::GetFileName($program)) failed ($LASTEXITCODE)." }
}
$java = Join-Path $JavaHome 'bin\java.exe'
$keyTool = Join-Path $JavaHome 'bin\keytool.exe'
$signer = Join-Path $BuildTools 'lib\apksigner.jar'
$aapt = Join-Path $BuildTools 'aapt2.exe'
$align = Join-Path $BuildTools 'zipalign.exe'
foreach ($required in @($MobileZip,$java,$keyTool,$AndroidJar,$signer,$aapt,$align)) {
    if (!(Test-Path -LiteralPath $required -PathType Leaf)) { throw "Missing $required" }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$work = [IO.Directory]::CreateDirectory((Join-Path $root ('InventroAndroid-'+[guid]::NewGuid().ToString('N')))).FullName
$signLock = $null
$previousPassword = $env:INVENTRO_DEMO_SIGN_PASSWORD
try {
    $assets = [IO.Directory]::CreateDirectory((Join-Path $work 'assets')).FullName
    $web = Join-Path $assets 'www'
    [IO.Compression.ZipFile]::ExtractToDirectory((Resolve-Path -LiteralPath $MobileZip).Path,$web)
    $entry = Join-Path $web 'index.html'
    $html = [IO.File]::ReadAllText($entry).Replace('<head>','<head><meta name="inventro-native" content="android">')
    [IO.File]::WriteAllText($entry,$html,[Text.UTF8Encoding]::new($false))
    $res = Join-Path $work 'res'
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'res') -Destination $res -Recurse
    $icons = [IO.Directory]::CreateDirectory((Join-Path $res 'drawable-nodpi')).FullName
    Copy-Item -LiteralPath (Join-Path $web 'icons\icon-192.png') -Destination (Join-Path $icons 'inventro.png')
    $compiled = Join-Path $work 'res.zip'
    $unsigned = Join-Path $work 'resources.apk'
    Checked $aapt @('compile','--dir',$res,'-o',$compiled)
    Checked $aapt @('link','-o',$unsigned,'-I',$AndroidJar,'--manifest',(Join-Path $PSScriptRoot 'AndroidManifest.xml'),'-A',$assets,$compiled)
    $classes = [IO.Directory]::CreateDirectory((Join-Path $work 'classes')).FullName
    $sources = @(Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot 'src') -Filter '*.java' -Recurse | ForEach-Object FullName)
    $bootstrap = $AndroidJar + [IO.Path]::PathSeparator + (Join-Path $BuildTools 'core-lambda-stubs.jar')
    $argsJava = @('-encoding','UTF-8','-source','8','-target','8','-bootclasspath',$bootstrap,'-d',$classes) + $sources
    if ($EcjJar) { Checked $java (@('-jar',$EcjJar,'-proc:none')+$argsJava) }
    else { Checked (Join-Path $JavaHome 'bin\javac.exe') $argsJava }
    $classesJar = Join-Path $work 'classes.jar'
    [IO.Compression.ZipFile]::CreateFromDirectory($classes,$classesJar)
    $dex = [IO.Directory]::CreateDirectory((Join-Path $work 'dex')).FullName
    Checked $java @('-cp',(Join-Path $BuildTools 'lib\d8.jar'),'com.android.tools.r8.D8','--min-api','26','--lib',$AndroidJar,'--output',$dex,$classesJar)
    $package = [IO.Compression.ZipFile]::Open($unsigned,[IO.Compression.ZipArchiveMode]::Update)
    try { [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($package,(Join-Path $dex 'classes.dex'),'classes.dex') }
    finally { $package.Dispose() }
    $aligned = Join-Path $work 'aligned.apk'
    Checked $align @('-f','4',$unsigned,$aligned)

    [void][IO.Directory]::CreateDirectory($SigningDir)
    $signLock = [IO.File]::Open((Join-Path $SigningDir 'build.lock'),'OpenOrCreate','ReadWrite','None')
    $key = Join-Path $SigningDir 'inventro-demo.p12'
    $secret = Join-Path $SigningDir 'password.dpapi'
    if (!(Test-Path -LiteralPath $key) -and !(Test-Path -LiteralPath $secret)) {
        $bytes = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
        $env:INVENTRO_DEMO_SIGN_PASSWORD = [Convert]::ToBase64String($bytes)
        $keyTemp = Join-Path $work 'new-key.p12'
        Checked $keyTool @('-genkeypair','-keystore',$keyTemp,'-storetype','PKCS12','-alias','inventro-demo','-keyalg','RSA','-keysize','3072','-validity','7300','-dname','CN=Inventro University Demo','-storepass:env','INVENTRO_DEMO_SIGN_PASSWORD')
        $encrypted = ConvertFrom-SecureString (ConvertTo-SecureString $env:INVENTRO_DEMO_SIGN_PASSWORD -AsPlainText -Force)
        [IO.File]::WriteAllText($secret,$encrypted)
        [IO.File]::Copy($keyTemp,$key,$false)
    } else {
        if (!(Test-Path -LiteralPath $key) -or !(Test-Path -LiteralPath $secret)) { throw 'Restore the matching demo signing key and password before rebuilding.' }
        $secure = ConvertTo-SecureString ([IO.File]::ReadAllText($secret))
        $env:INVENTRO_DEMO_SIGN_PASSWORD = [Net.NetworkCredential]::new('demo',$secure).Password
    }
    $signed = Join-Path $work 'Inventro.apk'
    Checked $java @('-jar',$signer,'sign','--ks',$key,'--ks-key-alias','inventro-demo','--ks-pass','env:INVENTRO_DEMO_SIGN_PASSWORD','--v4-signing-enabled','false','--out',$signed,$aligned)
    Checked $java @('-jar',$signer,'verify','--verbose','--print-certs',$signed)
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($Output)))
    [IO.File]::Copy($signed,[IO.Path]::GetFullPath($Output),$true)
    Write-Output $Output
} finally {
    $env:INVENTRO_DEMO_SIGN_PASSWORD=$previousPassword
    if ($signLock) { $signLock.Dispose() }
    $item=Get-Item -LiteralPath $work
    if ($item.Parent.FullName -eq $root -and $item.Name -match '^InventroAndroid-[0-9a-f]{32}$' -and !($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $item.FullName -Recurse -Force
    }
}
