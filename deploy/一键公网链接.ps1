param([int]$Port = 3443)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$projectRoot = Split-Path $PSScriptRoot -Parent

# ---------------------------------------------------------------------------
# 创擎 OPC OS · 一键公网链接
# 启动 authenticated 模式的服务 + Cloudflare 临时隧道，输出一个可发给别人的 https 链接。
# 别人打开链接 → 注册账号 → 建公司 → 填自己的模型 Key → 使用。
# 注意：临时隧道域名每次重启都会变，需要把新链接重新发给别人。
# 默认端口 3443：3188 已被本地日常实例（Start-OPC.ps1）占用，公网分享实例用 3443 避开。
# ---------------------------------------------------------------------------

function Step($t) { Write-Host "[创擎] $t" -ForegroundColor Cyan }
function Ok($t)   { Write-Host "  √ $t" -ForegroundColor Green }
function Info($t) { Write-Host "  - $t" -ForegroundColor Gray }
function Fail($t) { Write-Host "  × $t" -ForegroundColor Red; throw $t }

$cloudflared = Join-Path $PSScriptRoot 'cloudflared.exe'
if (!(Test-Path -LiteralPath $cloudflared)) { Fail '缺少 cloudflared.exe，请把它放在 deploy 目录。' }

# 读取密钥
$keyFile = Join-Path $PSScriptRoot '.pubkeys'
if (!(Test-Path -LiteralPath $keyFile)) { Fail '缺少 .pubkeys，请先运行密钥生成。' }
$keys = @{}
Get-Content -LiteralPath $keyFile | ForEach-Object {
    if ($_ -match '^([^=]+)=(.*)$') { $keys[$Matches[1]] = $Matches[2] }
}

# 便携 Node（复用一键启动器准备的运行时）
$nodeDir = Join-Path $projectRoot '.runtime\node\node-v24.23.0-win-x64'
$nodeExe = Join-Path $nodeDir 'node.exe'
if (!(Test-Path -LiteralPath $nodeExe)) {
    $sysNode = Get-Command node.exe -ErrorAction SilentlyContinue
    if ($sysNode) { $nodeExe = $sysNode.Source } else { Fail '未找到 Node.js，请先运行「一键启动-创擎OPC.cmd」完成环境准备。' }
}

# ---- 1. 先拿隧道域名 ------------------------------------------------------
Step '正在申请 Cloudflare 临时隧道域名...'
$logFile = Join-Path $env:TEMP 'opc-tunnel.log'
"" | Set-Content -LiteralPath $logFile -Encoding UTF8
# Windows 环境变量大小写不敏感，HTTPS_PROXY/https_proxy 同时存在会让 Start-Process 报错。
# 清掉小写重复项，只保留大写形式，子进程继承的唯一环境就不会冲突。
foreach ($k in @('https_proxy','http_proxy','all_proxy')) {
    [Environment]::SetEnvironmentVariable($k, $null, 'Process')
}
$errLog = Join-Path $env:TEMP 'opc-tunnel.err.log'
Remove-Item -LiteralPath $errLog -Force -ErrorAction SilentlyContinue
$tunnel = Start-Process -FilePath $cloudflared -ArgumentList @('tunnel','--url',"http://127.0.0.1:$Port") -PassThru -WindowStyle Hidden -RedirectStandardOutput $logFile -RedirectStandardError $errLog

$tunnelUrl = $null
for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 800
    $content = ''
    foreach ($f in @($errLog, $logFile)) {
        if (Test-Path -LiteralPath $f) {
            $c = Get-Content -LiteralPath $f -Raw -ErrorAction SilentlyContinue
            if ($c) { $content += $c }
        }
    }
    if ($content) {
        $m = [regex]::Match($content, 'https://[a-z0-9-]+\.trycloudflare\.com')
        if ($m.Success) { $tunnelUrl = $m.Value; break }
    }
}
if (!$tunnelUrl) {
    Stop-Process -Id $tunnel.Id -Force -ErrorAction SilentlyContinue
    $allLog = ''
    foreach ($f in @($errLog, $logFile)) { if (Test-Path -LiteralPath $f) { $allLog += (Get-Content -LiteralPath $f -Raw -ErrorAction SilentlyContinue) } }
    if ($allLog -match '429|rate limit|too many') {
        Fail 'Cloudflare 临时隧道申请过于频繁被限流（429）。请等待 30 分钟到几小时后再试，或改用固定域名方案。'
    }
    Fail '未能获取隧道域名，请检查网络后重试。'
}
Ok "隧道域名：$tunnelUrl"
$tunnelHost = ([Uri]$tunnelUrl).Host

# ---- 2. 启动认证模式服务 --------------------------------------------------
Step '正在启动认证模式工作台...'
$env:Path = (Split-Path $nodeExe) + [IO.Path]::PathSeparator + $env:Path
$env:PAPERCLIP_HOME = Join-Path $env:LOCALAPPDATA 'ChuangqingOPCPublic'
$env:HOST = '127.0.0.1'
$env:PORT = "$Port"
# 用 authenticated + private：它有完整登录认证，但不强制外部数据库（可用内置 PostgreSQL），
# 也允许通过 allowedHostnames 白名单接受隧道域名。public 模式虽更严格，但强制要求
# DATABASE_URL，没有外部数据库时无法启动，不适合临时隧道验证场景。
$env:PAPERCLIP_DEPLOYMENT_MODE = 'authenticated'
$env:PAPERCLIP_DEPLOYMENT_EXPOSURE = 'private'
$env:PAPERCLIP_PUBLIC_URL = $tunnelUrl
$env:PAPERCLIP_ALLOWED_HOSTNAMES = $tunnelHost
$env:BETTER_AUTH_SECRET = $keys['BETTER_AUTH_SECRET']
$env:PAPERCLIP_TOOL_ACTION_SIGNING_SECRET = $keys['TOOL_SIGNING_SECRET']
$env:PAPERCLIP_MIGRATION_AUTO_APPLY = 'true'
$env:SERVE_UI = 'true'
$env:PAPERCLIP_TELEMETRY_DISABLED = '1'

Set-Location -LiteralPath $projectRoot
Write-Host ''
Write-Host '============================================================' -ForegroundColor Green
Write-Host "  发给别人的链接：$tunnelUrl" -ForegroundColor Green
Write-Host '  别人打开后：注册账号 → 建公司 → 配自己的模型 Key → 使用' -ForegroundColor Green
Write-Host '============================================================' -ForegroundColor Green
Write-Host ''
Write-Host '服务与隧道正在运行，关闭此窗口即停止。' -ForegroundColor Gray

try {
    & $nodeExe server/node_modules/tsx/dist/cli.mjs scripts/opc-instance-credentials.ts
    & $nodeExe server/node_modules/tsx/dist/cli.mjs server/src/index.ts
} finally {
    Stop-Process -Id $tunnel.Id -Force -ErrorAction SilentlyContinue
}
