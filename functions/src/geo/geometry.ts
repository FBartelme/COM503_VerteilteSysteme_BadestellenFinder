/**
 * Geometrische Hilfsfunktionen.
 *
 * Gerechnet wird auf einer gedachten ebenen Karte in Metern. Für die kleinen
 * Gebiete des Prototyps ist der Fehler durch die Erdkrümmung vernachlässigbar,
 * und Abstände lassen sich so mit einfacher Schulmathematik bestimmen.
 */
import type { LonLat } from '../shared/api.js';

/** Punkt auf der ebenen Karte, in Metern vom Bezugspunkt entfernt */
export interface Point {
  x: number;
  y: number;
}

/** Ein Breitengrad entspricht überall auf der Erde etwa 111 km */
const METERS_PER_DEGREE = 111_320;

/** Rechnet Koordinaten in ebene Meter um und wieder zurück */
export class Projection {
  /** Bezugspunkt: Er liegt auf der ebenen Karte bei x = 0 und y = 0 */
  private readonly origin: LonLat;
  /** So viele Meter entspricht ein Längengrad in dieser Gegend */
  private readonly metersPerLonDegree: number;

  /** Legt den Bezugspunkt der ebenen Karte fest */
  constructor(origin: LonLat) {
    this.origin = origin;
    // Längengrade liegen zu den Polen hin enger beisammen
    const latInRadians = (origin[1] * Math.PI) / 180;
    this.metersPerLonDegree = METERS_PER_DEGREE * Math.cos(latInRadians);
  }

  /** Wandelt [Längengrad, Breitengrad] in einen ebenen Punkt um */
  toPlane(position: LonLat): Point {
    return {
      x: (position[0] - this.origin[0]) * this.metersPerLonDegree,
      y: (position[1] - this.origin[1]) * METERS_PER_DEGREE,
    };
  }

  /** Wandelt eine ganze Linie in ebene Punkte um */
  lineToPlane(line: LonLat[]): Point[] {
    return line.map((position) => this.toPlane(position));
  }

  /** Wandelt einen ebenen Punkt zurück in [Längengrad, Breitengrad] */
  toLonLat(point: Point): LonLat {
    const lon = this.origin[0] + point.x / this.metersPerLonDegree;
    const lat = this.origin[1] + point.y / METERS_PER_DEGREE;
    return [round6(lon), round6(lat)];
  }
}

/** Rundet auf sechs Nachkommastellen. Das entspricht etwa 10 cm. */
export function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/** Abstand zwischen zwei Punkten in Metern (Satz des Pythagoras) */
export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Punkt auf der Strecke von a nach b.
 * Anteil 0 ergibt a, Anteil 1 ergibt b, Anteil 0.5 die Mitte.
 */
export function pointBetween(a: Point, b: Point, share: number): Point {
  return {
    x: a.x + (b.x - a.x) * share,
    y: a.y + (b.y - a.y) * share,
  };
}

/** Sucht auf der Strecke von a nach b die Stelle, die dem Punkt p am nächsten liegt */
export function closestOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return a; // Anfang und Ende sind derselbe Punkt

  // Anteil der Strecke, nach dem man dem Punkt p am nächsten ist
  let share = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared;
  // Die Stelle darf nicht vor dem Anfang oder hinter dem Ende liegen
  if (share < 0) share = 0;
  if (share > 1) share = 1;
  return pointBetween(a, b, share);
}

/** Schnittpunkt der Strecken a–b und c–d. Ohne Schnittpunkt ist das Ergebnis null. */
export function intersection(a: Point, b: Point, c: Point, d: Point): Point | null {
  const denominator = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (denominator === 0) return null; // Die Strecken sind parallel

  // An welcher Stelle (0 bis 1) der beiden Strecken liegt der Schnittpunkt?
  const shareAB = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / denominator;
  const shareCD = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / denominator;
  if (shareAB < 0 || shareAB > 1) return null;
  if (shareCD < 0 || shareCD > 1) return null;
  return pointBetween(a, b, shareAB);
}

/**
 * Liegt der Punkt in der Fläche?
 *
 * Man stellt sich einen Strahl vor, der vom Punkt waagrecht nach rechts geht,
 * und zählt, wie oft er den Rand kreuzt. Ist die Anzahl ungerade, liegt der
 * Punkt innen. Inseln (innere Ringe) werden dadurch von selbst ausgenommen.
 */
export function insideRings(p: Point, rings: Point[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 1; i <= ring.length; i++) {
      const a = ring[i - 1];
      const b = ring[i % ring.length]; // nach dem letzten Punkt folgt wieder der erste
      const onDifferentSides = a.y > p.y !== b.y > p.y;
      if (!onDifferentSides) continue;
      const crossingX = a.x + ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y);
      if (p.x < crossingX) inside = !inside;
    }
  }
  return inside;
}

/** Flächeninhalt eines Rings in Quadratmetern (Gaußsche Trapezformel) */
export function ringArea(ring: Point[]): number {
  let sum = 0;
  for (let i = 1; i <= ring.length; i++) {
    const a = ring[i - 1];
    const b = ring[i % ring.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}
