/**
 * Werte, die beim Bauen über Umgebungsvariablen eingetragen werden.
 * Alle sind optional und werden von scripts/build-android.ps1 gesetzt.
 */
interface ImportMetaEnv {
  /** Adresse des Backends für die Android-App, z. B. https://projekt.web.app */
  readonly VITE_SERVER_URL?: string;
  /** "true" in der Version für den Play Store */
  readonly VITE_STORE_BUILD?: string;
  /** Link zum Formular für Rückmeldungen der Testenden */
  readonly VITE_FEEDBACK_URL?: string;
}
