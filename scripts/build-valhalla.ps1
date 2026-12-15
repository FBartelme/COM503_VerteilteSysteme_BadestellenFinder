<#
  Baut aus dem OSM-Auszug für Österreich das Wegenetz (Graph-Kacheln) für Valhalla.
  Muss nur einmal laufen bzw. dann, wenn die Kartendaten erneuert werden sollen.
#>
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$py   = Join-Path $root '.tools\python'
$data = Join-Path $root 'valhalla\data'
$pbf  = Join-Path $data 'austria.osm.pbf'
$done = Join-Path $data 'tiles.ready'
if (Test-Path $done) { Write-Host 'Das Wegenetz ist bereits vorhanden.'; exit 0 }
if (-not (Test-Path $pbf)) { throw "Es fehlt: $pbf (zuerst scripts\setup.ps1 ausfuehren)" }

# Die Valhalla-Programme finden ihre Bibliotheken nur, wenn dieser Ordner im PATH steht
$env:PATH = "$py\pyvalhalla.libs;$py\valhalla\bin;$env:PATH"

New-Item -ItemType Directory -Force (Join-Path $data 'tiles') | Out-Null
& "$py\python.exe" (Join-Path $root 'valhalla\make_config.py') $data
if ($LASTEXITCODE -ne 0) { throw 'Die Konfiguration konnte nicht erzeugt werden' }

Write-Host 'Das Wegenetz wird aufgebaut. Das dauert etwa 10 Minuten ...'
# Über cmd umgeleitet, weil PowerShell 5.1 Ausgaben auf stderr sonst als Fehler wertet
cmd /c "valhalla_build_tiles.exe -c ""$data\valhalla.json"" ""$pbf"" > ""$data\build.log"" 2>&1"
if ($LASTEXITCODE -ne 0) { throw "Aufbau fehlgeschlagen, siehe $data\build.log" }
# Die Markierung entsteht erst nach einem vollständigen Aufbau
Set-Content $done (Get-Date -Format s)
Write-Host 'Wegenetz fertig.'
