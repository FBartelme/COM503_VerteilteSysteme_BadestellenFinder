/**
 * Räumliches Verzeichnis für Strecken.
 *
 * Eine Region enthält sehr viele Uferlinien, Zäune und Hauswände. Damit nicht
 * jede Abfrage alle Strecken durchsuchen muss, wird die Karte in Quadrate
 * geteilt. Zu jedem Quadrat ist gespeichert, welche Strecken es berühren.
 */
import { closestOnSegment, distance, type Point } from './geometry.js';

/** Strecke von a nach b mit einer beliebigen Zusatzangabe, z. B. dem Gewässer */
export interface Segment<T> {
  a: Point;
  b: Point;
  data: T;
}

/** Seitenlänge eines Quadrats in Metern */
const CELL_SIZE_M = 50;

/** Verzeichnis von Strecken. T ist der Typ der Zusatzangabe. */
export class SegmentIndex<T> {
  /** Schlüssel ist die Nummer des Quadrats, z. B. "3:-7" */
  private readonly cells = new Map<string, Segment<T>[]>();

  /** Nimmt eine einzelne Strecke auf */
  add(a: Point, b: Point, data: T): void {
    const segment: Segment<T> = { a, b, data };
    for (const key of cellKeys(a, b, 0)) {
      const cell = this.cells.get(key);
      if (cell) {
        cell.push(segment);
      } else {
        this.cells.set(key, [segment]);
      }
    }
  }

  /** Nimmt alle Teilstrecken einer Linie auf */
  addLine(line: Point[], data: T): void {
    for (let i = 1; i < line.length; i++) {
      this.add(line[i - 1], line[i], data);
    }
  }

  /**
   * Liefert alle Strecken, die im Umkreis der Strecke a–b liegen könnten.
   * Die Auswahl ist grob, der genaue Abstand muss danach geprüft werden.
   */
  near(a: Point, b: Point, margin: number): Set<Segment<T>> {
    const found = new Set<Segment<T>>(); // Set: jede Strecke nur einmal
    for (const key of cellKeys(a, b, margin)) {
      for (const segment of this.cells.get(key) ?? []) {
        found.add(segment);
      }
    }
    return found;
  }

  /** Liefert nur die Strecken, deren Abstand zum Punkt höchstens maxDistance beträgt */
  within(p: Point, maxDistance: number): Segment<T>[] {
    const result: Segment<T>[] = [];
    for (const segment of this.near(p, p, maxDistance)) {
      const closest = closestOnSegment(p, segment.a, segment.b);
      if (distance(p, closest) <= maxDistance) result.push(segment);
    }
    return result;
  }
}

/** Nummern aller Quadrate, die das Rechteck um die Strecke a–b berührt */
function cellKeys(a: Point, b: Point, margin: number): string[] {
  const left = cellNumber(Math.min(a.x, b.x) - margin);
  const right = cellNumber(Math.max(a.x, b.x) + margin);
  const bottom = cellNumber(Math.min(a.y, b.y) - margin);
  const top = cellNumber(Math.max(a.y, b.y) + margin);

  const keys: string[] = [];
  for (let x = left; x <= right; x++) {
    for (let y = bottom; y <= top; y++) {
      keys.push(`${x}:${y}`);
    }
  }
  return keys;
}

/** In der wievielten Spalte oder Zeile liegt dieser Wert? */
function cellNumber(meters: number): number {
  return Math.floor(meters / CELL_SIZE_M);
}
