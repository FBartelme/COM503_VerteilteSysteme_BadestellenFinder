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

/** Liest gespeicherte Einstellungen. Unbrauchbare Werte werden ersetzt. */
export function parseSettings(text: string | null): Settings {
  try {
    const raw = JSON.parse(text ?? '') as Partial<Settings>;
    const flag = (key: 'officialOnly' | 'showTemperature' | 'showRoutes') =>
      typeof raw[key] === 'boolean' ? raw[key] : DEFAULT_SETTINGS[key];
    return {
      officialOnly: flag('officialOnly'),
      showTemperature: flag('showTemperature'),
      showRoutes: flag('showRoutes'),
      waterTypes: Array.isArray(raw.waterTypes)
        ? WATER_TYPES.filter((type) => raw.waterTypes!.includes(type))
        : DEFAULT_SETTINGS.waterTypes,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function loadSettings(): Settings {
  try {
    return parseSettings(localStorage.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_SETTINGS; // Speicher im Browser gesperrt
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ohne Speicher gelten die Einstellungen nur bis zum Schließen der App
  }
}
