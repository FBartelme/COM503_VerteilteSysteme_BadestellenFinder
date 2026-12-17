<#
  Baut die Android-App und legt sie als "Badestellen-Finder.apk" in den Projektordner.
  Voraussetzung: scripts\setup.ps1 und scripts\setup-android.ps1 sind gelaufen.

  Aufruf:  powershell -ExecutionPolicy Bypass -File scripts\android-bauen.ps1
  Mit -Server laesst sich eine andere Adresse des Backends eintragen, z. B.
  -Server https://mein-projekt.web.app. Ohne Angabe gilt dieser Rechner im WLAN.
#>
param([string]$Server)

$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\hilfen.ps1"
$root = Split-Path -Parent $PSScriptRoot
$sdk  = Join-Path $root '.tools\android-sdk'
if (-not (Test-Path "$sdk\platforms")) { throw 'Bitte zuerst scripts\setup-android.ps1 ausfuehren.' }

$env:PATH = "$root\.tools\node;$root\.tools\java\bin;$env:PATH"
$env:JAVA_HOME = "$root\.tools\java"
$env:ANDROID_HOME = $sdk
$env:ANDROID_SDK_ROOT = $sdk
# Zwischenspeicher des Bauprogramms ebenfalls im Projektordner ablegen
$env:GRADLE_USER_HOME = "$root\.tools\gradle"

if (-not $Server) {
  $address = Get-LanAddress
  if ($address) { $Server = "http://${address}:5000" }
}
Write-Host "Voreingestellte Server-Adresse: $Server"
$env:VITE_SERVER_URL = $Server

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
  # Ueber cmd, weil PowerShell 5.1 Hinweise auf stderr sonst als Fehler wertet
  cmd /c '.\gradlew.bat assembleDebug --no-daemon --console=plain 2>&1'
  if ($LASTEXITCODE -ne 0) { throw 'Der Bau der Android-App ist fehlgeschlagen.' }
} finally {
  Pop-Location
}

$apk = Join-Path $root 'Badestellen-Finder.apk'
Copy-Item (Join-Path $root 'web\android\app\build\outputs\apk\debug\app-debug.apk') $apk -Force
Write-Host ''
Write-Host "Fertig: $apk"
