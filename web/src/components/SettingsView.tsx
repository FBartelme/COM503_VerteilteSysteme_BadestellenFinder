/** Einstellungen nach dem Mockup des Konzepts */
import { useState, type FormEvent } from 'react';
import type { WaterType } from '@shared/api';
import { Icon, type IconName } from './Icons';
import { isAndroidApp } from '../services/android';
import { isServerReachable } from '../services/api';
import { feedbackUrl, isStoreBuild } from '../services/buildConfig';
import { getServerUrl, normalizeServerUrl, saveServerUrl } from '../services/server';
import type { Settings } from '../services/settings';

interface Props {
  settings: Settings;
  onChange: (settings: Settings) => void;
}

/** Ansicht mit allen Einstellungen. Änderungen gelten sofort. */
export function SettingsView({ settings, onChange }: Props) {
  /** Schaltet einen Gewässertyp ein oder aus */
  function toggleWater(type: WaterType) {
    let waterTypes: WaterType[];
    if (settings.waterTypes.includes(type)) {
      waterTypes = settings.waterTypes.filter((other) => other !== type);
    } else {
      waterTypes = [...settings.waterTypes, type];
    }
    onChange({ ...settings, waterTypes });
  }

  return (
    <div className="settings">
      <h1>
        <Icon name="settings" /> Einstellungen
      </h1>

      <fieldset>
        <legend>
          <Icon name="pin" /> Anzuzeigende Orte
        </legend>
        <Option
          type="radio"
          icon="swimmer"
          title="Offizielle Badestellen"
          text="Nur Badestellen aus der amtlichen AGES-Liste"
          checked={settings.officialOnly}
          onChange={() => onChange({ ...settings, officialOnly: true })}
        />
        <Option
          type="radio"
          icon="drop"
          title="Alle Gewässer in der Nähe"
          text="Auch kartierte Badeorte und mögliche Einstiege aus OpenStreetMap"
          checked={!settings.officialOnly}
          onChange={() => onChange({ ...settings, officialOnly: false })}
        />
      </fieldset>

      <fieldset>
        <legend>
          <Icon name="waves" /> Gewässertypen
        </legend>
        <Option
          type="checkbox"
          icon="mountain"
          title="See"
          text="Stehende Gewässer wie Seen und Teiche"
          checked={settings.waterTypes.includes('see')}
          onChange={() => toggleWater('see')}
        />
        <Option
          type="checkbox"
          icon="waves"
          title="Meer"
          text="Für spätere Länder, in Österreich ohne Treffer"
          checked={settings.waterTypes.includes('meer')}
          onChange={() => toggleWater('meer')}
        />
        <Option
          type="checkbox"
          icon="river"
          title="Fluss"
          text="Fließgewässer"
          checked={settings.waterTypes.includes('fluss')}
          onChange={() => toggleWater('fluss')}
        />
        {settings.waterTypes.length === 0 && (
          <p className="notice">Ohne Gewässertyp werden keine Einstiege gefunden.</p>
        )}
      </fieldset>

      <fieldset>
        <legend>
          <Icon name="pin" /> Anzeige
        </legend>
        <Option
          type="switch"
          icon="temperature"
          title="Temperatur anzeigen"
          text="Zuletzt gemessene Wassertemperatur mit Datum"
          checked={settings.showTemperature}
          onChange={(checked) => onChange({ ...settings, showTemperature: checked })}
        />
        <Option
          type="switch"
          icon="walk"
          title="Zugänge anzeigen"
          text="Fußwege zu den zwei schnellsten Einstiegen einblenden"
          checked={settings.showRoutes}
          onChange={(checked) => onChange({ ...settings, showRoutes: checked })}
        />
      </fieldset>

      {isAndroidApp() && !isStoreBuild() && <ServerSettings />}
      <AboutSection />
    </div>
  );
}

/** Hinweis auf die Testversion mit Links zu Datenschutz und Rückmeldung */
export function AboutSection() {
  const feedback = feedbackUrl();
  return (
    <fieldset>
      <legend>
        <Icon name="warning" /> Über die App
      </legend>
      <div className="about">
        <p>
          Testversion. Ob Baden an einer Stelle sicher ist, entscheidest du selbst vor Ort:
          Strömung, Verbote und Wasserqualität können sich jederzeit ändern.
        </p>
        <ul>
          <li>
            {/* Die Seite liegt beim Backend, in der Android-App also auf dem Server */}
            <a href={`${getServerUrl()}/datenschutz.html`} target="_blank" rel="noreferrer">
              Datenschutzerklärung
            </a>
          </li>
          {feedback && (
            <li>
              <a href={feedback} target="_blank" rel="noreferrer">
                Rückmeldung geben
              </a>
            </li>
          )}
        </ul>
      </div>
    </fieldset>
  );
}

interface OptionProps {
  type: 'radio' | 'checkbox' | 'switch';
  icon: IconName;
  title: string;
  text: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

/** Eine Zeile mit Symbol, Beschreibung und Auswahlfeld */
function Option({ type, icon, title, text, checked, onChange }: OptionProps) {
  // Ein Schalter ist technisch ein Kontrollkästchen mit anderem Aussehen
  const isSwitch = type === 'switch';
  return (
    <label className="option">
      <span className="badge">
        <Icon name={icon} />
      </span>
      <span className="option-text">
        <strong>{title}</strong>
        <small>{text}</small>
      </span>
      <input
        type={isSwitch ? 'checkbox' : type}
        role={isSwitch ? 'switch' : undefined}
        className={isSwitch ? 'toggle' : undefined}
        name={type === 'radio' ? 'orte' : undefined}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/** Adresse des Backends. Wird nur in der Android-App gebraucht und angezeigt. */
export function ServerSettings() {
  const [address, setAddress] = useState(getServerUrl);
  const [message, setMessage] = useState('');
  const [testing, setTesting] = useState(false);

  /** Speichert die Adresse und prüft, ob das Backend dort antwortet */
  async function handleSubmit(event: FormEvent) {
    event.preventDefault(); // Die Seite soll nicht neu laden
    const url = normalizeServerUrl(address);
    if (url === null) {
      setMessage('Das ist keine gültige Adresse. Beispiel: 192.168.0.10');
      return;
    }
    setAddress(url);
    saveServerUrl(url);

    setTesting(true);
    setMessage('Verbindung wird geprüft …');
    const isReachable = await isServerReachable(url);
    setTesting(false);
    setMessage(
      isReachable
        ? 'Verbunden. Die Adresse ist gespeichert.'
        : 'Gespeichert, aber der Server antwortet nicht. Läuft das Start-Skript am Rechner, und sind beide Geräte im selben WLAN?',
    );
  }

  return (
    <fieldset>
      <legend>
        <Icon name="settings" /> Server
      </legend>
      <form className="server" onSubmit={handleSubmit}>
        <label htmlFor="server">
          Adresse des Rechners, auf dem das Backend läuft. Das Start-Skript zeigt sie an.
        </label>
        <input
          id="server"
          type="text"
          inputMode="url"
          autoCapitalize="none"
          autoComplete="off"
          placeholder="192.168.0.10"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
        />
        <button type="submit" className="primary" disabled={testing}>
          Speichern und testen
        </button>
        <p role="status">{message}</p>
      </form>
    </fieldset>
  );
}
