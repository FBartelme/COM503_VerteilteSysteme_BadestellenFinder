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
  .transform((value) => toNumberOrNull(value));

/** Wandelt "22,4" in 22.4 um. Fehlende oder unlesbare Werte werden zu null. */
function toNumberOrNull(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  const number = typeof value === 'number' ? value : Number(value.replace(',', '.'));
  return Number.isFinite(number) ? number : null;
}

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

type AgesSite = z.infer<typeof siteSchema>;

export interface AgesParseResult {
  records: AgesRecord[];
  /** Hinweise zu abgelehnten Einträgen */
  warnings: string[];
}

/** Liest alle Badestellen aus der AGES-Datei */
export function parseAges(json: unknown): AgesParseResult {
  const file = fileSchema.parse(json);
  const records = new Map<string, AgesRecord>();
  const warnings: string[] = [];

  for (const state of file.BUNDESLAENDER) {
    for (const rawSite of state.BADEGEWAESSER) {
      const parsed = siteSchema.safeParse(rawSite);
      if (!parsed.success) {
        const reason = parsed.error.issues[0].message;
        warnings.push(`Eintrag ${idOf(rawSite)} abgelehnt: ${reason}`);
        continue;
      }
      const site = parsed.data;
      const problem = findProblem(site, records);
      if (problem) {
        warnings.push(problem);
        continue;
      }
      records.set(site.BADEGEWAESSERID, toRecord(site));
    }
  }
  return { records: [...records.values()], warnings };
}

/** ID eines Eintrags für die Fehlermeldung, auch wenn der Eintrag sonst unlesbar ist */
function idOf(rawSite: unknown): string {
  const site = rawSite as { BADEGEWAESSERID?: unknown } | null;
  return String(site?.BADEGEWAESSERID ?? 'ohne ID');
}

/** Beschreibt, warum ein lesbarer Eintrag trotzdem nicht verwendbar ist, sonst null */
function findProblem(site: AgesSite, records: Map<string, AgesRecord>): string | null {
  const id = site.BADEGEWAESSERID;
  // Einzelne Einträge haben die Koordinaten 0/0 und sind nicht darstellbar
  if (!isInAustria(site.LATITUDE, site.LONGITUDE)) {
    const position = `${site.LATITUDE}/${site.LONGITUDE}`;
    return `${site.BADEGEWAESSERNAME} (${id}) abgelehnt: Koordinaten ${position} liegen nicht in Österreich`;
  }
  if (records.has(id)) return `${id} kommt mehrfach vor, der erste Eintrag gilt`;
  return null;
}

/** Wandelt einen geprüften Eintrag in den Datensatz der App um */
function toRecord(site: AgesSite): AgesRecord {
  return {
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
  };
}

/** Liegen die Koordinaten im Rechteck um Österreich? */
export function isInAustria(lat: number, lon: number): boolean {
  const latFits = lat >= AUSTRIA.south && lat <= AUSTRIA.north;
  const lonFits = lon >= AUSTRIA.west && lon <= AUSTRIA.east;
  return latFits && lonFits;
}

/** Liest die Sperre. Jeder Wert außer "0" oder leer gilt vorsichtshalber als Sperre. */
function parseClosure(
  flag: string | number | null | undefined,
  reason: string | null | undefined,
): AgesRecord['closure'] {
  const value = String(flag ?? '0').trim();
  if (value === '' || value === '0') return null;
  return { reason: reason?.trim() || null };
}

/** Sammelt alle Felder QUALITAET_<Jahr>, das neueste Jahr zuerst */
function parseRatings(site: Record<string, unknown>): YearRating[] {
  const ratings: YearRating[] = [];
  for (const [key, value] of Object.entries(site)) {
    const match = /^QUALITAET_(\d{4})$/.exec(key);
    if (!match) continue;
    if (typeof value !== 'string' || value.trim() === '') continue;
    const code = value.trim();
    ratings.push({
      year: Number(match[1]),
      code,
      label: RATING_LABELS[code] ?? `Code ${code}`,
    });
  }
  return ratings.sort((a, b) => b.year - a.year);
}

/** Liest alle Messungen mit gültigem Datum, die neueste zuerst */
function parseMeasurements(
  rawMeasurements: unknown[],
  unitEnterococci: string,
  unitEColi: string,
): Measurement[] {
  const measurements: Measurement[] = [];
  for (const raw of rawMeasurements) {
    const parsed = measurementSchema.safeParse(raw);
    if (!parsed.success) continue;
    const data = parsed.data;
    const date = toIsoDate(data.D);
    if (date === null) continue; // Ohne gültiges Datum nicht einzuordnen
    measurements.push({
      date,
      temperatureC: data.W,
      visibilityM: data.S,
      enterococci: formatCount(data.E, data.O_E, unitEnterococci),
      eColi: formatCount(data.E_C, data.O_EC, unitEColi),
    });
  }
  return measurements.sort((a, b) => b.date.localeCompare(a.date));
}

/** Setzt einen Messwert mit Einheit zusammen, z. B. "< 15 KBE/100ml" */
function formatCount(
  value: number | null,
  operator: string | null | undefined,
  unit: string,
): string | null {
  if (value === null) return null;
  const isBelowLimit = operator?.startsWith('<') ?? false;
  const prefix = isBelowLimit ? '< ' : '';
  return `${prefix}${value} ${unit}`.trim();
}

/** "20.08.2026" wird zu "2026-08-20", ungültige Angaben zu null */
export function toIsoDate(value: string): string | null {
  const match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const day = match[1].padStart(2, '0');
  const month = match[2].padStart(2, '0');
  const isoDate = `${match[3]}-${month}-${day}`;

  const date = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  // Aus dem 31.02. macht JavaScript den 3. März. Der Vergleich erkennt das.
  return date.toISOString().startsWith(isoDate) ? isoDate : null;
}

/**
 * Bestimmt den Gewässertyp aus dem Namen. Die AGES-Datei enthält ihn nicht.
 * Fast alle Einträge sind Seen und Teiche, daher gilt "see" als Standard. In den
 * Pilotregionen wird der Typ aus OpenStreetMap übernommen (siehe osm/stations.ts).
 */
function guessWaterType(name: string): WaterType {
  return name.toLowerCase().startsWith('neue donau') ? 'fluss' : 'see';
}
