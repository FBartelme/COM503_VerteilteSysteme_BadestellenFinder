/** Aufbereitung von Werten für die Anzeige */
import type { EntryKind, ResultEntry, WaterType } from '@shared/api';

/** Bezeichnungen der Gewässertypen */
export const WATER_LABELS: Record<WaterType, string> = {
  see: 'See',
  fluss: 'Fluss',
  meer: 'Meer',
};

/** Bezeichnungen der drei Arten von Einstiegen */
export const KIND_LABELS: Record<EntryKind, string> = {
  offiziell: 'Offizielle Badestelle',
  badeort: 'Kartierter Badeort, nicht amtlich',
  zugang: 'Möglicher Einstieg aus Kartendaten',
};

/** Schreibweise für Zahlen: Komma und höchstens eine Nachkommastelle */
const NUMBER_FORMAT = new Intl.NumberFormat('de-AT', { maximumFractionDigits: 1 });

/** Schreibweise für Temperaturen: immer genau eine Nachkommastelle */
const TEMPERATURE_FORMAT = new Intl.NumberFormat('de-AT', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

/** Schreibweise für Datumsangaben, z. B. "20.08.2026" */
const DATE_FORMAT = new Intl.DateTimeFormat('de-AT', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'Europe/Vienna',
});

/** Messwerte gelten nach so vielen Tagen als möglicherweise veraltet */
const OUTDATED_AFTER_DAYS = 30;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/** Entfernung: 354 wird zu "350 m", 1240 zu "1,2 km" */
export function formatDistance(meters: number): string {
  const rounded = Math.round(meters / 10) * 10;
  if (rounded < 1000) return `${rounded} m`;
  return `${formatNumber(meters / 1000)} km`;
}

/** Dauer: 90 wird zu "2 min", 5400 zu "1 h 30 min" */
export function formatDuration(seconds: number): string {
  const totalMinutes = Math.max(1, Math.round(seconds / 60));
  if (totalMinutes < 60) return `${totalMinutes} min`;
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (minutes === 0) return `${hours} h`;
  return `${hours} h ${minutes} min`;
}

/** Datum: nimmt "2026-08-20" oder einen vollständigen Zeitstempel */
export function formatDate(iso: string): string {
  return DATE_FORMAT.format(new Date(iso));
}

/** Temperatur: 22 wird zu "22,0 °C" */
export function formatTemperature(value: number): string {
  return `${TEMPERATURE_FORMAT.format(value)} °C`;
}

/** Zahl mit höchstens einer Nachkommastelle: 2.55 wird zu "2,6" */
export function formatNumber(value: number): string {
  return NUMBER_FORMAT.format(value);
}

/** Neueste Messung, die eine Wassertemperatur enthält */
export function latestTemperature(entry: ResultEntry): { value: number; date: string } | null {
  // Die Messungen sind schon sortiert, die neueste steht vorne
  for (const { temperatureC, date } of entry.measurements) {
    if (temperatureC !== null) return { value: temperatureC, date };
  }
  return null;
}

/** Liegt die Messung mehr als 30 Tage zurück? */
export function isOutdated(date: string, now = new Date()): boolean {
  const ageInDays = (now.getTime() - new Date(date).getTime()) / MILLISECONDS_PER_DAY;
  return ageInDays > OUTDATED_AFTER_DAYS;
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
