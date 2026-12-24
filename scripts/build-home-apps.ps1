param([string]$KotodamaRoot = 'C:\dev\fukamin\development\KOTODAMA', [ValidateSet('all','weather','kotodama')][string]$App = 'all')
$ErrorActionPreference = 'Stop'
$taskRoot = Split-Path -Parent $PSScriptRoot
$taskTools = Join-Path $taskRoot '.tools\android-build'
$taskExpectedTools = @{
  'aapt2.jar'='C7C27FFEE1D79C14BCB211C3B55F2C0449102FD4603C1AAE07768B3E4FF460D2'
  'r8.jar'='BBDF3F6431AF895D72A5F4BED6FBDDE2B43241EC98B36992C554CE4A6DD7892B'
  'apksig.jar'='C070ED1394629D74641AA0906F60B2FFA1EE77E6366A1F93437F59717B1AEB89'
  'android.jar'='D20853D289A5161D9CF1C1268D7923076487D4FA68C970B0733E2D5A0CCFC3C5'
}
foreach ($taskName in $taskExpectedTools.Keys) {
  if ((Get-FileHash -LiteralPath (Join-Path $taskTools $taskName) -Algorithm SHA256).Hash -ne $taskExpectedTools[$taskName]) { throw ('Unexpected build dependency: ' + $taskName) }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$taskZip = [IO.Compression.ZipFile]::OpenRead((Join-Path $taskTools 'aapt2.jar'))
try {
  $taskStream = $taskZip.GetEntry('aapt2.exe').Open()
  try { $taskExeHash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($taskStream)) } finally { $taskStream.Dispose() }
} finally { $taskZip.Dispose() }
if ((Get-FileHash -LiteralPath (Join-Path $taskTools 'aapt2.exe') -Algorithm SHA256).Hash -ne $taskExeHash) { throw 'AAPT executable does not match the verified archive.' }
$taskJavaBin = Split-Path -Parent (Get-Command javac.exe -ErrorAction Stop).Source
$taskJava = Join-Path $taskJavaBin 'java.exe'
$taskJavac = Join-Path $taskJavaBin 'javac.exe'
$taskKeytool = Join-Path $taskJavaBin 'keytool.exe'
$taskAndroidJar = Join-Path $taskTools 'android.jar'
$taskApiSig = Join-Path $taskTools 'apksig.jar'
$taskAapt = Join-Path $taskTools 'aapt2.exe'
$taskApps = @()
if ($App -ne 'kotodama') { $taskApps += @{kind='weather';package='local.fukamin.weatherdesk';title='時計＆天気';url='https://appassets.androidplatform.net/weather';icon='weather';file='clock-weather.apk'} }
if ($App -ne 'weather') {
  $taskPrivate = & (Join-Path $KotodamaRoot 'scripts\kotodama-mobile-private-access.ps1') status | ConvertFrom-Json
  if (-not $taskPrivate.configured -or -not $taskPrivate.logged_in -or $taskPrivate.conflict -or $taskPrivate.funnel_enabled) { throw 'The existing KOTODAMA private route is not ready.' }
  $taskKotoUri = [Uri]$taskPrivate.private_url
  if ($taskKotoUri.Scheme -ne 'https' -or $taskKotoUri.Port -ne 8444 -or -not $taskKotoUri.Host.EndsWith('.ts.net') -or $taskKotoUri.UserInfo -or $taskKotoUri.Query -or $taskKotoUri.Fragment) { throw 'Unexpected private KOTODAMA entrypoint.' }
  $taskApps += @{kind='kotodama';package='local.fukamin.kotodamadesk';title='KOTODAMA';url=$taskKotoUri.AbsoluteUri;icon='kotodama';file='kotodama.apk'}
}
$taskBuild = Join-Path ([IO.Path]::GetTempPath()) ('codex-fire-desk-build-' + [guid]::NewGuid().ToString('N'))
$taskOutput = Join-Path $taskRoot '.runtime\android-apps'
$taskSigning = Join-Path $taskRoot '.runtime\android-signing'
foreach ($taskDir in @($taskBuild,$taskOutput,$taskSigning,(Join-Path $taskBuild 'classes'),(Join-Path $taskBuild 'dex'),(Join-Path $taskBuild 'signer'),(Join-Path $taskBuild 'tests'))) { [IO.Directory]::CreateDirectory($taskDir) | Out-Null }
Write-Output ('Build work directory: ' + $taskBuild)
function Assert-Tool([string]$Stage) { if ($LASTEXITCODE -ne 0) { throw ($Stage + ' failed.') } }
function Write-Utf8([string]$Path,[string]$Content) { [IO.File]::WriteAllText($Path,$Content,[Text.UTF8Encoding]::new($false)) }
$taskPolicy = Join-Path $taskRoot 'android\src\local\fukamin\firedesk\UrlPolicy.java'
& $taskJavac -encoding UTF-8 -d (Join-Path $taskBuild 'tests') $taskPolicy (Join-Path $taskRoot 'android\tests\UrlPolicyTest.java')
Assert-Tool 'URL policy compilation'
& $taskJava -cp (Join-Path $taskBuild 'tests') UrlPolicyTest
Assert-Tool 'URL policy boundary tests'
& $taskJavac '-J-Dfile.encoding=UTF-8' -encoding UTF-8 --release 8 -classpath $taskAndroidJar -d (Join-Path $taskBuild 'classes') $taskPolicy (Join-Path $taskRoot 'android\src\local\fukamin\firedesk\MainActivity.java')
Assert-Tool 'Android source compilation'
$taskClasses = @(Get-ChildItem -LiteralPath (Join-Path $taskBuild 'classes') -Recurse -Filter '*.class' -File | ForEach-Object FullName)
& $taskJava -cp (Join-Path $taskTools 'r8.jar') com.android.tools.r8.D8 --lib $taskAndroidJar --min-api 26 --output (Join-Path $taskBuild 'dex') @taskClasses
Assert-Tool 'DEX compilation'
& $taskJavac '-J-Duser.language=en' -encoding UTF-8 -cp $taskApiSig -d (Join-Path $taskBuild 'signer') (Join-Path $taskRoot 'android\tools\SignApk.java')
Assert-Tool 'Signing helper compilation'
$taskKeystore = Join-Path $taskSigning 'fire-desk.p12'
$taskPasswordFile = Join-Path $taskSigning 'password.dpapi'
if ((Test-Path -LiteralPath $taskKeystore) -ne (Test-Path -LiteralPath $taskPasswordFile)) { throw 'Incomplete existing signing identity; no key was replaced.' }
$taskPreviousPassword = [Environment]::GetEnvironmentVariable('FIRE_DESK_SIGNING_PASSWORD','Process')
try {
  if (Test-Path -LiteralPath $taskKeystore) {
    $taskSecurePassword = (Get-Content -LiteralPath $taskPasswordFile -Raw).Trim() | ConvertTo-SecureString
    $taskPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($taskSecurePassword)
    try { $env:FIRE_DESK_SIGNING_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($taskPointer) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($taskPointer) }
  } else {
    $env:FIRE_DESK_SIGNING_PASSWORD = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
    & $taskKeytool -genkeypair -alias fire-desk -keystore $taskKeystore -storetype PKCS12 -storepass:env FIRE_DESK_SIGNING_PASSWORD -keypass:env FIRE_DESK_SIGNING_PASSWORD -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=Fire Desk Local' -ext 'KeyUsage=digitalSignature' | Out-Null
    Assert-Tool 'Local app signing identity creation'
    ConvertTo-SecureString -String $env:FIRE_DESK_SIGNING_PASSWORD -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $taskPasswordFile -Encoding utf8
  }
  $taskReceipts = foreach ($taskApp in $taskApps) {
    $taskAppBuild = Join-Path $taskBuild $taskApp.kind
    foreach ($taskDir in @($taskAppBuild,(Join-Path $taskAppBuild 'assets'),(Join-Path $taskAppBuild 'res'),(Join-Path $taskAppBuild 'res\xml'))) { [IO.Directory]::CreateDirectory($taskDir) | Out-Null }
    Copy-Item -LiteralPath (Join-Path $taskRoot 'android\res\values') -Destination (Join-Path $taskAppBuild 'res\values') -Recurse -ErrorAction Stop
    Copy-Item -LiteralPath (Join-Path $taskRoot 'android\res\drawable') -Destination (Join-Path $taskAppBuild 'res\drawable') -Recurse -ErrorAction Stop
    Write-Utf8 (Join-Path $taskAppBuild 'res\xml\network_security.xml') '<network-security-config><base-config cleartextTrafficPermitted="false"/></network-security-config>'
    Write-Utf8 (Join-Path $taskAppBuild 'assets\entry.json') (@{kind=$taskApp.kind;title=$taskApp.title;url=$taskApp.url} | ConvertTo-Json -Compress)
    if ($taskApp.kind -eq 'weather') {
      $taskWeatherAssets = Join-Path $taskAppBuild 'assets'
      [IO.Directory]::CreateDirectory($taskWeatherAssets) | Out-Null
      $taskWeatherHtml = [IO.File]::ReadAllText((Join-Path $taskRoot 'public\weather.html')).Replace('<head>', '<head><meta name="weather-local" content="true">').Replace('<script type="module" src="/weather.js">', '<script src="/weather-location.js"></script><script type="module" src="/weather.js">')
      Write-Utf8 (Join-Path $taskWeatherAssets 'weather.html') $taskWeatherHtml
      foreach ($taskWeatherFile in @('weather.css','weather.js','weather-view.js')) {
        Copy-Item -LiteralPath (Join-Path $taskRoot ('public\' + $taskWeatherFile)) -Destination (Join-Path $taskWeatherAssets $taskWeatherFile) -ErrorAction Stop
      }
      Copy-Item -LiteralPath (Join-Path $taskRoot 'lib\weather.mjs') -Destination (Join-Path $taskWeatherAssets 'weather-service.js') -ErrorAction Stop
      $taskLocationFile = Join-Path $taskRoot '.runtime\weather-location.json'
      if (Test-Path -LiteralPath $taskLocationFile) {
        $taskLocationJson = [IO.File]::ReadAllText($taskLocationFile)
        $null = $taskLocationJson | ConvertFrom-Json -ErrorAction Stop
      } else {
        $taskLocationJson = '{"name":"東京都千代田区","area":"東京駅周辺","latitude":35.6812,"longitude":139.7671,"timezone":"Asia/Tokyo"}'
      }
      Write-Utf8 (Join-Path $taskWeatherAssets 'weather-location.js') ('globalThis.FIRE_WEATHER_LOCATION = ' + $taskLocationJson + ';')
    }
    $taskManifest = @"
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="$($taskApp.package)" android:versionCode="$(if ($taskApp.kind -eq 'weather') { 6 } else { 3 })" android:versionName="$(if ($taskApp.kind -eq 'weather') { '1.3.0' } else { '1.1.0' })">
  <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="28"/>
  <uses-permission android:name="android.permission.INTERNET"/>
  <application android:label="$($taskApp.title)" android:icon="@drawable/$($taskApp.icon)" android:roundIcon="@drawable/$($taskApp.icon)" android:theme="@style/DeskTheme" android:allowBackup="false" android:debuggable="false" android:hardwareAccelerated="true" android:usesCleartextTraffic="false" android:networkSecurityConfig="@xml/network_security">
    <activity android:name="local.fukamin.firedesk.MainActivity" android:exported="true" android:screenOrientation="landscape" android:configChanges="orientation|screenSize|keyboardHidden" android:launchMode="singleTask">
      <intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter>
    </activity>
  </application>
</manifest>
"@
    Write-Utf8 (Join-Path $taskAppBuild 'AndroidManifest.xml') $taskManifest
    $taskResources = Join-Path $taskAppBuild 'resources.zip'
    & $taskAapt compile --dir (Join-Path $taskAppBuild 'res') -o $taskResources
    Assert-Tool 'Android resource compilation'
    $taskUnsigned = Join-Path $taskAppBuild 'unsigned.apk'
    & $taskAapt link -I $taskAndroidJar --manifest (Join-Path $taskAppBuild 'AndroidManifest.xml') -R $taskResources -A (Join-Path $taskAppBuild 'assets') -o $taskUnsigned --auto-add-overlay
    Assert-Tool 'Android resource linking'
    $taskApkZip = [IO.Compression.ZipFile]::Open($taskUnsigned,[IO.Compression.ZipArchiveMode]::Update)
    try {
      [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($taskApkZip,(Join-Path $taskBuild 'dex\classes.dex'),'classes.dex',[IO.Compression.CompressionLevel]::Optimal) | Out-Null
      if ($taskApp.kind -eq 'weather') {
        foreach ($taskAsset in @('weather.html','weather.css','weather.js','weather-view.js','weather-service.js','weather-location.js')) {
          if ($null -eq $taskApkZip.GetEntry('assets/' + $taskAsset)) { throw ('Missing packaged weather asset: ' + $taskAsset) }
        }
      }
    } finally { $taskApkZip.Dispose() }
    $taskSigned = Join-Path $taskOutput $taskApp.file
    $taskSignatureResult = & $taskJava -cp ($taskApiSig + ';' + (Join-Path $taskBuild 'signer')) SignApk $taskKeystore $taskUnsigned $taskSigned
    Assert-Tool 'APK signature creation and verification'
    Write-Host ($taskSignatureResult -join "`n")
    [pscustomobject]@{package=$taskApp.package;title=$taskApp.title;file=$taskSigned;sha256=(Get-FileHash -LiteralPath $taskSigned -Algorithm SHA256).Hash;bytes=(Get-Item -LiteralPath $taskSigned).Length}
  }
  $taskReceipts | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath (Join-Path $taskOutput 'build.json') -Encoding utf8
  $taskReceipts | ConvertTo-Json -Depth 4
  Write-Output ('Build work directory: ' + $taskBuild)
} finally { [Environment]::SetEnvironmentVariable('FIRE_DESK_SIGNING_PASSWORD',$taskPreviousPassword,'Process') }
