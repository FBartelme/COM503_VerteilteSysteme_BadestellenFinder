/**
 * Geometrische Hilfsfunktionen.
 *
 * Gerechnet wird in einer ebenen Näherung in Metern. Für die kleinen Gebiete
 * des Prototyps ist der Fehler vernachlässigbar, und Abstände sowie Schnitte
 * lassen sich damit einfach und schnell bestimmen.
 */
import type { LonLat } from '../shared/api.js';

/** Punkt in Metern relativ zu einem Bezugspunkt */
export interface Point {
  x: number;
  y: number;
}

const METERS_PER_DEGREE = 111_320;

/** Wandelt Koordinaten in ebene Meter um und zurück */
export class Projection {
  private readonly scaleX: number;

  constructor(private readonly origin: LonLat) {
    // Längengrade liegen zu den Polen hin enger beisammen
    this.scaleX = METERS_PER_DEGREE * Math.cos((origin[1] * Math.PI) / 180);
  }

  toPlane([lon, lat]: LonLat): Point {
    return {
      x: (lon - this.origin[0]) * this.scaleX,
      y: (lat - this.origin[1]) * METERS_PER_DEGREE,
    };
  }

  toLonLat({ x, y }: Point): LonLat {
    return [
      round6(this.origin[0] + x / this.scaleX),
      round6(this.origin[1] + y / METERS_PER_DEGREE),
    ];
  }
}

/** Sechs Nachkommastellen entsprechen etwa 10 cm und genügen hier */
export function round6(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Nächstgelegener Punkt auf der Strecke a–b */
export function closestOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) return a;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSquared));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** Schnittpunkt der Strecken a–b und c–d, sonst null */
export function intersection(a: Point, b: Point, c: Point, d: Point): Point | null {
  const denominator = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
  if (denominator === 0) return null; // parallel
  const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / denominator;
  const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / denominator;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
}

/**
 * Liegt der Punkt in der Fläche? Es werden die Kreuzungen eines gedachten
 * Strahls mit allen Ringen gezählt. Innere Ringe (Inseln) heben sich dabei
 * von selbst auf.
 */
export function insideRings(p: Point, rings: Point[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!;
      const b = ring[j]!;
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
        inside = !inside;
      }
    }
  }
  return inside;
}

/** Flächeninhalt eines Rings in Quadratmetern */
export function ringArea(ring: Point[]): number {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    sum += ring[j]!.x * ring[i]!.y - ring[i]!.x * ring[j]!.y;
  }
  return Math.abs(sum) / 2;
}

export interface Segment<T> {
  a: Point;
  b: Point;
  data: T;
}

/**
 * Räumlicher Index: Strecken werden in ein Raster einsortiert, damit nicht
 * jede Abfrage alle Strecken der Region durchsuchen muss.
 */
export class SegmentIndex<T> {
  private readonly cells = new Map<string, Segment<T>[]>();

  constructor(private readonly cellSize = 50) {}

  add(a: Point, b: Point, data: T): void {
    const segment = { a, b, data };
    for (const key of this.keys(a, b, 0)) {
      const cell = this.cells.get(key);
      if (cell) cell.push(segment);
      else this.cells.set(key, [segment]);
    }
  }

  addLine(line: Point[], data: T): void {
    for (let i = 1; i < line.length; i++) this.add(line[i - 1]!, line[i]!, data);
  }

  /** Alle Strecken, die im Umkreis der Strecke a–b liegen könnten */
  near(a: Point, b: Point, margin: number): Set<Segment<T>> {
    const found = new Set<Segment<T>>();
    for (const key of this.keys(a, b, margin)) {
      for (const segment of this.cells.get(key) ?? []) found.add(segment);
    }
    return found;
  }

  /** Nächstgelegene Strecke innerhalb von maxDistance */
  nearest(p: Point, maxDistance: number, accept: (data: T) => boolean = () => true) {
    let best: { point: Point; distance: number; segment: Segment<T> } | null = null;
    for (const segment of this.near(p, p, maxDistance)) {
      if (!accept(segment.data)) continue;
      const point = closestOnSegment(p, segment.a, segment.b);
      const d = distance(p, point);
      if (d <= maxDistance && (!best || d < best.distance)) best = { point, distance: d, segment };
    }
    return best;
  }

  /** Rasterzellen, die vom umgebenden Rechteck der Strecke berührt werden */
  private *keys(a: Point, b: Point, margin: number): Generator<string> {
    const cell = (v: number) => Math.floor(v / this.cellSize);
    const x1 = cell(Math.min(a.x, b.x) - margin);
    const x2 = cell(Math.max(a.x, b.x) + margin);
    const y1 = cell(Math.min(a.y, b.y) - margin);
    const y2 = cell(Math.max(a.y, b.y) + margin);
    for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) yield `${x}:${y}`;
  }
}
