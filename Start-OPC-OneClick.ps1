param([int]$Port = 3188)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot

# ---------------------------------------------------------------------------
# 创擎 OPC OS · 一键启动器（面向最终用户）
# 做三件事：1) 准备便携版 Node  2) 准备 OpenCode  3) 调用原有启动器
# 所有运行时都装在项目本地 .runtime 目录，不写入系统、不需要管理员权限。
# ---------------------------------------------------------------------------

$NODE_VERSION = 'v24.23.0'
$OPENCODE_VERSION = '1.18.34'
$runtimeRoot = Join-Path $PSScriptRoot '.runtime'
$nodeHome = Join-Path $runtimeRoot 'node'
$nodeDir = Join-Path $nodeHome ("node-$NODE_VERSION-win-x64")
$nodeExe = Join-Path $nodeDir 'node.exe'
$npmCmd = Join-Path $nodeDir 'npm.cmd'
$toolsRoot = Join-Path $runtimeRoot 'tools'
$opencodeBin = Join-Path $toolsRoot 'node_modules\.bin'

function Step($text) { Write-Host "[创擎] $text" -ForegroundColor Cyan }
function Ok($text)   { Write-Host "  √ $text" -ForegroundColor Green }
function Info($text) { Write-Host "  - $text" -ForegroundColor Gray }
function Fail($text) { Write-Host "  × $text" -ForegroundColor Red; throw $text }

Write-Host ''
Write-Host '===== 创擎 OPC OS · 一键启动 =====' -ForegroundColor Cyan
Write-Host ''

# ---- 1. 便携版 Node -------------------------------------------------------
Step '正在检查 Node.js 运行环境...'
if (Test-Path -LiteralPath $nodeExe) {
    $ver = & $nodeExe -p 'process.versions.node'
    if ($ver) { Ok "已就绪：便携版 Node $ver" }
} else {
    Info '未检测到，正在下载 Node.js 24（约 30 MB，仅首次需要）...'
    New-Item -ItemType Directory -Force -Path $nodeHome | Out-Null
    $zipName = "node-$NODE_VERSION-win-x64.zip"
    $zipPath = Join-Path $nodeHome $zipName
    try {
        Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/$NODE_VERSION/SHASUMS256.txt" -OutFile (Join-Path $nodeHome 'SHASUMS256.txt') -TimeoutSec 60
        $sumLines = Get-Content -LiteralPath (Join-Path $nodeHome 'SHASUMS256.txt')
        $matchLine = $sumLines | Where-Object { $_ -like "*  $zipName" } | Select-Object -First 1
        if (!$matchLine) { Fail '无法获取官方校验值，请检查网络后重试。' }
        $expected = ($matchLine -split '\s+')[0].ToLower()
        Invoke-WebRequest -UseBasicParsing "https://nodejs.org/dist/$NODE_VERSION/$zipName" -OutFile $zipPath -TimeoutSec 300
        $actual = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLower()
        if ($actual -ne $expected) { Fail 'Node.js 下载校验失败，已终止以防运行被篡改的文件。' }
        Ok '下载完成，校验通过'
        Expand-Archive -LiteralPath $zipPath -DestinationPath $nodeHome -Force
        Remove-Item -LiteralPath $zipPath -Force
    } catch {
        Fail "Node.js 下载失败：$($_.Exception.Message)。请联网后重试，或手动安装 Node.js 24.11 以上版本。"
    }
    if (!(Test-Path -LiteralPath $nodeExe)) { Fail 'Node.js 解压后未找到 node.exe，请重试。' }
    Ok "Node.js 已安装到项目目录"
}

# 把便携 Node 放到 PATH 最前，后面的 pnpm / npm / 启动器都会用它
$env:Path = $nodeDir + [IO.Path]::PathSeparator + $env:Path

# ---- 2. OpenCode ----------------------------------------------------------
Step '正在检查 OpenCode（AI 员工的执行器）...'
$opencodeExe = Join-Path $opencodeBin 'opencode.cmd'
if (Test-Path -LiteralPath $opencodeExe) {
    Ok '已就绪：OpenCode（项目本地）'
} else {
    Info "未检测到，正在安装 OpenCode $OPENCODE_VERSION（约 1 分钟，仅首次）..."
    New-Item -ItemType Directory -Force -Path $toolsRoot | Out-Null
    try {
        & $npmCmd install --prefix $toolsRoot "opencode-ai@$OPENCODE_VERSION" --no-audit --no-fund --loglevel=error
        if ($LASTEXITCODE -ne 0) { throw "npm 退出码 $LASTEXITCODE" }
    } catch {
        Fail "OpenCode 安装失败：$($_.Exception.Message)。AI 员工功能需要它，请联网后重试。"
    }
    if (!(Test-Path -LiteralPath $opencodeExe)) { Fail '安装后未找到 opencode 命令，请重试。' }
    Ok "OpenCode $OPENCODE_VERSION 已安装到项目目录"
}
$env:Path = $opencodeBin + [IO.Path]::PathSeparator + $env:Path

# ---- 3. 调用原有启动器 ----------------------------------------------------
Write-Host ''
Step '正在启动创擎工作台...'
Write-Host "  服务地址：http://127.0.0.1:$Port" -ForegroundColor Gray
Write-Host ''

& (Join-Path $PSScriptRoot 'Start-OPC.ps1') -Port $Port
exit $LASTEXITCODE
