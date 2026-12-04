$ErrorActionPreference = 'Stop'
$runtime = Join-Path $env:LOCALAPPDATA 'Inventro'
Copy-Item -Path "$PSScriptRoot\..\backend\app" -Destination $runtime -Force -Recurse
Push-Location $runtime
try {
    & "$runtime\venv\Scripts\python.exe" -c "from app import create_app; from app.seed import seed; app=create_app(); seed(app.config['DATABASE']); app.run(host='127.0.0.1', port=5000)"
} finally { Pop-Location }

