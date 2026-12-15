/** Umwandlung der Suchergebnisse in GeoJSON für die Karte */
import type { LonLat, ResultEntry } from '@shared/api';

export function toEntryFeatures(
  entries: ResultEntry[],
  selectedId: string | null,
): GeoJSON.FeatureCollection<GeoJSON.Point> {
  return {
    type: 'FeatureCollection',
    features: entries.map((entry) => ({
      type: 'Feature',
      properties: {
        id: entry.id,
        name: entry.name,
        icon: iconFor(entry),
        best: entry.rank !== null,
        reachable: entry.walkStatus === 'ok' || entry.walkStatus === 'nicht_berechnet',
        selected: entry.id === selectedId,
        // Amtliche Badestellen liegen über den anderen
        order: entry.kind === 'offiziell' ? 2 : 1,
      },
      geometry: { type: 'Point', coordinates: entry.position },
    })),
  };
}

function iconFor(entry: ResultEntry): string {
  if (entry.kind === 'zugang') return 'punkt';
  if (entry.closure || entry.access === 'gesperrt') return 'pin-gesperrt';
  return entry.kind === 'offiziell' ? 'pin-offiziell' : 'pin-badeort';
}

/** Kreis als Vieleck, um den Suchradius in echten Metern zu zeigen */
export function circle([lon, lat]: LonLat, radiusM: number): GeoJSON.Feature<GeoJSON.Polygon> {
  const steps = 72;
  const degreesLat = radiusM / 111_320;
  const degreesLon = degreesLat / Math.cos((lat * Math.PI) / 180);
  const ring = Array.from({ length: steps + 1 }, (_, i): LonLat => {
    const angle = ((i % steps) / steps) * 2 * Math.PI;
    return [lon + degreesLon * Math.cos(angle), lat + degreesLat * Math.sin(angle)];
  });
  return { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring] } };
}
