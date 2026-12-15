/** Aufbereitung von Werten für die Anzeige */
import type { ResultEntry, WaterType } from '@shared/api';

export const WATER_LABELS: Record<WaterType, string> = {
  see: 'See',
  fluss: 'Fluss',
  meer: 'Meer',
};

export const KIND_LABELS: Record<ResultEntry['kind'], string> = {
  offiziell: 'Offizielle Badestelle',
  badeort: 'Kartierter Badeort, nicht amtlich',
  zugang: 'Möglicher Einstieg aus Kartendaten',
};

const NUMBER = new Intl.NumberFormat('de-AT', { maximumFractionDigits: 1 });

/** 354 wird zu "350 m", 1240 zu "1,2 km" */
export function formatDistance(meters: number): string {
  return meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${NUMBER.format(meters / 1000)} km`;
}

export function formatDuration(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return rest === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${rest} min`;
}

/** Nimmt "2026-08-20" oder einen vollständigen Zeitstempel */
export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat('de-AT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Europe/Vienna',
  }).format(new Date(iso));
}

export function formatTemperature(value: number): string {
  return `${new Intl.NumberFormat('de-AT', { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value)} °C`;
}

export function formatNumber(value: number): string {
  return NUMBER.format(value);
}

/** Neueste Messung, die eine Wassertemperatur enthält */
export function latestTemperature(entry: ResultEntry): { value: number; date: string } | null {
  const measurement = entry.measurements.find((m) => m.temperatureC !== null);
  return measurement ? { value: measurement.temperatureC!, date: measurement.date } : null;
}

/** Messwerte gelten nach 30 Tagen als möglicherweise veraltet */
export function isOutdated(date: string, now = new Date()): boolean {
  return now.getTime() - new Date(date).getTime() > 30 * 24 * 60 * 60 * 1000;
}

/** Erklärung, warum zu einem Einstieg keine Gehzeit angezeigt wird */
export function walkStatusText(entry: ResultEntry): string | null {
  switch (entry.walkStatus) {
    case 'ok':
      return null;
    case 'nicht_erreichbar':
      return 'Kein Fußweg gefunden';
    case 'falsches_ufer':
      return 'Kein Fußweg bis an dieses Ufer';
    case 'nicht_berechnet':
      return 'Fußweg nicht berechnet';
  }
}
