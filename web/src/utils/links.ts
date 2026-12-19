/**
 * Prüfung von Links, bevor die App sie anzeigt.
 *
 * Links kommen aus der Antwort des Servers oder aus der Konfiguration beim
 * Bauen. In der Android-App lässt sich der Server frei wählen, ein fremder
 * Server könnte also beliebige Links schicken, etwa mit "javascript:". Deshalb
 * zeigt die App nur verschlüsselte https-Links als anklickbar an.
 */

/** Liefert die Adresse zurück, wenn sie mit https:// beginnt, sonst null */
export function safeHttpsUrl(text: string | undefined): string | null {
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null; // keine gültige Adresse
  }
}
