/**
 * Ortssuche über Photon (basiert auf OpenStreetMap). Der Aufruf läuft über das
 * Backend, damit der externe Dienst die IP-Adresse der Nutzer nicht sieht.
 */
import { z } from 'zod';
import { AUSTRIA, PHOTON_URL, SERVICE_TIMEOUT_MS, USER_AGENT } from '../config.js';
import type { LonLat, Place } from '../shared/api.js';

export const placeQuerySchema = z.string().trim().min(2).max(100);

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

export async function findPlaces(query: string): Promise<Place[]> {
  const url = new URL(PHOTON_URL);
  url.search = new URLSearchParams({
    q: query,
    lang: 'de',
    limit: '10',
    bbox: [AUSTRIA.west, AUSTRIA.south, AUSTRIA.east, AUSTRIA.north].join(','),
  }).toString();
  const response = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT },
    signal: AbortSignal.timeout(SERVICE_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`Photon: HTTP ${response.status}`);
  return toPlaces(await response.json());
}

export function toPlaces(json: unknown): Place[] {
  const places = new Map<string, Place>();
  // Städte und Gemeinden zuerst, sonst gilt die Reihenfolge von Photon
  const features = photonSchema
    .parse(json)
    .features.sort((a, b) => rank(a.properties.type) - rank(b.properties.type));
  for (const { geometry, properties: p } of features) {
    if (p.countrycode !== 'AT') continue; // Das Rechteck umfasst auch Nachbarländer
    const address = [p.street, p.housenumber].filter(Boolean).join(' ');
    const name = p.name ?? address;
    if (!name) continue;
    const town = [p.postcode, p.city].filter(Boolean).join(' ');
    const detail = [p.name ? address : '', town, p.state].filter(Boolean).join(', ');
    // Gleichlautende Vorschläge (z. B. mehrere Straßenabschnitte) nur einmal
    const key = `${name}|${detail}`;
    const position: LonLat = [geometry.coordinates[0], geometry.coordinates[1]];
    if (!places.has(key)) places.set(key, { name, detail, position });
  }
  return [...places.values()].slice(0, 6);
}

function rank(type: string | undefined): number {
  return type === 'city' ? 0 : 1;
}
