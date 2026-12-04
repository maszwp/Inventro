param([switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$uiPort = 5500
$uiUrl = "http://127.0.0.1:$uiPort/"
$appUrl = $uiUrl + 'frontend/dist/index.html'
$dist = Join-Path $PSScriptRoot 'dist'

function Test-Api {
    try {
        $health = Invoke-RestMethod 'http://127.0.0.1:5000/api/health' -TimeoutSec 2
        $catalogue = Invoke-RestMethod 'http://127.0.0.1:5000/api/products?page_size=1' -TimeoutSec 2
        return ($health.status -eq 'ok' -and $null -ne $catalogue.PSObject.Properties['products'])
    } catch { return $false }
}

function Test-AppPage([string]$url, [string]$html) {
    if ($html -notmatch 'id="root"') { return $false }
    foreach ($asset in $assets) {
        if ($asset -ne './store-home.webp' -and !$html.Contains($asset)) { return $false }
        $uri = [Uri]::new([Uri]$url, $asset)
        $file = Invoke-WebRequest -UseBasicParsing -Method Head -Uri $uri -TimeoutSec 2
        $type = [string]$file.Headers['Content-Type']
        if ($type -notmatch $assetTypes[[IO.Path]::GetExtension($asset)]) { return $false }
    }
    return $true
}

function Test-Ui {
    try {
        $index = Invoke-WebRequest -UseBasicParsing $appUrl -TimeoutSec 2
        if (!(Test-AppPage $appUrl $index.Content)) { return $false }
        $root = Invoke-WebRequest -UseBasicParsing $uiUrl -TimeoutSec 2
        if ($root.Content -match 'location\.replace\([''"]\./frontend/dist/index\.html') { return $true }
        return Test-AppPage $uiUrl $root.Content
    } catch { return $false }
}

function Assert-PortFree([int]$port) {
    $tcp = [Net.Sockets.TcpClient]::new()
    try { $tcp.Connect('127.0.0.1', $port) }
    catch [Net.Sockets.SocketException] { return }
    finally { $tcp.Dispose() }
    throw "Port $port is already in use, but its service did not pass the Inventro check. Check the process using this port."
}

function Wait-ServiceReady([string]$name, [Diagnostics.Process]$process, [scriptblock]$check) {
    $deadline = (Get-Date).AddSeconds(20)
    do {
        if (& $check) { return }
        if ($process.HasExited) { throw "$name exited before it became ready (exit code $($process.ExitCode))." }
        Start-Sleep -Milliseconds 350
    } while ((Get-Date) -lt $deadline)
    throw "$name did not become ready within 20 seconds."
}

$lock = [Threading.Mutex]::new($false, 'Local\Inventro-Start-5000-5500')
$locked = $false
try {
    try { $locked = $lock.WaitOne(60000) }
    catch [Threading.AbandonedMutexException] { $locked = $true }
    if (!$locked) { throw 'Another Inventro launcher is still starting the application.' }

    $build = Get-Content -LiteralPath (Join-Path $dist 'index.html') -Raw
    $assets = @([regex]::Matches($build, '(?:src|href)="(\./assets/[^"]+\.(?:js|css))"') | ForEach-Object { $_.Groups[1].Value })
    if (!($assets -like '*.js') -or !($assets -like '*.css')) { throw 'The dashboard build is missing JS or CSS references.' }
    $assets += './store-home.webp'
    $assetTypes = @{'.js' = '(java|ecma)script'; '.css' = 'text/css'; '.webp' = 'image/webp'}
    foreach ($asset in $assets) {
        if (!(Test-Path -LiteralPath (Join-Path $dist $asset) -PathType Leaf)) { throw "Missing dashboard build asset: $asset" }
    }

    if (!(Test-Api)) {
        Assert-PortFree 5000
        $python = Join-Path $env:LOCALAPPDATA 'Inventro\venv\Scripts\python.exe'
        if (!(Test-Path -LiteralPath $python -PathType Leaf)) { throw "Inventro's prepared Python runtime is missing: $python" }
        $script = Join-Path $PSScriptRoot 'start-api.ps1'
        $apiProcess = Start-Process powershell.exe -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$script`"" -WindowStyle Hidden -PassThru
        Wait-ServiceReady 'Inventro API' $apiProcess { Test-Api }
    }
    if (!(Test-Ui)) {
        Assert-PortFree $uiPort
        $node = (Get-Command node.exe -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1).Source
        if (!$node) { $node = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe' }
        $extensions = Join-Path $env:USERPROFILE '.vscode\extensions'
        $module = Get-ChildItem -LiteralPath $extensions -Directory -Filter 'ritwickdey.liveserver-*' -ErrorAction SilentlyContinue |
            Sort-Object LastWriteTime -Descending |
            ForEach-Object { Join-Path $_.FullName 'node_modules\live-server' } |
            Where-Object { Test-Path -LiteralPath (Join-Path $_ 'index.js') -PathType Leaf } |
            Select-Object -First 1
        if (!(Test-Path -LiteralPath $node -PathType Leaf)) { throw 'Node.js could not be found in PATH or the bundled runtime.' }
        if (!$module) { throw "The Live Server extension could not be found in $extensions." }
        $script = Join-Path $PSScriptRoot 'serve_ui.cjs'
        $uiProcess = Start-Process $node -ArgumentList "`"$script`" `"$module`" $uiPort" -WindowStyle Hidden -PassThru
        Wait-ServiceReady 'Inventro Live Server' $uiProcess { Test-Ui }
    }
    Write-Output "Inventro is ready at $uiUrl"
    if (!$NoBrowser) { Start-Process $uiUrl }
} finally {
    if ($locked) { $lock.ReleaseMutex() }
    $lock.Dispose()
}
