@echo off
cd /d C:\Users\Lenovo\Documents\Codex\2026-11-25\referenced-chatgpt-conversation-this-is-an\outputs\opc-os
for /f "usebackq tokens=1,* delims==" %%a in ("deploy\.pubkeys") do set %%a=%%b
set "PAPERCLIP_HOME=%LOCALAPPDATA%\ChuangqingOPCPublic"
set "HOST=127.0.0.1"
set "PORT=3443"
set "DATABASE_URL=postgres://paperclip:paperclip@127.0.0.1:54332/paperclip"
set "PAPERCLIP_DEPLOYMENT_MODE=authenticated"
set "PAPERCLIP_DEPLOYMENT_EXPOSURE=private"
set "PAPERCLIP_PUBLIC_URL=https://stable-neither-mph-premises.trycloudflare.com"
set "PAPERCLIP_ALLOWED_HOSTNAMES=stable-neither-mph-premises.trycloudflare.com"
set "PAPERCLIP_MIGRATION_AUTO_APPLY=true"
set "SERVE_UI=true"
set "PAPERCLIP_TELEMETRY_DISABLED=1"
.runtime\node\node-v24.23.0-win-x64\node.exe server\node_modules\tsx\dist\cli.mjs server\src\index.ts >> "%LOCALAPPDATA%\ChuangqingOPCPublic\share-server.log" 2>&1
