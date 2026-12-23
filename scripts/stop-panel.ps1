$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskEntry = Join-Path $taskRoot 'server.mjs'
$taskStatePath = Join-Path $taskRoot '.runtime\server.json'
if (Test-Path -LiteralPath $taskStatePath) {
  $taskState = Get-Content -LiteralPath $taskStatePath -Raw | ConvertFrom-Json
  if ($taskState.app -ne 'fire-pc-panel' -or $taskState.root -ne $taskRoot) { throw 'Unexpected server state.' }
  $taskProcess = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + [int]$taskState.pid)
  if ($taskProcess) {
    if ($taskProcess.Name -ne 'node.exe' -or -not $taskProcess.CommandLine.Contains($taskEntry)) { throw 'Process identity changed; it was left untouched.' }
    Stop-Process -Id $taskProcess.ProcessId -ErrorAction Stop
  }
  Remove-Item -LiteralPath $taskStatePath -ErrorAction Stop
}
$taskAdb = Join-Path $taskRoot '.tools\platform-tools\adb.exe'
if (Test-Path -LiteralPath $taskAdb) {
  $taskDevices = & $taskAdb devices -l
  $taskCandidates = @($taskDevices | Where-Object { $_ -match '^\S+\s+device\s+.*model:KFONWI(\s|$)' })
  if ($taskCandidates.Count -eq 1) {
    $taskSerial = ($taskCandidates[0] -split '\s+')[0]
    $taskMapping = & $taskAdb -s $taskSerial reverse --list
    if (($taskMapping -join "`n") -match '\stcp:18480\s+tcp:18480(\s|$)') { & $taskAdb -s $taskSerial reverse --remove tcp:18480 }
  }
}
Write-Output 'PC panel stopped.'
