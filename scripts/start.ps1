<#
  Startet den Prototyp: Valhalla, Firebase-Emulatoren und beim ersten Mal den
  Datenimport. Beenden mit Strg+C.
  Aufruf:  powershell -ExecutionPolicy Bypass -File scripts\start.ps1
#>
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\helpers.ps1"
$root = Split-Path -Parent $PSScriptRoot
$py   = Join-Path $root '.tools\python'
$data = Join-Path $root 'valhalla\data'
$state = Join-Path $root '.emulator-data'      # gesicherter Datenstand der Emulatoren
$project = 'demo-badestellen-finder'           # "demo-" = rein lokal, kein Google-Konto noetig

if (-not (Test-Path "$root\.tools\node\node.exe")) { throw 'Bitte zuerst scripts\setup.ps1 ausfuehren.' }
$env:PATH = "$root\.tools\node;$root\.tools\java\bin;$py\pyvalhalla.libs;$py\valhalla\bin;$env:PATH"
$env:JAVA_HOME = "$root\.tools\java"
Set-Location $root

# Wartet auf die Cloud Functions, da sie spaeter bereit sind als die Webseite.
# Auf eine leere Ortssuche antwortet die Funktion mit HTTP 400.
function Wait-Backend([int]$Seconds) {
  $end = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $end) {
    $status = & curl.exe -s -o NUL -w '%{http_code}' --max-time 10 'http://127.0.0.1:5000/api/places'
    if ($status -eq '400') { return $true }
    Start-Sleep 1
  }
  return $false
}

# Laeuft die App schon oder belegt ein anderes Programm einen Port, gar nicht erst starten
$busy = Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object { $_.LocalPort -in 4000, 5000, 5001, 8002, 8080, 9199 } |
  Select-Object -ExpandProperty LocalPort -Unique
if ($busy) { throw "Diese Ports sind bereits belegt: $($busy -join ', '). Laeuft die App schon?" }

$processes = @()
try {
  Write-Host 'Die App wird gebaut ...'
  & npm.cmd run build --silent
  if ($LASTEXITCODE -ne 0) { throw 'Der Build ist fehlgeschlagen.' }

  if (Test-Path "$data\tiles.ready") {
    Write-Host 'Valhalla startet ...'
    $processes += Start-Process "$py\valhalla\bin\valhalla_service.exe" -ArgumentList "`"$data\valhalla.json`"", '2' `
      -PassThru -WindowStyle Hidden -RedirectStandardOutput "$data\service.log" -RedirectStandardError "$data\service-error.log"
  } else {
    Write-Warning 'Das Wegenetz fehlt, die App laeuft ohne Fusswege. Abhilfe: scripts\build-valhalla.ps1'
  }

  Write-Host 'Firebase-Emulatoren starten ...'
  $firebase = "`"$root\node_modules\firebase-tools\lib\bin\firebase.js`" emulators:start --project $project"
  $hasState = Test-Path "$state\firebase-export-metadata.json"
  if ($hasState) { $firebase += " --import `"$state`"" }
  # Protokolle der Emulatoren landen im Ordner logs, damit der Projektordner uebersichtlich bleibt
  $logs = Join-Path $root 'logs'
  New-Item -ItemType Directory -Force $logs | Out-Null
  # Firebase findet firebase.json im uebergeordneten Ordner und schreibt seine eigenen
  # Protokolle (firebase-debug.log, firestore-debug.log) in den Ordner, aus dem es startet
  $processes += Start-Process "$root\.tools\node\node.exe" -ArgumentList $firebase -PassThru -NoNewWindow `
    -WorkingDirectory $logs -RedirectStandardOutput "$logs\emulators.log" -RedirectStandardError "$logs\emulators-error.log"
  if (-not (Wait-Backend 180)) { throw 'Die Emulatoren antworten nicht, siehe logs\emulators.log.' }

  if (-not $hasState) {
    Write-Host 'Erster Start: AGES- und OSM-Daten werden importiert (einige Minuten) ...'
    & npm.cmd run import --silent
    if ($LASTEXITCODE -ne 0) { throw 'Der Import ist fehlgeschlagen. Bitte erneut starten, der OSM-Server ist oft ausgelastet.' }
    # Datenstand sichern, damit der naechste Start ohne Import auskommt
    & npx.cmd firebase emulators:export $state --force --project $project | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Warning 'Der Datenstand konnte nicht gesichert werden.' }
  }

  Write-Host ''
  Write-Host 'Im Browser:           http://127.0.0.1:5000'
  $address = Get-LanAddress
  if ($address) {
    Write-Host "Fuer die Android-App:  http://${address}:5000  (Handy im selben WLAN)"
  }
  Write-Host 'Emulator-Uebersicht:  http://127.0.0.1:4000'
  Write-Host 'Beenden mit Strg+C'
  Start-Process 'http://127.0.0.1:5000'
  $emulator = $processes[-1]
  while (-not $emulator.HasExited) { Start-Sleep 1 }
} finally {
  # Nur die selbst gestarteten Prozesse samt ihren Unterprozessen beenden
  foreach ($process in $processes) {
    if (-not $process.HasExited) { & taskkill.exe /PID $process.Id /T /F | Out-Null }
  }
}
