<#
  Gemeinsame Hilfsfunktionen der Einrichtungs-Skripte.
  Wird mit einem Punkt davor eingebunden:  . "$PSScriptRoot\helpers.ps1"
#>

# Lädt eine Datei mit curl.exe (in Windows 10 enthalten). Erst nach vollständigem
# Download erhält sie ihren endgültigen Namen; Abbrüche werden fortgesetzt.
function Get-RemoteFile([string]$Url, [string]$Target) {
  if (Test-Path $Target) { return }
  & curl.exe -fsSL --retry 5 --retry-delay 5 -C - -o "$Target.part" $Url
  if ($LASTEXITCODE -ne 0) { throw "Download fehlgeschlagen: $Url" }
  Move-Item "$Target.part" $Target
}

# Vergleicht die Prüfsumme einer Datei mit der Angabe des Anbieters
function Assert-Hash([string]$File, [string]$Expected, [string]$Algorithm = 'SHA256') {
  $actual = (Get-FileHash $File -Algorithm $Algorithm).Hash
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

# Lädt Java 21. Es wird das vollständige JDK gebraucht: Der Firestore-Emulator
# läuft mit Java, und die Android-App wird mit dem Java-Compiler gebaut.
function Install-Java([string]$Tools) {
  $javaDir = Join-Path $Tools 'java'
  if (Test-Path "$javaDir\bin\javac.exe") { return }
  Write-Host 'Java 21 (Eclipse Temurin JDK) wird geladen ...'
  $info = Invoke-RestMethod 'https://api.adoptium.net/v3/assets/latest/21/hotspot?os=windows&architecture=x64&image_type=jdk'
  $package = @($info)[0].binary.package
  $zip = Join-Path $Tools 'java.zip'
  $temporary = Join-Path $Tools 'java-tmp'
  Get-RemoteFile $package.link $zip
  Assert-Hash $zip $package.checksum
  Expand-Zip $zip $temporary
  # Eine ältere Version ohne Compiler ersetzen
  if (Test-Path $javaDir) { Remove-Item -Recurse -Force $javaDir }
  Move-Item (Get-ChildItem $temporary -Directory | Select-Object -First 1).FullName $javaDir
  Remove-Item -Recurse -Force $temporary, $zip
}

# Adresse dieses Rechners im WLAN oder Heimnetz, z. B. 192.168.0.10.
# Gewählt wird die Verbindung, über die auch das Internet erreichbar ist.
function Get-LanAddress {
  $connection = Get-NetIPConfiguration |
    Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } |
    Select-Object -First 1
  if (-not $connection) { return $null }
  return @($connection.IPv4Address)[0].IPAddress
}
