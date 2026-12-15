/**
 * Prüft die Datei badegewaesser_db.json der AGES und wandelt sie in eigene
 * Datentypen um. Ein fehlerhafter Einzeleintrag wird abgelehnt und vermerkt,
 * ein unerwarteter Aufbau der ganzen Datei bricht den Import ab.
 */
import { geohashForLocation } from 'geofire-common';
import { z } from 'zod';
import { AUSTRIA } from '../config.js';
import type { AgesRecord } from '../domain/types.js';
import type { Measurement, WaterType, YearRating } from '../shared/api.js';

/** Zahlen kommen teils als Text, fehlende Werte als null oder leerer Text */
const optionalNumber = z
  .union([z.number(), z.string(), z.null()])
  .optional()
  .transform((value) => {
    if (value === null || value === undefined || value === '') return null;
    const number = typeof value === 'number' ? value : Number(value.replace(',', '.'));
    return Number.isFinite(number) ? number : null;
  });

/** Koordinaten sind als Text gespeichert und werden in Zahlen umgewandelt */
const coordinate = z
  .union([z.string().min(1), z.number()])
  .transform(Number)
  .refine(Number.isFinite, 'keine Zahl');

const measurementSchema = z.object({
  D: z.string(), // Datum der Probenahme, TT.MM.JJJJ
  O_E: z.string().nullish(), // "<N": Wert liegt unter der Nachweisgrenze
  E: optionalNumber, // Enterokokken
  O_EC: z.string().nullish(),
  E_C: optionalNumber, // E. coli
  W: optionalNumber, // Wassertemperatur
  S: optionalNumber, // Sichttiefe
});

const siteSchema = z
  .object({
    BADEGEWAESSERID: z.string().min(1),
    BADEGEWAESSERNAME: z.string().min(1),
    GEMEINDE: z.string().nullish(),
    LONGITUDE: coordinate,
    LATITUDE: coordinate,
    TGESPERRT: z.union([z.string(), z.number(), z.null()]).optional(),
    SPERRGRUND: z.string().nullish(),
    ENTEROKOKKEN_EINHEIT: z.string().nullish(),
    E_COLI_EINHEIT: z.string().nullish(),
    MESSWERTE: z.array(z.unknown()).nullish(),
  })
  .loose(); // QUALITAET_<Jahr> trägt das Jahr im Feldnamen und wird unten gelesen

const fileSchema = z.object({
  BUNDESLAENDER: z
    .array(z.object({ BUNDESLAND: z.string(), BADEGEWAESSER: z.array(z.unknown()) }))
    .min(1),
});

/**
 * Bedeutung der Bewertungscodes. A bis D wurden mit den Zahlen im
 * AGES-Bericht 2025 abgeglichen (251 ausgezeichnet, 7 gut, 1 ausreichend,
 * 1 mangelhaft). Andere Codes (vereinzelt F und G in älteren Jahren) sind
 * nicht dokumentiert und werden deshalb nicht gedeutet.
 */
const RATING_LABELS: Record<string, string> = {
  A: 'ausgezeichnet',
  B: 'gut',
  C: 'ausreichend',
  D: 'mangelhaft',
};

export interface AgesParseResult {
  records: AgesRecord[];
  warnings: string[];
}

