/** Angaben zu einem Einstieg: Zugang, Wasserqualität, Quelle und Datenstand */
import { useEffect, useRef } from 'react';
import type { ResultEntry } from '@shared/api';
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

interface Props {
  entry: ResultEntry;
  showTemperature: boolean;
  onClose: () => void;
}

export function EntryDetail({ entry, showTemperature, onClose }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  // Fokus auf die Überschrift, damit auch Screenreader den Wechsel bemerken
  useEffect(() => heading.current?.focus(), [entry.id]);

  const temperature = latestTemperature(entry);
  const rating = entry.ratings?.[0];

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

      {entry.closure && (
        <p className="alert" role="alert">
          <Icon name="warning" />
          <span>
            <strong>Gesperrt.</strong> {entry.closure.reason ?? 'Ein Grund ist nicht angegeben.'}
          </span>
        </p>
      )}

      <section>
        <h3>Fußweg</h3>
        {entry.walk ? (
          <p>
            {formatDistance(entry.walk.meters)} in etwa {formatDuration(entry.walk.seconds)}
          </p>
        ) : (
          <p>
            {walkStatusText(entry)}. Die Luftlinie beträgt {formatDistance(entry.distanceM)}.
          </p>
        )}
        {entry.walk && entry.bankCheck === 'ungeprueft' && (
          <p className="hint">
            Ob der Weg am richtigen Ufer endet, konnte mit den vorhandenen Daten nicht geprüft
            werden.
          </p>
        )}
      </section>

      <section>
        <h3>Zugang</h3>
        <p className={entry.access === 'gesperrt' ? 'closed' : undefined}>{entry.accessNote}</p>
      </section>

      {showTemperature && (
        <section>
          <h3>Wassertemperatur</h3>
          {temperature ? (
            <>
              <p>
                {formatTemperature(temperature.value)}, gemessen am {formatDate(temperature.date)}
              </p>
              {isOutdated(temperature.date) && (
                <p className="hint">
                  Die Messung ist mehr als 30 Tage alt. Die aktuelle Temperatur kann deutlich
                  abweichen.
                </p>
              )}
            </>
          ) : (
            <p>keine Daten</p>
          )}
        </section>
      )}

      <section>
        <h3>Wasserqualität</h3>
        {rating ? (
          <>
            <p>
              Jahresbewertung {rating.year}: <strong>{rating.label}</strong>
            </p>
            {entry.ratings!.length > 1 && (
              <p className="hint">
                Frühere Jahre:{' '}
                {entry
                  .ratings!.slice(1)
                  .map((r) => `${r.year} ${r.label}`)
                  .join(', ')}
              </p>
            )}
          </>
        ) : (
          <p>unbekannt</p>
        )}
      </section>

      {entry.kind === 'offiziell' && (
        <section>
          <h3>Einzelne Messungen</h3>
          {entry.measurements.length > 0 ? (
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
                  {entry.measurements.map((m, index) => (
                    <tr key={`${m.date}-${index}`}>
                      <th scope="row">{formatDate(m.date)}</th>
                      {showTemperature && (
                        <td>
                          {m.temperatureC === null
                            ? 'keine Daten'
                            : formatTemperature(m.temperatureC)}
                        </td>
                      )}
                      <td>
                        {m.visibilityM === null ? 'keine Daten' : `${formatNumber(m.visibilityM)} m`}
                      </td>
                      <td>{m.enterococci ?? 'keine Daten'}</td>
                      <td>{m.eColi ?? 'keine Daten'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>keine Daten</p>
          )}
        </section>
      )}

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
    </article>
  );
}
