/**
 * Ortssuche über Photon (basiert auf OpenStreetMap). Der Aufruf läuft über das
 * Backend, damit der externe Dienst die IP-Adresse der Nutzer nicht sieht.
 */
import { z } from 'zod';
import { AUSTRIA, PHOTON_URL, SERVICE_TIMEOUT_MS, USER_AGENT } from '../config.js';
import type { Place } from '../shared/api.js';

/** Prüfung der Eingabe: zwischen 2 und 100 Zeichen */
export const placeQuerySchema = z.string().trim().min(2).max(100);

/** Aufbau der Antwort von Photon */
const photonSchema = z.object({
  features: z.array(
    z.object({
      geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
      properties: z.object({
        name: z.string().optional(),
        street: z.string().optional(),
        housenumber: z.string().optional(),
        postcode: z.string().optional(),
        city: z.string().optional(),
        state: z.string().optional(),
        countrycode: z.string().optional(),
        /** Art des Treffers, "city" steht für Städte und Gemeinden */
        type: z.string().optional(),
      }),
    }),
  ),
});

type PhotonFeature = z.infer<typeof photonSchema>['features'][number];

/** So viele Vorschläge zeigt die App höchstens an */
const MAX_PLACES = 6;

/** Fragt Photon nach Orten in Österreich, die zur Eingabe passen */
export async function findPlaces(query: string): Promise<Place[]> {
  const url = new URL(PHOTON_URL);
  url.searchParams.set('q', query);
  url.searchParams.set('lang', 'de');
  url.searchParams.set('limit', '10');
  const { west, south, east, north } = AUSTRIA;
  url.searchParams.set('bbox', `${west},${south},${east},${north}`);

  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(SERVICE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Photon: HTTP ${response.status}`);
  return toPlaces(await response.json());
}

/** Wandelt die Antwort von Photon in eine kurze Liste ohne Wiederholungen um */
export function toPlaces(json: unknown): Place[] {
  const { features } = photonSchema.parse(json);
  // Städte und Gemeinden zuerst, sonst gilt die Reihenfolge von Photon
  const cities = features.filter((feature) => feature.properties.type === 'city');
  const others = features.filter((feature) => feature.properties.type !== 'city');

  const places: Place[] = [];
  for (const feature of [...cities, ...others]) {
    const place = toPlace(feature);
    if (place === null) continue;
    // Mehrere Abschnitte derselben Straße haben gleichlautende Einträge
    const isKnown = places.some(
      (other) => other.name === place.name && other.detail === place.detail,
    );
    if (!isKnown) places.push(place);
  }
  return places.slice(0, MAX_PLACES);
}

/** Wandelt einen einzelnen Treffer um. Unbrauchbare Treffer ergeben null. */
function toPlace(feature: PhotonFeature): Place | null {
  const { name, street, housenumber, postcode, city, state, countrycode } = feature.properties;
  if (countrycode !== 'AT') return null; // Das Suchrechteck umfasst auch Nachbarländer

  const address = joinParts([street, housenumber], ' ');
  const town = joinParts([postcode, city], ' ');
  const position = feature.geometry.coordinates;
  if (name) return { name, detail: joinParts([address, town, state], ', '), position };
  if (address) return { name: address, detail: joinParts([town, state], ', '), position };
  return null;
}

/** Verbindet alle vorhandenen Teile mit einem Trennzeichen */
function joinParts(parts: (string | undefined)[], separator: string): string {
  return parts.filter((part) => part !== undefined && part !== '').join(separator);
}
