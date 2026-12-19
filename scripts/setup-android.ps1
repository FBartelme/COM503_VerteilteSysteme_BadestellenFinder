<#
  Richtet die Android-Werkzeuge im Ordner .tools ein (rund 1 GB).
  Ein vorhandenes Android Studio wird weder gebraucht noch verändert.
  Voraussetzung: scripts\setup.ps1 ist bereits gelaufen.
  Aufruf:  powershell -ExecutionPolicy Bypass -File scripts\setup-android.ps1
#>
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
. "$PSScriptRoot\helpers.ps1"

$root  = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $root '.tools'
$sdk   = Join-Path $tools 'android-sdk'
New-Item -ItemType Directory -Force $tools | Out-Null

Install-Java $tools
$env:JAVA_HOME = Join-Path $tools 'java'

# --- Verwaltungsprogramm des Android-SDK -----------------------------------------
$manager = Join-Path $sdk 'cmdline-tools\latest\bin\sdkmanager.bat'
if (-not (Test-Path $manager)) {
  Write-Host 'Android-Werkzeuge werden geladen ...'
  $zip = Join-Path $tools 'android-tools.zip'
  $temporary = Join-Path $tools 'android-tmp'
  Get-RemoteFile 'https://dl.google.com/android/repository/commandlinetools-win-17093898_latest.zip' $zip
  Assert-Hash $zip '967ec3b35648fec8bb5720e2745b04073767a1ce' 'SHA1'
  Expand-Zip $zip $temporary
  New-Item -ItemType Directory -Force (Join-Path $sdk 'cmdline-tools') | Out-Null
  Move-Item (Join-Path $temporary 'cmdline-tools') (Join-Path $sdk 'cmdline-tools\latest')
  Remove-Item -Recurse -Force $temporary, $zip
}

# --- Lizenz ------------------------------------------------------------------------
# Wer Android Studio schon benutzt, hat die Lizenz von Google bereits bestätigt.
# Sonst zeigt das Verwaltungsprogramm sie an und fragt nach der Zustimmung.
$licenses = Join-Path $sdk 'licenses'
$accepted = Join-Path $env:LOCALAPPDATA 'Android\Sdk\licenses\android-sdk-license'
if (-not (Test-Path (Join-Path $licenses 'android-sdk-license'))) {
  if (Test-Path $accepted) {
    New-Item -ItemType Directory -Force $licenses | Out-Null
    Copy-Item $accepted $licenses
  } else {
    & $manager "--sdk_root=$sdk" --licenses
  }
}

# --- Bestandteile zum Bauen der App --------------------------------------------------
Write-Host 'Bestandteile des Android-SDK werden geladen ...'
# Über eine Liste in einer Datei, weil Batch-Dateien Namen am Strichpunkt zerteilen
$list = Join-Path $tools 'android-pakete.txt'
Set-Content $list 'platform-tools', 'platforms;android-37.0', 'build-tools;37.0.0' -Encoding ascii
& $manager "--sdk_root=$sdk" "--package_file=$list"
Remove-Item $list
if (-not (Test-Path (Join-Path $sdk 'platforms\android-37.0\android.jar'))) {
  throw 'Die Android-Bestandteile konnten nicht geladen werden.'
}
Write-Host 'Fertig. Die App wird gebaut mit:  scripts\build-android.ps1'
