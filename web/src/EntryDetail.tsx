/** Angaben zu einem Einstieg: Zugang, Wasserqualität, Quelle und Datenstand */
import { useEffect, useRef } from 'react';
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
} from './format';
import { Icon } from './Icons';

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
      <section>
        <h3>Fußweg</h3>
        <p>
          {walkStatusText(entry)}. Die Luftlinie beträgt {formatDistance(entry.distanceM)}.
        </p>
      </section>
    );
  }
  return (
    <section>
      <h3>Fußweg</h3>
      <p>
        {formatDistance(entry.walk.meters)} in etwa {formatDuration(entry.walk.seconds)}
      </p>
      {entry.bankCheck === 'ungeprueft' && (
        <p className="hint">
          Ob der Weg am richtigen Ufer endet, konnte mit den vorhandenen Daten nicht geprüft werden.
        </p>
      )}
    </section>
  );
}

/** Ist der Einstieg öffentlich zugänglich? */
function AccessSection({ entry }: { entry: ResultEntry }) {
  const isClosed = entry.access === 'gesperrt';
  return (
    <section>
      <h3>Zugang</h3>
      <p className={isClosed ? 'closed' : undefined}>{entry.accessNote}</p>
    </section>
  );
}

/** Zuletzt gemessene Temperatur, immer mit Datum */
function TemperatureSection({ entry }: { entry: ResultEntry }) {
  const temperature = latestTemperature(entry);
  if (!temperature) {
    return (
      <section>
        <h3>Wassertemperatur</h3>
        <p>{NO_DATA}</p>
      </section>
    );
  }
  return (
    <section>
      <h3>Wassertemperatur</h3>
      <p>
        {formatTemperature(temperature.value)}, gemessen am {formatDate(temperature.date)}
      </p>
      {isOutdated(temperature.date) && (
        <p className="hint">
          Die Messung ist mehr als 30 Tage alt. Die aktuelle Temperatur kann deutlich abweichen.
        </p>
      )}
    </section>
  );
}

/** Neueste Jahresbewertung und die Bewertungen früherer Jahre */
function QualitySection({ entry }: { entry: ResultEntry }) {
  if (!entry.ratings) {
    return (
      <section>
        <h3>Wasserqualität</h3>
        <p>unbekannt</p>
      </section>
    );
  }
  const [newest, ...earlier] = entry.ratings;
  const earlierText = earlier.map((rating) => `${rating.year} ${rating.label}`).join(', ');
  return (
    <section>
      <h3>Wasserqualität</h3>
      <p>
        Jahresbewertung {newest.year}: <strong>{newest.label}</strong>
      </p>
      {earlier.length > 0 && <p className="hint">Frühere Jahre: {earlierText}</p>}
    </section>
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
      <section>
        <h3>Einzelne Messungen</h3>
        <p>{NO_DATA}</p>
      </section>
    );
  }
  return (
    <section>
      <h3>Einzelne Messungen</h3>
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
    </section>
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

/** Herkunft der Angaben mit ihrem Datenstand */
function SourceSection({ entry }: { entry: ResultEntry }) {
  return (
    <section>
      <h3>Datenquelle und Datenstand</h3>
      <ul className="sources">
        {entry.sources.map((source) => (
          <li key={source.name}>
            <a href={source.url} target="_blank" rel="noreferrer">
              {source.name}
            </a>
            : Stand {formatDate(source.sourceTime)}, importiert am {formatDate(source.importedAt)}
          </li>
        ))}
      </ul>
    </section>
  );
}
