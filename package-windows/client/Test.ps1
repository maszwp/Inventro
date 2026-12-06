[CmdletBinding()]
param([string]$PayloadDir = (Join-Path $PSScriptRoot 'payload'))

$ErrorActionPreference = 'Stop'
$exe = (Resolve-Path -LiteralPath (Join-Path $PayloadDir 'Inventro.exe')).Path
$valid = @('https://store.example.com', 'HTTPS://SHOP.EXAMPLE.COM:8443/path/',
    'https://8.8.8.8/', 'https://[2606:4700:4700::1111]/', 'https://www.bücher.de/')
$invalid = @('http://store.example.com', 'file:///C:/Windows', 'ftp://store.example.com',
    'https://user:pass@store.example.com', 'https://@store.example.com', 'https://store.example.com/?auth=abc',
    'https://store.example.com/#shop', 'https://local', 'https://localhost', 'https://host.local.',
    'https://office.internal', 'https://a.home.arpa', 'https://host.test', 'https://bad host.example.com',
    'https://127.0.0.1', 'https://2130706433', 'https://0177.0.0.1', 'https://10.0.0.1',
    'https://192.168.10.3:8080', 'https://172.18.0.1', 'https://169.254.169.254', 'https://100.64.0.2',
    'https://0.0.0.0', 'https://224.0.0.1', 'https://192.0.2.1', 'https://[::1]',
    'https://[::ffff:127.0.0.1]', 'https://[fd00::30]', 'https://[fe80::1]', 'https://[2001:db8::1]',
    'https://store.example.com:0', 'https://store.example.com\@bad.example.org')
foreach ($testUrl in ($valid + $invalid)) {
    $start = [Diagnostics.ProcessStartInfo]::new($exe, ('--validate-url "{0}"' -f $testUrl))
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $process = [Diagnostics.Process]::Start($start)
    try {
        if (!$process.WaitForExit(6000)) { throw 'Address validation did not complete.' }
        $expected = if ($valid -contains $testUrl) {0} else {2}
        if ($process.ExitCode -ne $expected) { throw "Address validation expected $expected but returned $($process.ExitCode) for $testUrl" }
    } finally { $process.Dispose() }
}

$sandbox = Join-Path ([IO.Path]::GetTempPath()) ('InventroConfigTest-' + [Guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($sandbox)
$config = [IO.Path]::Combine($sandbox, 'service-url.txt')
try {
    $assembly = [Reflection.Assembly]::LoadFrom($exe)
    $type = $assembly.GetType('Inventro.Windows.ServiceAddress', $true)
    $flags = [Reflection.BindingFlags]'Static,NonPublic'
    $reader = $type.GetMethod('Read', $flags)
    $writer = $type.GetMethod('Save', $flags)
    if ($null -ne $reader.Invoke($null, @($config))) { throw 'Expected no saved service.' }
    foreach ($address in @('https://store.example.com/', 'https://second.example.org/shop/')) {
        [void]$writer.Invoke($null, @($config,[uri]$address))
        if ($reader.Invoke($null,@($config)).AbsoluteUri -ne $address) { throw 'Saved endpoint roundtrip failed.' }
    }
    [IO.File]::WriteAllText($config,'http://127.0.0.1')
    if ($null -ne $reader.Invoke($null, @($config))) { throw 'Invalid stored endpoint accepted.' }
    foreach ($file in @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll',
        'runtimes/win-x86/native/WebView2Loader.dll','runtimes/win-x64/native/WebView2Loader.dll','runtimes/win-arm64/native/WebView2Loader.dll',
        'licenses/WebView2-LICENSE.txt','licenses/WebView2-NOTICE.txt')) {
        if (!(Test-Path -LiteralPath (Join-Path $PayloadDir $file) -PathType Leaf)) { throw "Missing $file" }
    }
    Write-Output ("PASS: {0} executable URL cases, isolated configuration create/update/reject, and the complete client payload." -f ($valid.Count+$invalid.Count))
} finally {
    if ([IO.File]::Exists($config)) { [IO.File]::Delete($config) }
    [IO.Directory]::Delete($sandbox)
}
