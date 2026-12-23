$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskAdb = Join-Path $taskRoot '.tools\platform-tools\adb.exe'
$taskCandidates = @(& $taskAdb devices -l | Where-Object { $_ -match '^\S+\s+device\s+.*model:KFONWI(\s|$)' })
if ($taskCandidates.Count -ne 1) { throw 'Connect one unlocked Fire by USB to set up Wi-Fi.' }
$taskSerial = ($taskCandidates[0] -split '\s+')[0]
$taskNetwork = (& $taskAdb -s $taskSerial shell ip -4 addr show wlan0) -join ' '
if ($taskNetwork -notmatch '\binet (\d+\.\d+\.\d+\.\d+)/(\d+)\b') { throw 'Fire is not connected to Wi-Fi.' }
$taskFireAddress = $Matches[1]
function Get-SubnetNumber([string]$Address, [int]$Prefix) {
  $taskNumber = [double]0
  foreach ($taskPart in $Address.Split('.')) { $taskNumber = $taskNumber * 256 + [int]$taskPart }
  return [math]::Floor($taskNumber / [math]::Pow(2, 32 - $Prefix))
}
$taskNetworks = @(Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.IPv4Address -and
  (Get-SubnetNumber $_.IPv4Address.IPAddress $_.IPv4Address.PrefixLength) -eq (Get-SubnetNumber $taskFireAddress $_.IPv4Address.PrefixLength) })
if ($taskNetworks.Count -ne 1) { throw 'PC and Fire must share one unambiguous local network.' }
$taskNetwork = $taskNetworks[0]
& node (Join-Path $PSScriptRoot 'save-wifi.mjs') $taskNetwork.IPv4Address.IPAddress $taskFireAddress $taskNetwork.IPv4Address.PrefixLength $taskNetwork.InterfaceIndex $taskNetwork.InterfaceAlias
if ($LASTEXITCODE -ne 0) { throw 'Wi-Fi configuration was not saved.' }
Write-Output ('Fire Wi-Fi URL: http://' + $taskNetwork.IPv4Address.IPAddress + ':18480/')
