/**
 * Leitet aus OSM-Daten Einstiegsstellen ab:
 *
 * 1. Gewässer und ihre Uferlinien bestimmen
 * 2. Hindernisse sammeln (Gebäude, Zäune, Tore, Bahngleise, Schnellstraßen)
 * 3. kartierte Badeorte und Strände übernehmen
 * 4. Wege suchen, die in Ufernähe enden oder dorthin führen
 * 5. AGES-Badestellen um Gewässertyp, Uferpunkt und Uferverlauf ergänzen
 */
import { geohashForLocation } from 'geofire-common';
import type { AgesRecord, OsmRecord } from '../domain/types.js';
import {
  Projection,
  SegmentIndex,
  closestOnSegment,
  distance,
  insideRings,
  intersection,
  ringArea,
  type Point,
} from '../geo/geometry.js';
import { encodePolyline6 } from '../geo/polyline.js';
import type { AccessStatus, LonLat, WaterType } from '../shared/api.js';
import { toFeature, type OsmFeature } from './geojson.js';
import { matchStations, namedAfterWater, sameWater } from './match.js';
import type { OsmElement } from './overpass.js';

// --- Schwellenwerte in Metern -------------------------------------------------

/** So nah muss ein Wegende am Ufer liegen */
const DEAD_END_TO_SHORE = 25;
/** So nah muss ein vorbeiführender Weg dem Ufer kommen */
const PATH_TO_SHORE = 10;
/** Höchstabstand eines Badeortes zum Gewässer */
const BATHING_TO_SHORE = 100;
/** Höchstabstand einer AGES-Koordinate zum Ufer */
const STATION_TO_SHORE = 250;
/** Mindestabstand zwischen zwei abgeleiteten Einstiegen am selben Ufer */
const SPACING = 150;
/** Näher an einem Badeort wird kein zusätzlicher Einstieg erzeugt */
const SPACING_TO_BATHING = 80;
/** Umkreis, für den der Uferverlauf zum Einstieg gespeichert wird */
const SHORE_RADIUS = 150;
/** Abstand, in dem ein Tor als Durchgang durch einen Zaun gilt */
const GATE_WIDTH = 4;
/** Angenommene Flussbreite, wenn OSM nur eine Linie ohne Breite enthält */
const DEFAULT_RIVER_WIDTH = 10;
/** Mindestgröße für Seen mit und ohne Namen in Quadratmetern */
const MIN_AREA_NAMED = 2_000;
const MIN_AREA_UNNAMED = 10_000;

// --- Auswahl der OSM-Attribute --------------------------------------------------

/** Wasserflächen, die zum Schwimmen nicht infrage kommen */
const EXCLUDED_WATER = new Set([
  'basin', 'wastewater', 'fountain', 'reflecting_pool', 'lock', 'fish_pass',
  'fishpond', 'moat', 'ditch', 'drain', 'stream', 'stream_pool', 'pool',
]);
const RIVER_WATER = new Set(['river', 'canal', 'rapids']);

const WALKABLE = new Set([
  'path', 'footway', 'track', 'steps', 'pedestrian', 'service',
  'residential', 'living_street', 'unclassified',
]);
const FORBIDDEN = new Set(['no', 'private', 'military', 'forestry', 'agricultural']);
const ALLOWED = new Set(['yes', 'permissive', 'designated', 'public']);

const BARRIER_LINES = new Set([
  'fence', 'wall', 'hedge', 'retaining_wall', 'city_wall', 'guard_rail', 'wire_fence', 'ditch',
]);

type Tags = Record<string, string>;

interface Water {
  name: string | null;
  type: WaterType;
  /** Fläche als Ringe. Bei Flüssen, die nur als Linie erfasst sind, leer. */
  rings: Point[][];
  /** Halbe Breite bei Linien, bei Flächen 0 */
  halfWidth: number;
}

interface Shore {
  /** Uferpunkt, der dem gesuchten Ort am nächsten liegt */
  point: Point;
  distance: number;
  water: Water;
}

export interface DeriveResult {
  records: OsmRecord[];
  /** Gewässerflächen und Flusslinien als GeoJSON für Cloud Storage */
  waters: { type: 'FeatureCollection'; features: OsmFeature[] };
}

