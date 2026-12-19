/**
 * Adresse des Backends.
 *
 * Im Browser liegen Web-App und Backend unter derselben Adresse, es ist nichts
 * einzustellen. Die Android-App muss dagegen wissen, auf welchem Rechner das
 * Backend läuft. Solange es kein Firebase-Projekt gibt, ist das der eigene
 * Rechner im WLAN, z. B. http://192.168.0.10:5000.
 */
import { isAndroidApp } from './android';
import { isStoreBuild } from './buildConfig';

const STORAGE_KEY = 'badestellen-finder.server';

/** Anschluss (Port), auf dem die Firebase-Emulatoren die App ausliefern */
const DEFAULT_PORT = '5000';

/** Adresse, die beim Bauen der Android-App eingetragen wurde */
const BUILT_IN_URL: string = import.meta.env.VITE_SERVER_URL ?? '';

/** Liefert die Adresse, die vor jeden Aufruf des Backends gesetzt wird */
export function getServerUrl(): string {
  if (!isAndroidApp()) return ''; // gleiche Adresse wie die Web-App
  // In der Store-Version gilt immer die eingebaute Adresse des Cloud-Backends
  if (isStoreBuild()) return BUILT_IN_URL;
  try {
    return localStorage.getItem(STORAGE_KEY) ?? BUILT_IN_URL;
  } catch {
    return BUILT_IN_URL; // Speicher nicht verfügbar
  }
}

/** Merkt sich eine neue Adresse auf dem Gerät */
export function saveServerUrl(url: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, url);
  } catch {
    // Ohne Speicher gilt weiterhin die eingebaute Adresse
  }
}

/**
 * Macht aus der Eingabe eine vollständige Adresse: "192.168.0.10" wird zu
 * "http://192.168.0.10:5000". Unbrauchbare Eingaben ergeben null.
 */
export function normalizeServerUrl(input: string): string | null {
  const text = input.trim();
  if (text === '') return null;
  const hasProtocol = text.startsWith('http://') || text.startsWith('https://');

  let url: URL;
  try {
    url = new URL(hasProtocol ? text : `http://${text}`);
  } catch {
    return null;
  }
  // Ohne Protokoll ist der eigene Rechner gemeint, der Port darf dann fehlen
  if (!hasProtocol && url.port === '') url.port = DEFAULT_PORT;
  return url.origin;
}
