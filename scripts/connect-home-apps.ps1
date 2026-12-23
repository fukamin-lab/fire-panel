$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskAdb = Join-Path $taskRoot '.tools\platform-tools\adb.exe'
$taskDevices = @(& $taskAdb devices -l | Where-Object { $_ -match '^\S+\s+device\s+.*model:KFONWI(\s|$)' })
if ($taskDevices.Count -ne 1) { throw 'Expected one authorized Fire. No device was changed.' }
$taskSerial = ($taskDevices[0] -split '\s+')[0]
$taskPackage = @(& $taskAdb -s $taskSerial shell pm list packages local.fukamin.weatherdesk | Where-Object { $_ -eq 'package:local.fukamin.weatherdesk' })
if ($taskPackage.Count -ne 1) { throw 'Install the clock and weather home app first.' }
$taskInstalled = (& $taskAdb -s $taskSerial shell dumpsys package 'local.fukamin.weatherdesk') -join "`n"
$taskVersion = [regex]::Match($taskInstalled, 'versionCode=(\d+)').Groups[1].Value
if ($taskVersion -and [int]$taskVersion -ge 3) {
  Write-Output 'Clock and weather is standalone. PC registration is not needed; open the existing Fire home icon.'
  return
}
$taskWifi = Get-Content -LiteralPath (Join-Path $taskRoot '.runtime\wifi.json') -Raw | ConvertFrom-Json
$taskAddress = (& $taskAdb -s $taskSerial shell ip -4 addr show wlan0) -join ' '
if ($taskAddress -notmatch ('\binet ' + [regex]::Escape($taskWifi.fireAddress) + '/')) { throw 'The Fire Wi-Fi address no longer matches the registered device.' }
$taskHealth = Invoke-RestMethod -Uri 'http://127.0.0.1:18480/health' -TimeoutSec 3
if ($taskHealth.mode -ne 'wifi' -or $taskHealth.wifiAddress -ne $taskWifi.address -or $taskHealth.fireAddress -ne $taskWifi.fireAddress) { throw 'The existing panel server and Wi-Fi registration do not match.' }
$taskSession = Invoke-RestMethod -Uri 'http://127.0.0.1:18480/api/session' -TimeoutSec 3
$taskPairing = Invoke-RestMethod -Uri 'http://127.0.0.1:18480/api/pairing-code' -Method Post -Headers @{ Origin='http://127.0.0.1:18480'; 'X-Panel-Token'=$taskSession.csrf } -TimeoutSec 3
if ($taskPairing.code -notmatch '^[a-f0-9]{64}$') { throw 'Invalid one-use registration code.' }
$taskLaunch = @(& $taskAdb -s $taskSerial shell am start -n 'local.fukamin.weatherdesk/local.fukamin.firedesk.MainActivity' --es pair_code $taskPairing.code 2>&1)
if ($LASTEXITCODE -ne 0 -or ($taskLaunch -join '') -match 'Error:|Exception') { throw 'Could not deliver the one-use setup to the weather app.' }
$taskPairing = $null
$taskSession = $null
$taskLaunch = $null
Write-Output 'One-use setup delivered to the clock and weather app. Verify its screen before claiming connection.'
