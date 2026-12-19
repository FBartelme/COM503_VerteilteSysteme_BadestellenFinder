<#
  Baut die Android-App und legt das Ergebnis im Ordner "apk" ab.
  Voraussetzung: scripts\setup.ps1 und scripts\setup-android.ps1 sind gelaufen.

  Version fuer das WLAN (Debug, zum direkten Installieren):
    powershell -ExecutionPolicy Bypass -File scripts\build-android.ps1
  Ergebnis: apk\Badestellen-Finder.apk. Mit -Server laesst sich eine andere
  Adresse des Backends eintragen. Ohne Angabe gilt dieser Rechner im WLAN.

  Version fuer den Play Store (Release, signiert):
    powershell -ExecutionPolicy Bypass -File scripts\build-android.ps1 -Release `
      -Server https://<Projekt-ID>.web.app -VersionCode 1 [-Feedback https://...]
  Ergebnis: apk\Badestellen-Finder.aab zum Hochladen in die Play Console und
  apk\Badestellen-Finder-release.apk zum Ausprobieren. Voraussetzung ist ein
  Signaturschluessel, siehe scripts\create-upload-key.ps1.
#>
param(
  [string]$Server,
  [switch]$Release,
  # Muss bei jedem Upload in den Play Store hoeher sein als beim letzten Mal
  [int]$VersionCode = 1,
  # Link zu einem Formular fuer Rueckmeldungen, erscheint in den Einstellungen
  [string]$Feedback
)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\helpers.ps1"
$root = Split-Path -Parent $PSScriptRoot
$sdk  = Join-Path $root '.tools\android-sdk'
if (-not (Test-Path "$sdk\platforms")) { throw 'Bitte zuerst scripts\setup-android.ps1 ausfuehren.' }

$env:PATH = "$root\.tools\node;$root\.tools\java\bin;$env:PATH"
$env:JAVA_HOME = "$root\.tools\java"
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk
# Zwischenspeicher des Bauprogramms ebenfalls im Projektordner ablegen
$env:GRADLE_USER_HOME = "$root\.tools\gradle"

if ($Release) {
  # Die Store-Version darf nur verschluesselt mit der Cloud sprechen
  if (-not $Server.StartsWith('https://')) {
    throw 'Fuer -Release bitte die Cloud-Adresse mit https:// angeben, z. B. -Server https://<Projekt-ID>.web.app'
  }
  if (-not (Test-Path (Join-Path $root 'web\android\keystore.properties'))) {
    throw 'Es gibt noch keinen Signaturschluessel. Bitte zuerst scripts\create-upload-key.ps1 ausfuehren.'
  }
} elseif (-not $Server) {
  $address = Get-LanAddress
  if ($address) { $Server = "http://${address}:5000" }
}
if ($Feedback -and -not $Feedback.StartsWith('https://')) { throw 'Der Link fuer Rueckmeldungen muss mit https:// beginnen.' }

Write-Host "Voreingestellte Server-Adresse: $Server"
# Diese Werte baut Vite in die Oberflaeche ein (siehe web\src\env.d.ts)
$env:VITE_SERVER_URL = $Server
$env:VITE_STORE_BUILD = if ($Release) { 'true' } else { 'false' }
$env:VITE_FEEDBACK_URL = $Feedback

Push-Location (Join-Path $root 'web')
try {
  Write-Host 'Oberflaeche wird gebaut ...'
  & npm.cmd run build --silent
  if ($LASTEXITCODE -ne 0) { throw 'Der Build der Oberflaeche ist fehlgeschlagen.' }

  # Die fertige Oberflaeche in das Android-Projekt kopieren
  & npx.cmd cap sync android
  if ($LASTEXITCODE -ne 0) { throw 'Die Uebertragung in das Android-Projekt ist fehlgeschlagen.' }

  Write-Host 'Android-App wird gebaut (beim ersten Mal einige Minuten) ...'
  Set-Location android
  # bundleRelease erzeugt das App Bundle fuer den Play Store, assembleRelease eine APK
  $tasks = if ($Release) { 'bundleRelease assembleRelease' } else { 'assembleDebug' }
  $version = "-PversionCode=$VersionCode -PversionName=1.0.$VersionCode"
  # Ueber cmd, weil PowerShell 5.1 Hinweise auf stderr sonst als Fehler wertet
  cmd /c ".\gradlew.bat $tasks $version --no-daemon --console=plain 2>&1"
  if ($LASTEXITCODE -ne 0) { throw 'Der Bau der Android-App ist fehlgeschlagen.' }
} finally {
  Pop-Location
}

$apkFolder = Join-Path $root 'apk'
New-Item -ItemType Directory -Force $apkFolder | Out-Null
$outputs = Join-Path $root 'web\android\app\build\outputs'
Write-Host ''
if ($Release) {
  Copy-Item "$outputs\bundle\release\app-release.aab" "$apkFolder\Badestellen-Finder.aab" -Force
  Copy-Item "$outputs\apk\release\app-release.apk" "$apkFolder\Badestellen-Finder-release.apk" -Force
  Write-Host "Fertig: $apkFolder\Badestellen-Finder.aab (Version $VersionCode, fuer die Play Console)"
} else {
  Copy-Item "$outputs\apk\debug\app-debug.apk" "$apkFolder\Badestellen-Finder.apk" -Force
  Write-Host "Fertig: $apkFolder\Badestellen-Finder.apk"
}