export function parseAges(json: unknown): AgesParseResult {
  const file = fileSchema.parse(json);
  const records = new Map<string, AgesRecord>();
  const warnings: string[] = [];

  for (const raw of file.BUNDESLAENDER.flatMap((state) => state.BADEGEWAESSER)) {
    const parsed = siteSchema.safeParse(raw);
    if (!parsed.success) {
      const id = (raw as { BADEGEWAESSERID?: unknown } | null)?.BADEGEWAESSERID ?? 'ohne ID';
      warnings.push(`Eintrag ${id} abgelehnt: ${parsed.error.issues[0]?.message}`);
      continue;
    }
    const site = parsed.data;

    // Einzelne Einträge haben die Koordinaten 0/0 und sind nicht darstellbar
    if (!isInAustria(site.LATITUDE, site.LONGITUDE)) {
      warnings.push(
        `${site.BADEGEWAESSERNAME} (${site.BADEGEWAESSERID}) abgelehnt: ` +
          `Koordinaten ${site.LATITUDE}/${site.LONGITUDE} liegen nicht in Österreich`,
      );
      continue;
    }
    if (records.has(site.BADEGEWAESSERID)) {
      warnings.push(`${site.BADEGEWAESSERID} kommt mehrfach vor, der erste Eintrag gilt`);
      continue;
    }

    records.set(site.BADEGEWAESSERID, {
      agesId: site.BADEGEWAESSERID,
      name: site.BADEGEWAESSERNAME.trim(),
      municipality: site.GEMEINDE?.trim() ?? '',
      lat: site.LATITUDE,
      lon: site.LONGITUDE,
      geohash: geohashForLocation([site.LATITUDE, site.LONGITUDE]),
      waterType: guessWaterType(site.BADEGEWAESSERNAME),
      closure: parseClosure(site.TGESPERRT, site.SPERRGRUND),
      ratings: parseRatings(site),
      measurements: parseMeasurements(
        site.MESSWERTE ?? [],
        site.ENTEROKOKKEN_EINHEIT ?? '',
        site.E_COLI_EINHEIT ?? '',
      ),
    });
  }
  return { records: [...records.values()], warnings };
}

export function isInAustria(lat: number, lon: number): boolean {
  return (
    lat >= AUSTRIA.south && lat <= AUSTRIA.north && lon >= AUSTRIA.west && lon <= AUSTRIA.east
  );
}

/** Jeder Wert außer "0" oder leer gilt vorsichtshalber als Sperre */
function parseClosure(flag: string | number | null | undefined, reason: string | null | undefined) {
  const value = String(flag ?? '0').trim();
  if (value === '' || value === '0') return null;
  return { reason: reason?.trim() || null };
}

/** Sammelt alle Felder QUALITAET_<Jahr>, das neueste Jahr zuerst */
function parseRatings(site: Record<string, unknown>): YearRating[] {
  const ratings: YearRating[] = [];
  for (const [key, value] of Object.entries(site)) {
    const year = /^QUALITAET_(\d{4})$/.exec(key)?.[1];
    if (!year || typeof value !== 'string' || value.trim() === '') continue;
    const code = value.trim();
    ratings.push({ year: Number(year), code, label: RATING_LABELS[code] ?? `Code ${code}` });
  }
  return ratings.sort((a, b) => b.year - a.year);
}

function parseMeasurements(raw: unknown[], unitE: string, unitEc: string): Measurement[] {
  const measurements: Measurement[] = [];
  for (const item of raw) {
    const parsed = measurementSchema.safeParse(item);
    const date = parsed.success ? toIsoDate(parsed.data.D) : null;
    if (!parsed.success || !date) continue; // Ohne gültiges Datum nicht einzuordnen
    const m = parsed.data;
    measurements.push({
      date,
      temperatureC: m.W,
      visibilityM: m.S,
      enterococci: formatCount(m.E, m.O_E, unitE),
      eColi: formatCount(m.E_C, m.O_EC, unitEc),
    });
  }
  return measurements.sort((a, b) => b.date.localeCompare(a.date));
}

function formatCount(value: number | null, operator: string | null | undefined, unit: string) {
  if (value === null) return null;
  return `${operator?.startsWith('<') ? '< ' : ''}${value} ${unit}`.trim();
}

/** "20.08.2026" wird zu "2026-08-20", ungültige Angaben zu null */
export function toIsoDate(value: string): string | null {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const iso = `${match[3]}-${match[2]!.padStart(2, '0')}-${match[1]!.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  // Der Rückvergleich erkennt unmögliche Tage wie den 31.02.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
}

/**
 * Die AGES-Datei enthält keinen Gewässertyp. Fast alle Einträge sind Seen und
 * Teiche, daher gilt "see" als Standard. In den Pilotregionen wird der Typ
 * zusätzlich aus OpenStreetMap übernommen (siehe osm/derive.ts).
 */
function guessWaterType(name: string): WaterType {
  return /^neue donau/i.test(name) ? 'fluss' : 'see';
}