export function deriveEntries(elements: OsmElement[], stations: AgesRecord[]): DeriveResult {
  const features = elements.map(toFeature).filter((f) => f !== null);
  const origin = centerOf(features);
  if (!origin) return { records: [], waters: { type: 'FeatureCollection', features: [] } };

  const projection = new Projection(origin);
  const waters = new WaterMap(features, projection);
  const obstacles = new ObstacleMap(features, projection);

  const bathing = deduplicateBathing(findBathingPlaces(features, projection, waters), waters);
  const accesses = findAccesses(features, elements, projection, waters, obstacles, bathing);

  const toRecord = (c: Candidate): OsmRecord => {
    const [lon, lat] = projection.toLonLat(c.position);
    return {
      id: c.id,
      kind: c.kind,
      name: c.name,
      waterType: c.water.type,
      waterName: c.water.name,
      lat,
      lon,
      geohash: geohashForLocation([lat, lon]),
      access: c.access,
      accessNote: c.accessNote,
      agesId: null,
      shore: waters.shoreAround(c.position, projection),
    };
  };

  const places = bathing.map(toRecord);
  matchStations(places, stations);
  const matched = new Set(places.map((place) => place.agesId));
  const supplements = stations
    .filter((station) => !matched.has(station.agesId))
    .map((station) => supplementStation(station, projection, waters))
    .filter((c) => c !== null)
    .map(({ agesId, bankKnown, ...candidate }) => {
      const record = { ...toRecord(candidate), agesId };
      return bankKnown ? record : { ...record, shore: [] };
    });

  return {
    records: [...places, ...accesses.map(toRecord), ...supplements],
    waters: { type: 'FeatureCollection', features: waters.features },
  };
}

interface Candidate {
  id: string;
  kind: OsmRecord['kind'];
  name: string;
  position: Point;
  water: Water;
  access: AccessStatus;
  accessNote: string;
}

// --- 1. Gewässer ------------------------------------------------------------------

class WaterMap {
  readonly features: OsmFeature[] = [];
  private readonly areas: Water[] = [];
  /** Uferlinien der Flächen und Mittellinien schmaler Flüsse */
  private readonly lines = new SegmentIndex<Water>();

  constructor(features: OsmFeature[], projection: Projection) {
    const rivers: { feature: OsmFeature; line: Point[] }[] = [];

    for (const feature of features) {
      const tags = feature.properties;
      const { geometry } = feature;
      if (tags.waterway === 'river' && geometry.type === 'LineString') {
        rivers.push({ feature, line: geometry.coordinates.map((c) => projection.toPlane(c)) });
      } else if (tags.natural === 'water' && geometry.type === 'Polygon') {
        this.addArea(feature, geometry.coordinates.map((r) => r.map((c) => projection.toPlane(c))));
      }
    }
    for (const river of rivers) this.addRiver(river.feature, river.line);
  }

  private addArea(feature: OsmFeature, rings: Point[][]): void {
    const tags = feature.properties;
    if (EXCLUDED_WATER.has(tags.water ?? '')) return;
    if (FORBIDDEN.has(tags.access ?? '') || tags.intermittent === 'yes') return;

    const type: WaterType = RIVER_WATER.has(tags.water ?? '') ? 'fluss' : 'see';
    const area = Math.max(...rings.map(ringArea));
    if (type === 'see' && area < (tags.name ? MIN_AREA_NAMED : MIN_AREA_UNNAMED)) return;

    const water: Water = { name: tags.name ?? null, type, rings, halfWidth: 0 };
    this.areas.push(water);
    this.features.push(feature);
    for (const ring of rings) this.lines.addLine(ring, water);
  }

