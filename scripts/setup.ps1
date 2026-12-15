<#
  Richtet alle Werkzeuge portabel im Ordner .tools ein.
  Systemweite Installationen (z. B. ein älteres Node.js) bleiben unverändert.
  Aufruf:  powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
  Schalter -SkipValhalla: Kartendaten und Wegenetz auslassen (spart viel Zeit).
#>
param([switch]$SkipValhalla)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'   # Die Fortschrittsanzeige bremst Downloads stark aus
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$root  = Split-Path -Parent $PSScriptRoot
$tools = Join-Path $root '.tools'
$data  = Join-Path $root 'valhalla\data'
New-Item -ItemType Directory -Force $tools, $data | Out-Null

# Feste Versionen, damit das Ergebnis auf jedem Rechner gleich ist
$nodeVersion     = 'v24.24.0'
$pythonVersion   = '3.12.10'
$valhallaVersion = '3.9.3'

# Lädt eine Datei mit curl.exe (in Windows 10 enthalten). Erst nach vollständigem
# Download erhält sie ihren endgültigen Namen; Abbrüche werden fortgesetzt.
function Get-RemoteFile([string]$Url, [string]$Target) {
  if (Test-Path $Target) { return }
  & curl.exe -fsSL --retry 5 --retry-delay 5 -C - -o "$Target.part" $Url
  if ($LASTEXITCODE -ne 0) { throw "Download fehlgeschlagen: $Url" }
  Move-Item "$Target.part" $Target
}

# Vergleicht die SHA-256-Prüfsumme mit der Angabe des Anbieters
function Assert-Hash([string]$File, [string]$Expected) {
  $actual = (Get-FileHash $File -Algorithm SHA256).Hash
  if ($actual -ne $Expected.Trim()) {
    Remove-Item $File
    throw "Pruefsumme stimmt nicht: $File"
  }
}

# Entpackt ein ZIP-Archiv. Der volle Pfad ist nötig, weil in einer Git-Bash-Umgebung
# sonst das tar von Git gefunden wird, das keine Windows-Pfade versteht.
function Expand-Zip([string]$Zip, [string]$Target) {
  New-Item -ItemType Directory -Force $Target | Out-Null
  & "$env:SystemRoot\System32\tar.exe" -xf $Zip -C $Target
  if ($LASTEXITCODE -ne 0) { throw "Entpacken fehlgeschlagen: $Zip" }
}

# --- Node.js -----------------------------------------------------------------
$nodeDir = Join-Path $tools 'node'
if (-not (Test-Path "$nodeDir\node.exe")) {
  Write-Host "Node.js $nodeVersion wird geladen ..."
  $name = "node-$nodeVersion-win-x64"
  $zip  = Join-Path $tools "$name.zip"
  Get-RemoteFile "https://nodejs.org/dist/$nodeVersion/$name.zip" $zip
  $sums = (& curl.exe -fsSL "https://nodejs.org/dist/$nodeVersion/SHASUMS256.txt") | Where-Object { $_ -like "*$name.zip" }
  Assert-Hash $zip ($sums -split '\s+')[0]
  Expand-Zip $zip $tools
  Move-Item (Join-Path $tools $name) $nodeDir
  Remove-Item $zip
}

# --- Java (nur für den Firestore-Emulator) -------------------------------------
$javaDir = Join-Path $tools 'java'
if (-not (Test-Path "$javaDir\bin\java.exe")) {
  Write-Host 'Java 21 (Eclipse Temurin JRE) wird geladen ...'
  $info = Invoke-RestMethod 'https://api.adoptium.net/v3/assets/latest/21/hotspot?os=windows&architecture=x64&image_type=jre'
  $pkg  = @($info)[0].binary.package
  $zip  = Join-Path $tools 'java.zip'
  $tmp  = Join-Path $tools 'java-tmp'
  Get-RemoteFile $pkg.link $zip
  Assert-Hash $zip $pkg.checksum
  Expand-Zip $zip $tmp
  Move-Item (Get-ChildItem $tmp -Directory | Select-Object -First 1).FullName $javaDir
  Remove-Item -Recurse $tmp, $zip
}

# --- Python und Valhalla -------------------------------------------------------
# Valhalla kommt als fertiges Windows-Paket (Wheel). Ein Wheel ist ein ZIP-Archiv
# und kann direkt entpackt werden, Docker oder pip sind nicht nötig.
$pyDir = Join-Path $tools 'python'
if (-not (Test-Path "$pyDir\python.exe")) {
  Write-Host "Python $pythonVersion wird geladen ..."
  $zip = Join-Path $tools 'python.zip'
  Get-RemoteFile "https://www.python.org/ftp/python/$pythonVersion/python-$pythonVersion-embed-amd64.zip" $zip
  Expand-Zip $zip $pyDir
  Remove-Item $zip
}
if (-not (Test-Path "$pyDir\valhalla")) {
  Write-Host "Valhalla $valhallaVersion wird geladen ..."
  $meta  = Invoke-RestMethod "https://pypi.org/pypi/pyvalhalla/$valhallaVersion/json"
  $wheel = $meta.urls | Where-Object { $_.filename -like '*win_amd64.whl' } | Select-Object -First 1
  $zip   = Join-Path $tools 'valhalla.zip'
  Get-RemoteFile $wheel.url $zip
  Assert-Hash $zip $wheel.digests.sha256
  Expand-Zip $zip $pyDir
  Remove-Item $zip
}

# --- npm-Pakete ------------------------------------------------------------------
$env:PATH = "$nodeDir;$javaDir\bin;$env:PATH"
if (Test-Path (Join-Path $root 'package.json')) {
  Write-Host 'npm-Pakete werden installiert ...'
  Push-Location $root
  & "$nodeDir\npm.cmd" install --no-fund --no-audit
  Pop-Location
  if ($LASTEXITCODE -ne 0) { throw 'npm install fehlgeschlagen' }
}

# --- Wegenetz --------------------------------------------------------------------
if (-not $SkipValhalla) {
  Write-Host 'OSM-Daten fuer Oesterreich werden geladen (ca. 800 MB) ...'
  Get-RemoteFile 'https://download.geofabrik.de/europe/austria-latest.osm.pbf' (Join-Path $data 'austria.osm.pbf')
  & (Join-Path $PSScriptRoot 'build-valhalla.ps1')
}
Write-Host 'Fertig. Die App startet mit:  scripts\start.ps1'
