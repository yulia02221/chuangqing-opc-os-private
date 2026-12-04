param([int]$Port = 3188, [switch]$Setup, [switch]$Dev)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$nodeCommand = Get-Command node.exe -ErrorAction SilentlyContinue
if ($nodeCommand) {
    $nodeExe = $nodeCommand.Source
} else {
    $runtime = Get-AppxPackage '*CodexPrimaryRuntime*' | Sort-Object Version -Descending | Select-Object -First 1
    if ($runtime) { $nodeExe = Join-Path $runtime.InstallLocation 'dependencies\node\bin\node.exe' }
}
if (!$nodeExe -or !(Test-Path -LiteralPath $nodeExe)) { throw 'Install Node.js 24.11 or newer and reopen this launcher.' }
$env:Path = (Split-Path $nodeExe) + ';' + $env:Path
& $nodeExe -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit(a>24||a===24&&b>=11?0:1)"
if ($LASTEXITCODE) { throw 'Node.js 24.11 or newer is required.' }

if ($Setup -or !(Test-Path -LiteralPath 'server/node_modules/tsx/dist/cli.mjs')) {
    $toolsDir = Join-Path $env:LOCALAPPDATA 'ChuangqingOPCTools\pnpm-9.15.4'
    $pnpmJs = Join-Path $toolsDir 'package\bin\pnpm.cjs'
    if (!(Test-Path -LiteralPath $pnpmJs)) {
        New-Item -ItemType Directory -Force -Path $toolsDir | Out-Null
        $archive = Join-Path $toolsDir 'pnpm.tgz'
        Invoke-WebRequest -UseBasicParsing 'https://registry.npmjs.org/pnpm/-/pnpm-9.15.4.tgz' -OutFile $archive
        if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne '9BEE59C7313A216722C079C1E22160DEA7F88DF4E0C3450B1D7B01B882336C6A') { throw 'pnpm download verification failed.' }
        & tar.exe -xf $archive -C $toolsDir
        if ($LASTEXITCODE) { throw 'Could not unpack pnpm.' }
    }
    $env:CI = 'true'
    $storeDir = Join-Path $env:LOCALAPPDATA 'opc-os-dev\deps'
    & $nodeExe $pnpmJs install --frozen-lockfile --virtual-store-dir $storeDir
    if ($LASTEXITCODE) { throw 'Dependency installation failed.' }
    & $nodeExe scripts/ensure-plugin-build-deps.mjs
    if ($LASTEXITCODE) { throw 'Paperclip plugin dependencies failed to build.' }
    & $nodeExe node_modules/typescript/bin/tsc -p packages/db/tsconfig.json
    if ($LASTEXITCODE) { throw 'Database package failed to build.' }
}
if (!$env:PAPERCLIP_HOME) { $env:PAPERCLIP_HOME = Join-Path $env:LOCALAPPDATA 'ChuangqingOPCOS' }
$env:HOST = '127.0.0.1'
$env:PORT = "$Port"
$env:PAPERCLIP_DEPLOYMENT_MODE = 'local_trusted'
$env:PAPERCLIP_MIGRATION_AUTO_APPLY = 'true'
$env:SERVE_UI = 'true'
$env:PAPERCLIP_TELEMETRY_DISABLED = '1'
$env:PAPERCLIP_UI_DEV_MIDDLEWARE = if ($Dev -or !(Test-Path -LiteralPath 'ui/dist/index.html')) {'true'} else {'false'}
$url = "http://127.0.0.1:$Port"

# Translate fresh public radar feeds when the local model is installed.
$radarZhHome = Join-Path $env:LOCALAPPDATA 'ChuangqingOPCTools/RadarTranslation'
$radarZhPython = Join-Path $radarZhHome '.venv/Scripts/python.exe'
$radarZhScript = Join-Path $PSScriptRoot 'scripts/opc/translate-radar.py'
if ((Test-Path -LiteralPath $radarZhPython) -and !(Get-NetTCPConnection -LocalPort 3196 -State Listen -ErrorAction SilentlyContinue)) {
    Start-Process -FilePath $radarZhPython -ArgumentList @('"' + $radarZhScript + '"', '"' + $radarZhHome + '"') -WorkingDirectory $radarZhHome -WindowStyle Hidden
}

