<#
  Erzeugt den Signaturschlüssel (Upload-Key) für den Google Play Store.

  Jede Version, die in den Play Store hochgeladen wird, muss mit demselben
  Schlüssel signiert sein. Das Skript legt an:
    keys\upload-key.jks               der Schlüssel selbst
    web\android\keystore.properties   Pfad und Passwort für das Bau-Skript
  Beide Dateien stehen nicht im Git (.gitignore).

  WICHTIG: Den Ordner "keys" und das Passwort an einem sicheren Ort zusätzlich
  sichern, z. B. in einem Passwort-Manager. Geht der Schlüssel verloren, muss
  der Upload-Key über den Google-Support zurückgesetzt werden.

  Aufruf (einmalig):  powershell -ExecutionPolicy Bypass -File scripts\create-upload-key.ps1
#>

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$keytool = Join-Path $root '.tools\java\bin\keytool.exe'
if (-not (Test-Path $keytool)) { throw 'Bitte zuerst scripts\setup.ps1 ausfuehren (Java fehlt).' }

$keyFolder = Join-Path $root 'keys'
$keyFile = Join-Path $keyFolder 'upload-key.jks'
$propertiesFile = Join-Path $root 'web\android\keystore.properties'
# Einen vorhandenen Schluessel nie ueberschreiben, sonst sind keine Updates mehr moeglich
if (Test-Path $keyFile) { throw "Es gibt bereits einen Schluessel: $keyFile" }

<# Liest ein Passwort ein, ohne es am Bildschirm anzuzeigen #>
function Read-Password([string]$Prompt) {
  $secure = Read-Host -Prompt $Prompt -AsSecureString
  $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try { return [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer) }
  finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer) }
}

$name = Read-Host -Prompt 'Name fuer das Zertifikat (z. B. Vor- und Nachname)'
if ([string]::IsNullOrWhiteSpace($name)) { throw 'Ohne Namen kann kein Zertifikat erstellt werden.' }
$password = Read-Password 'Neues Passwort fuer den Schluessel (mindestens 8 Zeichen)'
if ($password.Length -lt 8) { throw 'Das Passwort ist zu kurz.' }
if ((Read-Password 'Passwort wiederholen') -ne $password) { throw 'Die Passwoerter stimmen nicht ueberein.' }
# Umlaute und Zeichen, die in properties-Dateien eine Bedeutung haben, wuerden das Lesen stoeren
if ($password -match '[^\x21-\x7E]' -or $password -match '[\\=:#!]') {
  throw 'Bitte im Passwort nur Buchstaben ohne Umlaute, Ziffern und Sonderzeichen ausser \ = : # ! verwenden, keine Leerzeichen.'
}

New-Item -ItemType Directory -Force $keyFolder | Out-Null
# RSA-Schluessel, gueltig fuer rund 27 Jahre (Google verlangt mindestens bis 2033)
& $keytool -genkeypair -keystore $keyFile -alias upload -keyalg RSA -keysize 2048 `
  -validity 10000 -storepass $password -keypass $password -dname "CN=$name"
if ($LASTEXITCODE -ne 0) { throw 'Der Schluessel konnte nicht erstellt werden.' }

# Der Pfad ist relativ zum Ordner web\android, in dem Gradle die Datei liest
$lines = @(
  'storeFile=../../keys/upload-key.jks',
  "storePassword=$password",
  'keyAlias=upload',
  "keyPassword=$password"
)
Set-Content -Path $propertiesFile -Value $lines -Encoding ASCII

Write-Host ''
Write-Host "Fertig: $keyFile"
Write-Host 'Bitte den Ordner "keys" und das Passwort jetzt zusaetzlich sichern.'
Write-Host 'Danach: scripts\build-android.ps1 -Release -Server https://<Projekt-ID>.web.app -VersionCode 1'
