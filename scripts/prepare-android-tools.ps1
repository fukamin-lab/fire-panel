$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskTools = Join-Path $taskRoot '.tools\android-build'
[IO.Directory]::CreateDirectory($taskTools) | Out-Null
function Read-ResponseText($Response) {
  if ($Response.Content -is [byte[]]) { return [Text.Encoding]::UTF8.GetString($Response.Content) }
  return [string]$Response.Content
}
$taskArtifacts = @(
  @{name='aapt2.jar';url='https://dl.google.com/dl/android/maven2/com/android/tools/build/aapt2/8.10.1-12782657/aapt2-8.10.1-12782657-windows.jar'},
  @{name='r8.jar';url='https://dl.google.com/dl/android/maven2/com/android/tools/r8/8.10.21/r8-8.10.21.jar'},
  @{name='apksig.jar';url='https://dl.google.com/dl/android/maven2/com/android/tools/build/apksig/8.10.1/apksig-8.10.1.jar'}
)
$taskReceipts = foreach ($taskArtifact in $taskArtifacts) {
  $taskDestination = Join-Path $taskTools $taskArtifact.name
  $taskExpected = (Read-ResponseText (Invoke-WebRequest -Uri ($taskArtifact.url + '.sha1') -TimeoutSec 30)).Trim()
  if ($taskExpected -notmatch '^[a-fA-F0-9]{40}$') { throw 'Invalid official Maven checksum.' }
  if (-not (Test-Path -LiteralPath $taskDestination)) { Invoke-WebRequest -Uri $taskArtifact.url -OutFile $taskDestination -TimeoutSec 120 }
  if ((Get-FileHash -LiteralPath $taskDestination -Algorithm SHA1).Hash -ine $taskExpected) { throw ('Checksum mismatch: ' + $taskArtifact.name) }
  [pscustomobject]@{file=$taskArtifact.name;url=$taskArtifact.url;sha1=$taskExpected;sha256=(Get-FileHash -LiteralPath $taskDestination -Algorithm SHA256).Hash}
}
$taskTreeText = Read-ResponseText (Invoke-WebRequest -Uri 'https://android.googlesource.com/platform/prebuilts/fullsdk/platforms/android-28/+/refs/heads/main/?format=JSON' -TimeoutSec 30)
$taskTree = $taskTreeText.Substring($taskTreeText.IndexOf("`n")+1) | ConvertFrom-Json
$taskBlob = @($taskTree.entries | Where-Object name -eq 'android.jar')
if ($taskBlob.Count -ne 1 -or $taskBlob[0].id -notmatch '^[a-f0-9]{40}$') { throw 'Missing official Android API blob identity.' }
$taskAndroidUrl = 'https://android.googlesource.com/platform/prebuilts/fullsdk/platforms/android-28/+/refs/heads/main/android.jar?format=TEXT'
$taskAndroidPath = Join-Path $taskTools 'android.jar'
if (Test-Path -LiteralPath $taskAndroidPath) { $taskJarBytes = [IO.File]::ReadAllBytes($taskAndroidPath) }
else { $taskJarBytes = [Convert]::FromBase64String((Read-ResponseText (Invoke-WebRequest -Uri $taskAndroidUrl -TimeoutSec 120))) }
$taskHeader = [Text.Encoding]::UTF8.GetBytes('blob ' + $taskJarBytes.Length + [char]0)
$taskGitHash = [Convert]::ToHexString([Security.Cryptography.SHA1]::HashData(($taskHeader + $taskJarBytes))).ToLowerInvariant()
if ($taskGitHash -ne $taskBlob[0].id) { throw 'Android API jar Git blob mismatch.' }
if (-not (Test-Path -LiteralPath $taskAndroidPath)) { [IO.File]::WriteAllBytes($taskAndroidPath, $taskJarBytes) }
$taskReceipts += [pscustomobject]@{file='android.jar';url=$taskAndroidUrl;git_blob=$taskGitHash;sha256=(Get-FileHash -LiteralPath $taskAndroidPath -Algorithm SHA256).Hash}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$taskArchive = [IO.Compression.ZipFile]::OpenRead((Join-Path $taskTools 'aapt2.jar'))
try {
  foreach ($taskName in @('aapt2.exe','NOTICE')) {
    $taskEntry = $taskArchive.GetEntry($taskName)
    if ($null -eq $taskEntry) { throw ('Missing build-tool entry: ' + $taskName) }
    $taskPath = Join-Path $taskTools $taskName
    if (-not (Test-Path -LiteralPath $taskPath)) { [IO.Compression.ZipFileExtensions]::ExtractToFile($taskEntry, $taskPath, $false) }
  }
} finally { $taskArchive.Dispose() }
$taskReceipts | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $taskTools 'sources.json') -Encoding utf8
$taskReceipts | Select-Object file,sha256 | ConvertTo-Json
