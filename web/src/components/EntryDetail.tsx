/** Angaben zu einem Einstieg: Zugang, Wasserqualität, Quelle und Datenstand */
import { useEffect, useRef, type ReactNode } from 'react';
import type { Measurement, ResultEntry } from '@shared/api';
import {
  KIND_LABELS,
  WATER_LABELS,
  formatDate,
  formatDistance,
  formatDuration,
  formatNumber,
  formatTemperature,
  isOutdated,
  latestTemperature,
  walkStatusText,
} from '../utils/format';
import { Icon } from './Icons';
import { safeHttpsUrl } from '../utils/links';

const NO_DATA = 'keine Daten';

interface Props {
  entry: ResultEntry;
  showTemperature: boolean;
  onClose: () => void;
}

/** Einzelansicht. Jeder Abschnitt ist eine eigene Komponente weiter unten. */
export function EntryDetail({ entry, showTemperature, onClose }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);

  // Fokus auf die Überschrift, damit auch Screenreader den Wechsel bemerken
  useEffect(() => {
    heading.current?.focus();
  }, [entry.id]);

  return (
    <article className="detail">
      <button type="button" className="back" onClick={onClose}>
        <Icon name="back" /> Zur Liste
      </button>
      <h2 ref={heading} tabIndex={-1}>
        {entry.name}
      </h2>
      <p className={`kind ${entry.kind}`}>
        {KIND_LABELS[entry.kind]} · {WATER_LABELS[entry.waterType]}
      </p>

      <ClosureAlert entry={entry} />
      <WalkSection entry={entry} />
      <AccessSection entry={entry} />
      {showTemperature && <TemperatureSection entry={entry} />}
      <QualitySection entry={entry} />
      {entry.kind === 'offiziell' && (
        <MeasurementSection measurements={entry.measurements} showTemperature={showTemperature} />
      )}
      <SourceSection entry={entry} />
    </article>
  );
}

/** Warnung bei einer amtlichen Sperre */
function ClosureAlert({ entry }: { entry: ResultEntry }) {
  if (!entry.closure) return null;
  return (
    <p className="alert" role="alert">
      <Icon name="warning" />
      <span>
        <strong>Gesperrt.</strong> {entry.closure.reason ?? 'Ein Grund ist nicht angegeben.'}
      </span>
    </p>
  );
}

/** Länge und Dauer des Fußwegs oder der Grund, warum sie fehlen */
function WalkSection({ entry }: { entry: ResultEntry }) {
  if (!entry.walk) {
    return (
      <Section title="Fußweg">
        <p>
          {walkStatusText(entry)}. Die Luftlinie beträgt {formatDistance(entry.distanceM)}.
        </p>
      </Section>
    );
  }
  return (
    <Section title="Fußweg">
      <p>
        {formatDistance(entry.walk.meters)} in etwa {formatDuration(entry.walk.seconds)}
      </p>
      {entry.bankCheck === 'ungeprueft' && (
        <p className="hint">
          Ob der Weg am richtigen Ufer endet, konnte mit den vorhandenen Daten nicht geprüft werden.
        </p>
      )}
    </Section>
  );
}

/** Ist der Einstieg öffentlich zugänglich? */
function AccessSection({ entry }: { entry: ResultEntry }) {
  const isClosed = entry.access === 'gesperrt';
  return (
    <Section title="Zugang">
      <p className={isClosed ? 'closed' : undefined}>{entry.accessNote}</p>
    </Section>
  );
}

/** Zuletzt gemessene Temperatur, immer mit Datum */
function TemperatureSection({ entry }: { entry: ResultEntry }) {
  const temperature = latestTemperature(entry);
  if (!temperature) {
    return (
      <Section title="Wassertemperatur">
        <p>{NO_DATA}</p>
      </Section>
    );
  }
  return (
    <Section title="Wassertemperatur">
      <p>
        {formatTemperature(temperature.value)}, gemessen am {formatDate(temperature.date)}
      </p>
      {isOutdated(temperature.date) && (
        <p className="hint">
          Die Messung ist mehr als 30 Tage alt. Die aktuelle Temperatur kann deutlich abweichen.
        </p>
      )}
    </Section>
  );
}

/** Neueste Jahresbewertung und die Bewertungen früherer Jahre */
function QualitySection({ entry }: { entry: ResultEntry }) {
  if (!entry.ratings) {
    return (
      <Section title="Wasserqualität">
        <p>unbekannt</p>
      </Section>
    );
  }
  const [newest, ...earlier] = entry.ratings;
  const earlierText = earlier.map((rating) => `${rating.year} ${rating.label}`).join(', ');
  return (
    <Section title="Wasserqualität">
      <p>
        Jahresbewertung {newest.year}: <strong>{newest.label}</strong>
      </p>
      {earlier.length > 0 && <p className="hint">Frühere Jahre: {earlierText}</p>}
    </Section>
  );
}

interface MeasurementProps {
  measurements: Measurement[];
  showTemperature: boolean;
}

/** Tabelle mit allen Messungen der Badestelle */
function MeasurementSection({ measurements, showTemperature }: MeasurementProps) {
  if (measurements.length === 0) {
    return (
      <Section title="Einzelne Messungen">
        <p>{NO_DATA}</p>
      </Section>
    );
  }
  return (
    <Section title="Einzelne Messungen">
      <div className="table">
        <table>
          <thead>
            <tr>
              <th scope="col">Datum</th>
              {showTemperature && <th scope="col">Wasser</th>}
              <th scope="col">Sichttiefe</th>
              <th scope="col">Enterokokken</th>
              <th scope="col">E. coli</th>
            </tr>
          </thead>
          <tbody>
            {measurements.map((measurement, index) => (
              <tr key={index}>
                <th scope="row">{formatDate(measurement.date)}</th>
                {showTemperature && <td>{temperatureText(measurement)}</td>}
                <td>{visibilityText(measurement)}</td>
                <td>{measurement.enterococci ?? NO_DATA}</td>
                <td>{measurement.eColi ?? NO_DATA}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

/** Wassertemperatur für die Tabelle */
function temperatureText(measurement: Measurement): string {
  if (measurement.temperatureC === null) return NO_DATA;
  return formatTemperature(measurement.temperatureC);
}

/** Sichttiefe für die Tabelle */
function visibilityText(measurement: Measurement): string {
  if (measurement.visibilityM === null) return NO_DATA;
  return `${formatNumber(measurement.visibilityM)} m`;
}

/** Abschnitt der Einzelansicht mit Überschrift */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** Name der Quelle, als Link nur bei einer sicheren https-Adresse */
function SourceLink({ name, url }: { name: string; url: string }) {
  const safeUrl = safeHttpsUrl(url);
  if (safeUrl === null) return <>{name}</>;
  return (
    <a href={safeUrl} target="_blank" rel="noreferrer">
      {name}
    </a>
  );
}

/** Herkunft der Angaben mit ihrem Datenstand */
function SourceSection({ entry }: { entry: ResultEntry }) {
  return (
    <Section title="Datenquelle und Datenstand">
      <ul className="sources">
        {entry.sources.map((source) => (
          <li key={source.name}>
            <SourceLink name={source.name} url={source.url} />
            : Stand {formatDate(source.sourceTime)}, importiert am {formatDate(source.importedAt)}
          </li>
        ))}
      </ul>
    </Section>
  );
}
