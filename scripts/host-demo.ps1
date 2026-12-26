# Launch the PC-hosted demo and optionally supervise it while the machine is powered on.
[CmdletBinding()]
param([switch]$Watch)
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location -LiteralPath $project
$runtime = Join-Path $project '.runtime'
New-Item -Path $runtime -ItemType Directory -Force | Out-Null
function Get-PortableTool($name, $folder, $url, $exe) {
    $directory = Join-Path $runtime $folder
    $found = Get-ChildItem -LiteralPath $directory -Filter $exe -Recurse -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($found) { return $found.FullName }
    New-Item -Path $directory -ItemType Directory -Force | Out-Null
    $archive = Join-Path $runtime ($name + '.zip')
    & curl.exe -fSL --retry 2 $url -o $archive
    if ($LASTEXITCODE) { throw "Could not download $name" }
    Expand-Archive -LiteralPath $archive -DestinationPath $directory -Force
    $found = Get-ChildItem -LiteralPath $directory -Filter $exe -Recurse | Select-Object -First 1
    if (!$found) { throw "Missing $exe in $name download" }
    return $found.FullName
}
function Start-Local($label, $file, $arguments) {
    $process = Start-Process -FilePath $file -ArgumentList $arguments -WorkingDirectory $project -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $runtime "$label.out") -RedirectStandardError (Join-Path $runtime "$label.err")
    Set-Content -Path (Join-Path $runtime "$label.pid") -Value $process.Id
    return $process
}
function Test-Service($port) {
    $tcp = New-Object Net.Sockets.TcpClient
    try { $tcp.Connect('127.0.0.1', $port); return $true } catch { return $false } finally { $tcp.Dispose() }
}
$major = [int]((& node --version).TrimStart('v').Split('.')[0])
if ($major -lt 24) { throw 'Install Node.js 24 or newer first.' }
if (!(Test-Path 'node_modules/ws/package.json')) { & npm.cmd ci; if ($LASTEXITCODE) { throw 'npm ci failed' } }
$redis = Get-PortableTool 'Redis' 'redis' 'https://github.com/redis-windows/redis-windows/releases/download/8.12.2/Redis-8.12.2-Windows-x64-msys2.zip' 'redis-server.exe'
$proxy = Get-PortableTool 'Caddy' 'caddy' 'https://github.com/caddyserver/caddy/releases/download/v2.11.9/caddy_2.11.9_windows_amd64.zip' 'caddy.exe'
$llama = Get-PortableTool 'llama' 'llama' 'https://github.com/ggml-org/llama.cpp/releases/download/b13721/llama-b13721-bin-win-cpu-x64.zip' 'llama-server.exe'
$tunnel = Join-Path $runtime 'cloudflared.exe'
if (!(Test-Path -LiteralPath $tunnel)) {
    & curl.exe -fSL --retry 2 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe' -o $tunnel
    if ($LASTEXITCODE) { throw 'Tunnel download failed' }
}
$model = Join-Path $env:USERPROFILE '.ollama/models/blobs/sha256-c5396e06af294bd101b30dce59131a76d2b773e76950acc870eda801d3ab0515'
if (!(Test-Path -LiteralPath $model)) {
    $model = Join-Path $runtime 'qwen2.5-0.5b-instruct.gguf'
    if (!(Test-Path -LiteralPath $model)) {
        & curl.exe -fSL --retry 2 'https://huggingface.co/bartowski/Qwen2.5-0.5B-Instruct-GGUF/resolve/main/Qwen2.5-0.5B-Instruct-Q4_K_M.gguf' -o "$model.part"
        if ($LASTEXITCODE) { throw 'Model download failed' }
        Move-Item -LiteralPath "$model.part" -Destination $model
    }
}
$env:AI_BASE_URL = 'http://127.0.0.1:18282/v1'
$env:AI_MODEL = 'qwen2.5-0.5b-instruct'
$env:AI_GRAMMAR = '1'
$env:REDIS_URL = 'redis://127.0.0.1:16379'
$env:BIND_HOST = '127.0.0.1'
if ($Watch) {
    Add-Type -Name DemoPower -Namespace Krikbuzz -MemberDefinition '[System.Runtime.InteropServices.DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint flags);'
    # Request system availability during hosting. The display is free to turn off.
    [Krikbuzz.DemoPower]::SetThreadExecutionState([uint32]2147483649) | Out-Null
    Set-Content -Path (Join-Path $runtime 'watch.pid') -Value $PID
}
do {
    if (!(Test-Service 18282)) { Start-Local 'ai' $llama @('-m', ('"' + $model + '"'), '--port','18282','-c','4096','-np','2','-t','6','--host','127.0.0.1') | Out-Null }
    if (!(Test-Service 16379)) { Start-Local 'redis' $redis @('--bind','127.0.0.1','--port','16379','--save','""','--appendonly','no') | Out-Null }
    foreach ($portNumber in 3211,3212) {
        if (!(Test-Service $portNumber)) { $env:PORT = "$portNumber"; Start-Local "app$portNumber" (Get-Command node).Source @('--env-file-if-exists=.env','src/server.js') | Out-Null }
    }
    if (!(Test-Service 3210)) { Start-Local 'proxy' $proxy @('run','--config','Caddyfile','--adapter','caddyfile') | Out-Null }
    $running = Get-Process -Name 'cloudflared' -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $tunnel }
    if (!$running) { Start-Local 'tunnel' $tunnel @('tunnel','--protocol','http2','--url','http://127.0.0.1:3210','--no-autoupdate') | Out-Null; Start-Sleep -Seconds 6 }
    $link = Select-String -Path (Join-Path $runtime 'tunnel.err') -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' | Select-Object -Last 1
    if ($link) {
        $url = $link.Matches[0].Value
        $record = Join-Path $runtime 'public-url.txt'
        if (!(Test-Path $record) -or (Get-Content $record -Raw).Trim() -ne $url) { Set-Content $record $url }
        if (!$printed -or $printed -ne $url) { Write-Output "Public demo: $url"; $printed = $url }
    }
    if ($Watch) { Start-Sleep -Seconds 15 }
} while ($Watch)