  private addRiver(feature: OsmFeature, line: Point[]): void {
    const tags = feature.properties;
    if (tags.intermittent === 'yes' || (tags.tunnel ?? 'no') !== 'no') return;
    const width = Number.parseFloat(tags.width ?? '') || DEFAULT_RIVER_WIDTH;
    const water: Water = { name: tags.name ?? null, type: 'fluss', rings: [], halfWidth: width / 2 };
    let used = false;

    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!;
      const b = line[i]!;
      // Wo der Fluss als Fläche erfasst ist oder durch einen See fließt,
      // gelten deren Ufer. Die Linie liefert dort nur den fehlenden Namen.
      const area = this.areaAt({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      if (area) {
        if (area.type === 'fluss') area.name ??= water.name;
        continue;
      }
      this.lines.add(a, b, water);
      used = true;
    }
    if (used) this.features.push(feature);
  }

  areaAt(p: Point): Water | null {
    return this.areas.find((water) => insideRings(p, water.rings)) ?? null;
  }

  /** Liegt der Punkt im Wasser? Schmale Flüsse zählen mit ihrer Breite. */
  isInWater(p: Point): boolean {
    const river = this.lines.nearest(p, 100, (water) => water.halfWidth > 0);
    if (river && river.distance < river.segment.data.halfWidth) return true;
    return this.areaAt(p) !== null;
  }

  /** Nächstgelegenes Ufer im Umkreis */
  nearestShore(p: Point, maxDistance: number, accept?: (w: Water) => boolean): Shore | null {
    let best: Shore | null = null;
    for (const segment of this.lines.near(p, p, maxDistance + 50)) {
      const water = segment.data;
      if (accept && !accept(water)) continue;
      const onLine = closestOnSegment(p, segment.a, segment.b);
      const toLine = distance(p, onLine);
      // Bei Linien liegt das Ufer um die halbe Breite neben der Mitte,
      // und zwar auf der Seite, auf der sich der Punkt befindet.
      const toShore = Math.abs(toLine - water.halfWidth);
      if (toShore > maxDistance || (best && toShore >= best.distance)) continue;
      const ratio = toLine > 0 ? water.halfWidth / toLine : 0;
      best = {
        point: {
          x: onLine.x + (p.x - onLine.x) * ratio,
          y: onLine.y + (p.y - onLine.y) * ratio,
        },
        distance: toShore,
        water,
      };
    }
    return best;
  }

  /** Verläuft die Verbindung durch ein Gewässer? */
  crosses(a: Point, b: Point): boolean {
    for (const segment of this.lines.near(a, b, 0)) {
      if (intersection(a, b, segment.a, segment.b)) return true;
    }
    return false;
  }

  /** Uferlinien im Umkreis eines Einstiegs, zusammengefasst als Polyline6 */
  shoreAround(p: Point, projection: Projection): string[] {
    const chains: LonLat[][] = [];
    for (const { a, b } of this.lines.near(p, p, SHORE_RADIUS)) {
      if (distance(p, closestOnSegment(p, a, b)) > SHORE_RADIUS) continue;
      const start = projection.toLonLat(a);
      const end = projection.toLonLat(b);
      // Aufeinanderfolgende Strecken an die bestehende Linie anhängen
      const chain = chains.find((c) => String(c.at(-1)) === String(start));
      if (chain) chain.push(end);
      else chains.push([start, end]);
    }
    return chains.map(encodePolyline6);
  }
}

// --- 2. Hindernisse ------------------------------------------------------------------

class ObstacleMap {
  private readonly lines = new SegmentIndex<'fest' | 'zaun'>();
  private readonly gates: Point[] = [];

  constructor(features: OsmFeature[], projection: Projection) {
    for (const { properties: tags, geometry } of features) {
      if (geometry.type === 'Point') {
        if (tags.barrier && isOpenGate(tags)) this.gates.push(projection.toPlane(geometry.coordinates));
        continue;
      }
      const kind = obstacleKind(tags);
      if (!kind) continue;
      const lines = geometry.type === 'Polygon' ? geometry.coordinates : [geometry.coordinates];
      for (const line of lines) this.lines.addLine(line.map((c) => projection.toPlane(c)), kind);
    }
  }