# Start the bundled local connection only when this instance selects it.
$trendDirectory = Join-Path $env:LOCALAPPDATA 'ChuangqingOPCTools/TrendRadar'
$trendPython = Join-Path $trendDirectory '.venv/Scripts/python.exe'
$instanceId = if ($env:PAPERCLIP_INSTANCE_ID) { $env:PAPERCLIP_INSTANCE_ID } else { 'default' }
$growthConnections = if ($env:OPC_GROWTH_CONFIG) { $env:OPC_GROWTH_CONFIG } else {
    Join-Path $env:PAPERCLIP_HOME "instances/$instanceId/growth-connections.json"
}
$independentCanvas = Join-Path (Split-Path $PSScriptRoot) 'infinite-canvas/Start-InfiniteCanvas.ps1'
if ((Test-Path -LiteralPath $independentCanvas) -and (Test-Path -LiteralPath $growthConnections)) {
    try {
        $canvasSettings = Get-Content -LiteralPath $growthConnections -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($canvasSettings.PSObject.Properties.Value | Where-Object { $_.infiniteCanvas.url -eq 'http://127.0.0.1:3197/canvas' }) {
            Start-Process -FilePath (Get-Process -Id $PID).Path -ArgumentList @('-NoProfile','-File',('"' + $independentCanvas + '"')) -WindowStyle Hidden
        }
    } catch {
        Write-Warning '无法启动本机无限画布，请查看内容创作接入设置。'
    }
}
if ((Test-Path -LiteralPath $trendPython) -and (Test-Path -LiteralPath $growthConnections)) {
    try {
        $growthSettings = Get-Content -LiteralPath $growthConnections -Raw -Encoding UTF8 | ConvertFrom-Json
        $localTrend = $growthSettings.PSObject.Properties.Value | Where-Object { $_.trendRadar.url -eq 'http://127.0.0.1:3333/mcp' }
        if ($localTrend -and !(Get-NetTCPConnection -LocalPort 3333 -State Listen -ErrorAction SilentlyContinue)) {
            Start-Process -FilePath $trendPython -ArgumentList @('-X','utf8','-m','mcp_server.server','--transport','http','--host','127.0.0.1','--port','3333') -WorkingDirectory $trendDirectory -WindowStyle Hidden -RedirectStandardOutput (Join-Path $trendDirectory 'opc-mcp.log') -RedirectStandardError (Join-Path $trendDirectory 'opc-mcp-error.log')
        }
    } catch {
        Write-Warning '无法启动本机热点服务，可以在营销增长页查看连接状态。'
    }
}

try {
    $health = Invoke-RestMethod "$url/api/health" -TimeoutSec 2
} catch { $health = $null }
if ($health.status -eq 'ok') {
    Write-Host "A Paperclip server is already responding at $url"
    Start-Process $url
    exit 0
}
$nextUiIndex = Join-Path $PSScriptRoot 'ui/dist/index.html.next'
if (!$Dev -and (Test-Path -LiteralPath $nextUiIndex)) {
    $uiIndex = Join-Path $PSScriptRoot 'ui/dist/index.html'
    if (Test-Path -LiteralPath $uiIndex) {
        [IO.File]::Replace($nextUiIndex, $uiIndex, [NullString]::Value)
    } else {
        [IO.File]::Move($nextUiIndex, $uiIndex)
    }
    $env:PAPERCLIP_UI_DEV_MIDDLEWARE = 'false'
}
$opportunityCollector = Join-Path $PSScriptRoot 'scripts/opc/collect-opportunity-sources.py'
if ($localTrend -and (Test-Path -LiteralPath $opportunityCollector)) {
    try {
        $env:OPC_TRENDRADAR_DIR = $trendDirectory
        if (!$env:OPC_OPPORTUNITY_COLLECTOR_TOKEN) {
            $env:OPC_OPPORTUNITY_COLLECTOR_TOKEN = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
        }
        $collectorPython = $trendPython
        $previousModulePath = $env:PYTHONPATH
        try {
            $venvHome = Select-String -LiteralPath (Join-Path $trendDirectory '.venv/pyvenv.cfg') -Pattern '^home\s*=\s*(.+)$' | Select-Object -First 1
            if ($venvHome) {
                $basePython = Join-Path $venvHome.Matches[0].Groups[1].Value 'python.exe'
                if (Test-Path -LiteralPath $basePython) {
                    $collectorPython = $basePython
                    $env:PYTHONPATH = (Join-Path $trendDirectory '.venv/Lib/site-packages') + [IO.Path]::PathSeparator + $trendDirectory
                }
            }
            $collectorArguments = @('-X','utf8',('"' + $opportunityCollector + '"'),'--base-url',$url,'--interval-minutes','120','--owner-pid',"$PID")
            $logDirectory = Join-Path $env:PAPERCLIP_HOME "instances/$instanceId/logs"
            New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
            $collectorLog = 'opportunity-collector-' + [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
            Start-Process -FilePath $collectorPython -ArgumentList $collectorArguments -WorkingDirectory $trendDirectory -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logDirectory ($collectorLog+'.log')) -RedirectStandardError (Join-Path $logDirectory ($collectorLog+'.error.log'))
        } finally {
            $env:PYTHONPATH = $previousModulePath
        }
    } catch {
        Write-Warning '定时商机采集未启动，可在商机发现查看来源状态。'
    }
}
Write-Host "Open $url in your browser after the server is ready. Press Ctrl+C to stop."
& $nodeExe server/node_modules/tsx/dist/cli.mjs scripts/opc-instance-credentials.ts
if ($LASTEXITCODE) { throw 'Could not prepare the local instance signing keys.' }
& $nodeExe server/node_modules/tsx/dist/cli.mjs server/src/index.ts
exit $LASTEXITCODE
