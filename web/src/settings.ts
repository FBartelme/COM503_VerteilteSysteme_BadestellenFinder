/**
 * Einstellungen der Nutzer. Sie bleiben im Browser gespeichert.
 * Der Standort wird bewusst nicht gespeichert.
 */
import type { WaterType } from '@shared/api';

export interface Settings {
  officialOnly: boolean;
  waterTypes: WaterType[];
  showTemperature: boolean;
  /** Fußwege zu den zwei schnellsten Einstiegen auf der Karte zeigen */
  showRoutes: boolean;
}

/** Startwerte wie im Mockup des Konzepts */
export const DEFAULT_SETTINGS: Settings = {
  officialOnly: true,
  waterTypes: ['see', 'fluss'],
  showTemperature: true,
  showRoutes: true,
};

const STORAGE_KEY = 'badestellen-finder.settings';
const WATER_TYPES: WaterType[] = ['see', 'meer', 'fluss'];

/** Wandelt den gespeicherten Text um. Unbrauchbare Werte werden durch Startwerte ersetzt. */
export function parseSettings(text: string | null): Settings {
  let saved: Partial<Record<keyof Settings, unknown>> | null;
  try {
    saved = JSON.parse(text ?? 'null');
  } catch {
    return DEFAULT_SETTINGS; // kein gültiges JSON
  }
  if (saved === null || typeof saved !== 'object') return DEFAULT_SETTINGS;

  return {
    officialOnly: booleanOr(saved.officialOnly, DEFAULT_SETTINGS.officialOnly),
    waterTypes: waterTypesOr(saved.waterTypes, DEFAULT_SETTINGS.waterTypes),
    showTemperature: booleanOr(saved.showTemperature, DEFAULT_SETTINGS.showTemperature),
    showRoutes: booleanOr(saved.showRoutes, DEFAULT_SETTINGS.showRoutes),
  };
}

/** Liefert den Wert, wenn er true oder false ist, sonst den Ersatz */
function booleanOr(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/** Liefert alle bekannten Gewässertypen aus der Liste. Ist es keine Liste, gilt der Ersatz. */
function waterTypesOr(value: unknown, fallback: WaterType[]): WaterType[] {
  if (!Array.isArray(value)) return fallback;
  return WATER_TYPES.filter((type) => value.includes(type));
}

/** Liest die Einstellungen aus dem Speicher des Browsers */
export function loadSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_SETTINGS; // Speicher im Browser gesperrt
  }
}

/** Speichert die Einstellungen im Browser */
export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ohne Speicher gelten die Einstellungen nur bis zum Schließen der App
  }
}
