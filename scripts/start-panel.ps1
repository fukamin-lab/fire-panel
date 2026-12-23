param([switch]$NoBrowser, [switch]$NoDevice)
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskEntry = Join-Path $taskRoot 'server.mjs'
$taskRuntime = Join-Path $taskRoot '.runtime'
$taskUrl = 'http://127.0.0.1:18480/'
$taskWifiPath = Join-Path $taskRuntime 'wifi.json'
# The same launcher refreshes changed DHCP addresses when Fire is USB-connected.
if (Test-Path -LiteralPath $taskWifiPath) {
  $taskAdb = Join-Path $taskRoot '.tools\platform-tools\adb.exe'
  if (Test-Path -LiteralPath $taskAdb) {
    $taskCandidates = @(& $taskAdb devices -l | Where-Object { $_ -match '^\S+\s+device\s+.*model:KFONWI(\s|$)' })
    if ($taskCandidates.Count -eq 1) { & (Join-Path $PSScriptRoot 'configure-wifi.ps1') }
  }
}
$taskListener = @(Get-NetTCPConnection -LocalPort 18480 -State Listen -ErrorAction SilentlyContinue)
if ($taskListener.Count -gt 0) {
  foreach ($taskListenerPid in @($taskListener.OwningProcess | Select-Object -Unique)) {
    $taskProcess = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $taskListenerPid)
    if ($taskProcess.Name -ne 'node.exe' -or -not $taskProcess.CommandLine.Contains($taskEntry)) { throw 'Port 18480 is used by another app. It was left untouched.' }
  }
  $taskHealth = Invoke-RestMethod -Uri ($taskUrl + 'health') -TimeoutSec 3
  if ($taskHealth.app -ne 'fire-pc-panel') { throw 'Unexpected service on port 18480.' }
  $taskNeedsRestart = $taskHealth.version -ne '0.3.0'
  if (Test-Path -LiteralPath $taskWifiPath) {
    $taskWifi = Get-Content -LiteralPath $taskWifiPath -Raw | ConvertFrom-Json
    $taskNeedsRestart = $taskNeedsRestart -or $taskHealth.mode -ne 'wifi' -or $taskHealth.wifiAddress -ne $taskWifi.address -or $taskHealth.fireAddress -ne $taskWifi.fireAddress
  }
  if ($taskNeedsRestart) {
    & (Join-Path $PSScriptRoot 'stop-panel.ps1')
    $taskListener = @()
  }
}
if ($taskListener.Count -eq 0) {
  New-Item -ItemType Directory -Path $taskRuntime -ErrorAction SilentlyContinue | Out-Null
  $taskNode = (Get-Command node.exe -ErrorAction Stop).Source
  $taskProcess = Start-Process -FilePath $taskNode -ArgumentList ('"' + $taskEntry + '"') -WorkingDirectory $taskRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $taskRuntime 'server.log') -RedirectStandardError (Join-Path $taskRuntime 'server-error.log')
  $taskReady = $false
  for ($taskAttempt = 0; $taskAttempt -lt 30; $taskAttempt++) {
    Start-Sleep -Milliseconds 200
    if ($taskProcess.HasExited) { throw 'Panel server exited. See .runtime/server-error.log.' }
    try { $taskHealth = Invoke-RestMethod -Uri ($taskUrl + 'health') -TimeoutSec 1; if ($taskHealth.app -eq 'fire-pc-panel' -and $taskHealth.pid -eq $taskProcess.Id) { $taskReady = $true; break } } catch {}
  }
  if (-not $taskReady) { throw 'Panel server did not become ready.' }
}
Write-Output ('PC panel is ready: ' + $taskUrl)
if (-not $NoDevice) { & (Join-Path $PSScriptRoot 'connect-fire.ps1') }
if (-not $NoBrowser) { Start-Process $taskUrl }