  /** Verhindert ein erfasstes Hindernis die direkte Verbindung? */
  blocks(a: Point, b: Point): boolean {
    for (const segment of this.lines.near(a, b, 0)) {
      const hit = intersection(a, b, segment.a, segment.b);
      if (!hit) continue;
      const throughGate =
        segment.data === 'zaun' && this.gates.some((gate) => distance(gate, hit) <= GATE_WIDTH);
      if (!throughGate) return true;
    }
    return false;
  }
}

function obstacleKind(tags: Tags): 'fest' | 'zaun' | null {
  if (tags.building && tags.building !== 'no') return 'fest';
  if (BARRIER_LINES.has(tags.barrier ?? '')) return 'zaun';
  const onGround = (tags.bridge ?? 'no') === 'no' && (tags.tunnel ?? 'no') === 'no';
  if (onGround && (tags.railway === 'rail' || /^(motorway|trunk)/.test(tags.highway ?? ''))) {
    return 'fest';
  }
  return null;
}

/** Tor ohne bekannte Sperre. Absperrungen ohne Angabe gelten als passierbar. */
function isOpenGate(tags: Tags): boolean {
  return !FORBIDDEN.has(tags.foot ?? tags.access ?? '') && tags.locked !== 'yes';
}

// --- 3. Kartierte Badeorte -------------------------------------------------------------

/** Vorrang bei mehrfach erfassten Badeorten: kleinere Zahl gewinnt */
function bathingPriority(tags: Tags): number | null {
  if (tags.leisure === 'bathing_place') return 0;
  if (tags.leisure === 'beach_resort') return 1;
  if (tags.leisure === 'swimming_area') return 2;
  if (tags.natural === 'beach') return 3;
  return null;
}

type BathingCandidate = Candidate & { priority: number; osmName: string | null };

function findBathingPlaces(
  features: OsmFeature[],
  projection: Projection,
  waters: WaterMap,
): BathingCandidate[] {
  const result: BathingCandidate[] = [];
  for (const feature of features) {
    const tags = feature.properties;
    const priority = bathingPriority(tags);
    if (priority === null) continue;

    const { geometry } = feature;
    const outline = (
      geometry.type === 'Point'
        ? [geometry.coordinates]
        : geometry.type === 'LineString'
          ? geometry.coordinates
          : geometry.coordinates.flat()
    ).map((c) => projection.toPlane(c));

    // Der Punkt der Fläche, der dem Ufer am nächsten liegt, dient als
    // Einstieg. Punkte an Land werden bevorzugt, weil dorthin geroutet wird.
    let best: { position: Point; shore: Shore; score: number } | null = null;
    for (const point of outline) {
      const shore = waters.nearestShore(point, BATHING_TO_SHORE);
      if (!shore) continue;
      const inWater = waters.isInWater(point);
      const score = shore.distance + (inWater ? 1000 : 0);
      if (!best || score < best.score) {
        best = { position: inWater ? shore.point : point, shore, score };
      }
    }
    if (!best) continue; // z. B. Beachvolleyballplatz oder Freibadbecken

    const water = best.shore.water;
    const fallback = tags.natural === 'beach' ? 'Strand' : 'Badeplatz';
    result.push({
      id: `osm-${feature.id.replace('/', '-')}`,
      kind: 'badeort',
      name: tags.name ?? (water.name ? `${fallback} (${water.name})` : fallback),
      osmName: tags.name ?? null,
      position: best.position,
      water,
      priority,
      ...describeAccess(tags),
    });
  }
  return result;
}

/** Derselbe Badeort ist in OSM oft mehrfach erfasst, z. B. als Strand und Badeplatz */
function deduplicateBathing(places: BathingCandidate[], waters: WaterMap): BathingCandidate[] {
  const kept: BathingCandidate[] = [];
  // Zuerst nach Art, dann benannte vor unbenannten Orten
  const sorted = [...places].sort(
    (a, b) => a.priority - b.priority || Number(!a.osmName) - Number(!b.osmName),
  );
  for (const place of sorted) {
    const duplicate = kept.some((other) => {
      const d = distance(place.position, other.position);
      const sameName = place.osmName !== null && place.osmName === other.osmName;
      const bothNamed = place.osmName !== null && other.osmName !== null;
      const limit = sameName ? 250 : bothNamed ? 15 : 60;
      return d <= limit && !separatedByWater(place.position, other.position, waters);
    });
    if (!duplicate) kept.push(place);
  }
  return kept;
}

/**
 * Liegen zwei Punkte an verschiedenen Ufern? Geprüft wird die Mitte der
 * Verbindung, da beide Punkte unmittelbar am Ufer liegen können.
 */
function separatedByWater(a: Point, b: Point, waters: WaterMap): boolean {
  return distance(a, b) > 5 && waters.isInWater({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
}

/** Übersetzt die OSM-Attribute zum Zugang in einen Status mit Erklärung */
export function describeAccess(tags: Tags): { access: AccessStatus; accessNote: string } {
  const value = tags.foot ?? tags.access ?? '';
  const fee = tags.fee === 'yes' ? ' Der Eintritt ist kostenpflichtig.' : '';
  if (FORBIDDEN.has(value)) {
    return { access: 'gesperrt', accessNote: 'Laut OpenStreetMap nicht öffentlich zugänglich.' };
  }
  if (value === 'customers' || value === 'permit') {
    const who = value === 'customers' ? 'Gäste' : 'Personen mit Genehmigung';
    return { access: 'eingeschraenkt', accessNote: `Laut OpenStreetMap nur für ${who}.${fee}` };
  }
  if (ALLOWED.has(value)) {
    return { access: 'frei', accessNote: `Laut OpenStreetMap öffentlich zugänglich.${fee}` };
  }
  return { access: 'unbekannt', accessNote: `Zugang in OpenStreetMap nicht angegeben.${fee}` };
}

// --- 4. Aus Wegen abgeleitete Einstiege ---------------------------------------------------

function findAccesses(
  features: OsmFeature[],
  elements: OsmElement[],
  projection: Projection,
  waters: WaterMap,
  obstacles: ObstacleMap,
  bathing: Candidate[],
): Candidate[] {
  const ways = new Map<string, OsmElement>();
  /** Wie viele Wegstücke treffen sich an einem Knoten? */
  const usage = new Map<number, number>();
  /** Knoten mit verschlossenem oder privatem Tor */
  const closedGates = new Set<number>();
  for (const element of elements) {
    if (element.type === 'node' && element.tags?.barrier && !isOpenGate(element.tags)) {
      closedGates.add(element.id);
    }
    if (element.type !== 'way' || !element.tags?.highway) continue;
    ways.set(`way/${element.id}`, element);
    for (const node of element.nodes ?? []) usage.set(node, (usage.get(node) ?? 0) + 1);
  }

  const found: (Candidate & { score: number })[] = [];
  for (const feature of features) {
    const way = ways.get(feature.id);
    if (!way?.nodes || feature.geometry.type !== 'LineString' || !isWalkable(feature.properties)) {
      continue;
    }
    // Ein Weg mit gesperrtem Tor führt möglicherweise nicht bis zum Ufer
    if (way.nodes.some((node) => closedGates.has(node))) continue;

    const line = feature.geometry.coordinates.map((c) => projection.toPlane(c));
    const add = (position: Point, shore: Shore, suffix: string, deadEnd: boolean): void => {
      const status = describeAccess(feature.properties);
      const where = shore.water.name ?? (shore.water.type === 'fluss' ? 'Fluss' : 'See');
      found.push({
        id: `osm-way-${way.id}-${suffix}`,
        kind: 'zugang',
        name: `Möglicher Einstieg (${where})`,
        position,
        water: shore.water,
        access: status.access,
        accessNote:
          (deadEnd ? 'Ein Weg endet am Ufer. ' : 'Ein Weg führt ans Ufer. ') +
          'Ob man dort ins Wasser darf, ist nicht bekannt.',
        // Wegenden sind aussagekräftiger als vorbeiführende Wege
        score: shore.distance + (deadEnd ? 0 : 100),
      });
    };

    // a) Wegende ohne Anschluss in Ufernähe
    let hasDeadEnd = false;
    for (const index of [0, line.length - 1]) {
      const node = way.nodes[index === 0 ? 0 : way.nodes.length - 1]!;
      if (usage.get(node) !== 1) continue;
      const shore = reachableShore(line[index]!, DEAD_END_TO_SHORE, waters, obstacles);
      if (!shore) continue;
      add(line[index]!, shore, `ende-${node}`, true);
      hasDeadEnd = true;
    }
    if (hasDeadEnd) continue;

    // b) sonst die Stelle des Weges, die dem Ufer am nächsten kommt
    let best: { position: Point; shore: Shore } | null = null;
    for (const position of samplePoints(line, 3)) {
      const shore = reachableShore(position, best?.shore.distance ?? PATH_TO_SHORE, waters, obstacles);
      if (shore && (!best || shore.distance < best.shore.distance)) best = { position, shore };
    }
    if (best) add(best.position, best.shore, 'ufer', false);
  }

  // Die besten Einstiege behalten und zu nahe Nachbarn am selben Ufer weglassen
  const kept: Candidate[] = [];
  for (const candidate of found.sort((a, b) => a.score - b.score)) {
    const tooClose = (other: Candidate, limit: number) =>
      distance(candidate.position, other.position) < limit &&
      !separatedByWater(candidate.position, other.position, waters);
    if (bathing.some((place) => tooClose(place, SPACING_TO_BATHING))) continue;
    if (kept.some((other) => tooClose(other, SPACING))) continue;
    const { score: _score, ...entry } = candidate;
    kept.push(entry);
  }
  return kept;
}

/** Ufer, das vom Punkt aus ohne erfasstes Hindernis erreichbar ist */
function reachableShore(
  p: Point,
  maxDistance: number,
  waters: WaterMap,
  obstacles: ObstacleMap,
): Shore | null {
  const shore = waters.nearestShore(p, maxDistance);
  if (!shore || waters.isInWater(p)) return null;
  // Kurz vor dem Ufer enden, sonst würde die Uferlinie selbst als Schnitt zählen
  const end = {
    x: p.x + (shore.point.x - p.x) * 0.98,
    y: p.y + (shore.point.y - p.y) * 0.98,
  };
  return waters.crosses(p, end) || obstacles.blocks(p, shore.point) ? null : shore;
}

function isWalkable(tags: Tags): boolean {
  const highway = tags.highway ?? '';
  const footAllowed = ALLOWED.has(tags.foot ?? '');
  if (!WALKABLE.has(highway) && !(highway === 'cycleway' && footAllowed)) return false;
  if ((tags.bridge ?? 'no') !== 'no' || (tags.tunnel ?? 'no') !== 'no') return false;
  if (tags.indoor === 'yes' || tags.service === 'driveway') return false; // meist Privatgrund
  const value = tags.foot ?? tags.access ?? '';
  return !FORBIDDEN.has(value) && value !== 'customers' && value !== 'permit';
}

/** Punkte entlang einer Linie in höchstens `step` Metern Abstand */
function* samplePoints(line: Point[], step: number): Generator<Point> {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const count = Math.max(1, Math.ceil(distance(a, b) / step));
    for (let k = i === 1 ? 0 : 1; k <= count; k++) {
      yield { x: a.x + ((b.x - a.x) * k) / count, y: a.y + ((b.y - a.y) * k) / count };
    }
  }
}

// --- 5. AGES-Badestellen ergänzen -------------------------------------------------------------

/**
 * AGES-Koordinaten liegen häufig mitten im Wasser. Für die Wegberechnung wird
 * deshalb der nächste Uferpunkt des passenden Gewässers verwendet. Welches Ufer
 * gemeint ist, lässt sich dann nicht sagen (bankKnown = false), und die
 * Uferseite wird bei der Suche als ungeprüft ausgewiesen.
 */
function supplementStation(
  station: AgesRecord,
  projection: Projection,
  waters: WaterMap,
): (Candidate & { agesId: string; bankKnown: boolean }) | null {
  const point = projection.toPlane([station.lon, station.lat]);
  const find = (matches: typeof sameWater) =>
    waters.nearestShore(point, STATION_TO_SHORE, (water) => matches(station.name, water.name));
  const shore = find(sameWater) ?? find(namedAfterWater);
  if (!shore) return null;
  const inWater = waters.isInWater(point);
  return {
    bankKnown: !inWater,
    id: `station-${station.agesId}`,
    agesId: station.agesId,
    kind: 'messstelle',
    name: station.name,
    position: inWater ? shore.point : point,
    water: shore.water,
    access: 'unbekannt',
    accessNote: 'Amtliche Badestelle. Zugang in OpenStreetMap nicht angegeben.',
  };
}

/** Mittelpunkt aller Objekte als Bezugspunkt der ebenen Näherung */
function centerOf(features: OsmFeature[]): LonLat | null {
  const points = features.map(({ geometry }): LonLat => {
    if (geometry.type === 'Point') return geometry.coordinates;
    return geometry.type === 'LineString' ? geometry.coordinates[0]! : geometry.coordinates[0]![0]!;
  });
  if (points.length === 0) return null;
  // Median statt Mittelwert: unempfindlich gegen weit entfernte Teile langer Flüsse
  const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!;
  return [median(points.map((p) => p[0])), median(points.map((p) => p[1]))];
}
