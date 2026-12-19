/**
 * Begrenzung der Anfragen pro Absender.
 *
 * Ohne Begrenzung könnte jemand das Backend in einer Schleife aufrufen. Das
 * verursacht Kosten, und die externen Dienste (Photon, Valhalla) würden
 * überlastet oder sperren unseren Server.
 *
 * Gezählt wird in festen Zeitfenstern: Jeder Absender darf pro Fenster höchstens
 * `limit` Anfragen stellen. Die Zähler liegen im Arbeitsspeicher einer einzelnen
 * Instanz der Cloud Function. Laufen mehrere Instanzen, zählt jede für sich.
 * Für einen Prototyp reicht das, weil `maxInstances` die Zahl der Instanzen
 * begrenzt. Für den Dauerbetrieb siehe Firebase App Check in der README.
 */

/** Zähler eines Absenders im aktuellen Zeitfenster */
interface Counter {
  windowStart: number;
  count: number;
}

/** Ab so vielen gespeicherten Absendern werden abgelaufene Zähler gelöscht */
const CLEANUP_THRESHOLD = 1000;

export class RateLimiter {
  private readonly counters = new Map<string, Counter>();

  /**
   * @param limit höchstens so viele Anfragen pro Zeitfenster
   * @param windowMs Länge eines Zeitfensters in Millisekunden
   */
  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  /**
   * Zählt eine Anfrage von `sender` und sagt, ob sie erlaubt ist.
   * `now` lässt sich in Tests vorgeben.
   */
  allow(sender: string, now: number = Date.now()): boolean {
    this.removeExpired(now);

    const counter = this.counters.get(sender);
    // Erste Anfrage oder ein neues Zeitfenster: von vorn zählen
    if (counter === undefined || now - counter.windowStart >= this.windowMs) {
      this.counters.set(sender, { windowStart: now, count: 1 });
      return true;
    }
    if (counter.count >= this.limit) return false;
    counter.count += 1;
    return true;
  }

  /** Sekunden, bis `sender` wieder Anfragen stellen darf (für den Header Retry-After) */
  secondsUntilReset(sender: string, now: number = Date.now()): number {
    const counter = this.counters.get(sender);
    if (counter === undefined) return 0;
    const remainingMs = counter.windowStart + this.windowMs - now;
    return Math.max(0, Math.ceil(remainingMs / 1000));
  }

  /** Löscht abgelaufene Zähler, damit der Speicher nicht unbegrenzt wächst */
  private removeExpired(now: number): void {
    if (this.counters.size < CLEANUP_THRESHOLD) return;
    for (const [sender, counter] of this.counters) {
      if (now - counter.windowStart >= this.windowMs) this.counters.delete(sender);
    }
  }
}
