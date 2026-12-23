$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskAdb = Join-Path $taskRoot '.tools\platform-tools\adb.exe'
if (-not (Test-Path -LiteralPath $taskAdb)) { throw 'ADB is missing from .tools/platform-tools.' }
$taskDevices = & $taskAdb devices -l
$taskCandidates = @($taskDevices | Where-Object { $_ -match '^\S+\s+device\s+.*model:KFONWI(\s|$)' })
if ($taskCandidates.Count -eq 0) {
  if (Test-Path -LiteralPath (Join-Path $taskRoot '.runtime\wifi.json')) {
    $taskWifi = Get-Content -LiteralPath (Join-Path $taskRoot '.runtime\wifi.json') -Raw | ConvertFrom-Json
    Write-Output ('Wi-Fi is ready. Open the saved panel tab on Fire: http://' + $taskWifi.address + ':18480/')
  } else { Write-Output 'Fire is not authorized yet. Unlock Fire and allow USB debugging for this PC.' }
  return
}
if ($taskCandidates.Count -ne 1) { throw 'More than one matching Fire is connected. No device was changed.' }
$taskSerial = ($taskCandidates[0] -split '\s+')[0]
$taskModel = ((& $taskAdb -s $taskSerial shell getprop ro.product.model) -join '').Trim()
if ($taskModel -ne 'KFONWI') { throw 'Unexpected device model.' }
$taskReverse = & $taskAdb -s $taskSerial reverse --list
$taskMapping = @($taskReverse | Where-Object { $_ -match '\stcp:18480\s' })
if ($taskMapping.Count -gt 0 -and ($taskMapping -join '') -notmatch '\stcp:18480\s+tcp:18480\s*$') { throw 'The device port is already used by a different connection.' }
$taskWifiPath = Join-Path $taskRoot '.runtime\wifi.json'
if (Test-Path -LiteralPath $taskWifiPath) {
  $taskWifi = Get-Content -LiteralPath $taskWifiPath -Raw | ConvertFrom-Json
  $taskHealth = Invoke-RestMethod -Uri 'http://127.0.0.1:18480/health' -TimeoutSec 3
  if ($taskHealth.mode -ne 'wifi' -or $taskHealth.wifiAddress -ne $taskWifi.address -or $taskHealth.fireAddress -ne $taskWifi.fireAddress) { throw 'Restart the panel server to apply Wi-Fi settings.' }
  $taskActualAddress = (& $taskAdb -s $taskSerial shell ip -4 addr show wlan0) -join ' '
  if ($taskActualAddress -notmatch ('\binet ' + [regex]::Escape($taskWifi.fireAddress) + '/')) { throw 'Fire Wi-Fi address changed. Run scripts/configure-wifi.ps1, then restart the usual launcher.' }
  $taskSession = Invoke-RestMethod -Uri 'http://127.0.0.1:18480/api/session' -TimeoutSec 3
  $taskPairing = Invoke-RestMethod -Uri 'http://127.0.0.1:18480/api/pairing-code' -Method Post -Headers @{ Origin = 'http://127.0.0.1:18480'; 'X-Panel-Token' = $taskSession.csrf } -TimeoutSec 3
  $taskPairUrl = 'http://' + $taskWifi.address + ':18480/#pair=' + $taskPairing.code
  & $taskAdb -s $taskSerial shell am start -a android.intent.action.VIEW -d $taskPairUrl -p com.amazon.cloud9 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Could not send the Wi-Fi address to Silk.' }
  if ($taskMapping.Count -gt 0) {
    & $taskAdb -s $taskSerial reverse --remove tcp:18480 | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not remove the old USB connection.' }
  }
  Write-Output ('Wi-Fi address sent to Fire: http://' + $taskWifi.address + ':18480/ (USB forwarding removed)')
  return
}
if ($taskMapping.Count -eq 0) {
  & $taskAdb -s $taskSerial reverse --no-rebind tcp:18480 tcp:18480 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'USB forwarding failed.' }
}
$taskSilk = & $taskAdb -s $taskSerial shell pm path com.amazon.cloud9
if (($taskSilk -join '') -notmatch '^package:') { throw 'Silk browser was not found.' }
& $taskAdb -s $taskSerial shell am start -a android.intent.action.VIEW -d 'http://127.0.0.1:18480/' -p com.amazon.cloud9 | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not open the panel in Silk.' }
Write-Output 'Panel address sent to Silk on Fire: http://127.0.0.1:18480/'
