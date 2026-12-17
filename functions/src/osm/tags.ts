/**
 * Auswertung der OSM-Attribute ("Tags"). Ein Tag besteht aus Schlüssel und
 * Wert, z. B. highway=path für einen Pfad oder access=private für Privatgrund.
 */
import type { AccessStatus } from '../shared/api.js';

export type Tags = Record<string, string>;

/** Werte von access und foot, die das Betreten verbieten */
const FORBIDDEN = ['no', 'private', 'military', 'forestry', 'agricultural'];
/** Werte von access und foot, die das Betreten erlauben */
const ALLOWED = ['yes', 'permissive', 'designated', 'public'];

/** Wege, die man üblicherweise zu Fuß benutzen kann */
const WALKABLE = [
  'path', 'footway', 'track', 'steps', 'pedestrian', 'service',
  'residential', 'living_street', 'unclassified',
];

/** Barrieren, die man nur durch ein Tor überwinden kann */
const FENCES = [
  'fence', 'wall', 'hedge', 'retaining_wall', 'city_wall', 'guard_rail', 'wire_fence', 'ditch',
];

/** Status des Zugangs mit einer Erklärung für die App */
export interface AccessInfo {
  access: AccessStatus;
  accessNote: string;
}

/** Zugangsregel für Fußgänger. foot ist genauer als access und hat daher Vorrang. */
function footAccess(tags: Tags): string {
  return tags.foot ?? tags.access ?? '';
}

/** Ist das Betreten laut OSM verboten? */
export function isForbidden(value: string | undefined): boolean {
  return value !== undefined && FORBIDDEN.includes(value);
}

/** Übersetzt die OSM-Attribute zum Zugang in einen Status mit Erklärung */
export function describeAccess(tags: Tags): AccessInfo {
  const value = footAccess(tags);
  const fee = tags.fee === 'yes' ? ' Der Eintritt ist kostenpflichtig.' : '';

  if (isForbidden(value)) {
    return { access: 'gesperrt', accessNote: 'Laut OpenStreetMap nicht öffentlich zugänglich.' };
  }
  if (value === 'customers') {
    return { access: 'eingeschraenkt', accessNote: `Laut OpenStreetMap nur für Gäste.${fee}` };
  }
  if (value === 'permit') {
    const accessNote = `Laut OpenStreetMap nur für Personen mit Genehmigung.${fee}`;
    return { access: 'eingeschraenkt', accessNote };
  }
  if (ALLOWED.includes(value)) {
    return { access: 'frei', accessNote: `Laut OpenStreetMap öffentlich zugänglich.${fee}` };
  }
  return { access: 'unbekannt', accessNote: `Zugang in OpenStreetMap nicht angegeben.${fee}` };
}

/** Verläuft das Objekt auf dem Boden, also nicht über eine Brücke oder durch einen Tunnel? */
export function isOnGround(tags: Tags): boolean {
  const bridge = tags.bridge ?? 'no';
  const tunnel = tags.tunnel ?? 'no';
  return bridge === 'no' && tunnel === 'no';
}

/** Darf und kann man auf diesem Weg zu Fuß bis ans Ufer gehen? */
export function isWalkable(tags: Tags): boolean {
  const highway = tags.highway ?? '';
  const isFootpath = WALKABLE.includes(highway);
  const isSharedCycleway = highway === 'cycleway' && ALLOWED.includes(tags.foot ?? '');
  if (!isFootpath && !isSharedCycleway) return false;

  if (!isOnGround(tags)) return false;
  if (tags.indoor === 'yes') return false;
  if (tags.service === 'driveway') return false; // Zufahrten liegen meist auf Privatgrund

  const value = footAccess(tags);
  return !isForbidden(value) && value !== 'customers' && value !== 'permit';
}

/** Tor ohne bekannte Sperre. Ohne Angabe gilt ein Tor als offen. */
export function isOpenGate(tags: Tags): boolean {
  return !isForbidden(footAccess(tags)) && tags.locked !== 'yes';
}

/**
 * Art des Hindernisses:
 * - fest: kein Durchkommen, z. B. Gebäude oder Bahngleis
 * - zaun: Durchkommen nur an einem Tor
 * - null: kein Hindernis
 */
export function obstacleKind(tags: Tags): 'fest' | 'zaun' | null {
  if (tags.building && tags.building !== 'no') return 'fest';
  if (FENCES.includes(tags.barrier ?? '')) return 'zaun';

  const highway = tags.highway ?? '';
  const isFastRoad = highway.startsWith('motorway') || highway.startsWith('trunk');
  const isRailway = tags.railway === 'rail';
  if (isOnGround(tags) && (isFastRoad || isRailway)) return 'fest';
  return null;
}
