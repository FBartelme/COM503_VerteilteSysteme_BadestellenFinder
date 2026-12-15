/** Einstellungen nach dem Mockup des Konzepts */
import type { ReactNode } from 'react';
import type { WaterType } from '@shared/api';
import { Icon, type IconName } from './Icons';
import type { Settings } from './settings';

interface Props {
  settings: Settings;
  onChange: (settings: Settings) => void;
}

const WATER_OPTIONS: { type: WaterType; icon: IconName; title: string; text: string }[] = [
  { type: 'see', icon: 'mountain', title: 'See', text: 'Stehende Gewässer wie Seen und Teiche' },
  { type: 'meer', icon: 'waves', title: 'Meer', text: 'Für spätere Länder, in Österreich ohne Treffer' },
  { type: 'fluss', icon: 'river', title: 'Fluss', text: 'Fließgewässer' },
];

export function SettingsView({ settings, onChange }: Props) {
  const toggleWater = (type: WaterType) =>
    onChange({
      ...settings,
      waterTypes: settings.waterTypes.includes(type)
        ? settings.waterTypes.filter((t) => t !== type)
        : [...settings.waterTypes, type],
    });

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
        {WATER_OPTIONS.map(({ type, ...option }) => (
          <Option
            key={type}
            type="checkbox"
            {...option}
            checked={settings.waterTypes.includes(type)}
            onChange={() => toggleWater(type)}
          />
        ))}
        {settings.waterTypes.length === 0 && (
          <p className="notice">Ohne Gewässertyp werden keine Einstiege gefunden.</p>
        )}
      </fieldset>

      <fieldset>
        <legend>
          <Icon name="pin" /> Anzeige
        </legend>
        <Option
          type="checkbox"
          toggle
          icon="temperature"
          title="Temperatur anzeigen"
          text="Zuletzt gemessene Wassertemperatur mit Datum"
          checked={settings.showTemperature}
          onChange={(showTemperature) => onChange({ ...settings, showTemperature })}
        />
        <Option
          type="checkbox"
          toggle
          icon="walk"
          title="Zugänge anzeigen"
          text="Fußwege zu den zwei schnellsten Einstiegen einblenden"
          checked={settings.showRoutes}
          onChange={(showRoutes) => onChange({ ...settings, showRoutes })}
        />
      </fieldset>
    </div>
  );
}

interface OptionProps {
  type: 'radio' | 'checkbox';
  toggle?: boolean;
  icon: IconName;
  title: string;
  text: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}

function Option({ type, toggle, icon, title, text, checked, onChange }: OptionProps) {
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
        type={type}
        name={type === 'radio' ? 'orte' : undefined}
        role={toggle ? 'switch' : undefined}
        className={toggle ? 'toggle' : undefined}
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}
