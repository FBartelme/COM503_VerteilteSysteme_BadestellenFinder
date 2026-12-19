/**
 * Einstellungen, die beim Bauen festgelegt werden (siehe scripts/build-android.ps1).
 *
 * Vite ersetzt `import.meta.env.VITE_...` beim Bauen durch den jeweiligen Wert.
 * Die Werte werden über Funktionen gelesen, damit Tests sie ändern können.
 */
import { safeHttpsUrl } from '../utils/links';

/**
 * true in der Version für den Play Store. Dort ist die Server-Adresse fest
 * eingebaut und lässt sich in den Einstellungen nicht ändern.
 */
export function isStoreBuild(): boolean {
  return import.meta.env.VITE_STORE_BUILD === 'true';
}

/** Link zum Formular für Rückmeldungen der Testenden, oder null, wenn es keines gibt */
export function feedbackUrl(): string | null {
  return safeHttpsUrl(import.meta.env.VITE_FEEDBACK_URL);
}
