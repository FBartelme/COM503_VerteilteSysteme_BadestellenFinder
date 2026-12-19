/** Symbole als SVG. Rein dekorativ, daher für Screenreader ausgeblendet. */
const PATHS = {
  menu: 'M4 7h16M4 12h16M4 17h16',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  close: 'M6 6l12 12M18 6L6 18',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM16 16l5 5',
  locate: 'M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 2v4M12 18v4M2 12h4M18 12h4',
  pin: 'M12 21s7-6.5 7-11.500A7 7 0 0 0 5 9.500C5 14.5 12 21 12 21zM12 7.500a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  drop: 'M12 3s6.5 7 6.5 11.500a6.5 6.5 0 0 1-13 0C5.5 10 12 3 12 3z',
  waves: 'M3 8c3-3 6-3 9 0s6 3 9 0M3 13c3-3 6-3 9 0s6 3 9 0M3 18c3-3 6-3 9 0s6 3 9 0',
  swimmer: 'M16.5 6.500a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.600zM5 13l6-5.5 4 5.500M3 17c3-2.5 6-2.5 9 0s6 2.5 9 0',
  walk: 'M13 3a1.7 1.7 0 1 0 0 3.400A1.7 1.7 0 0 0 13 3zM12 8l-1.5 6 3.5 3 1 5M10.5 14L8 22M12 8l-4 2.5-1 3M12.5 9l2.5 3 3 .8',
  temperature: 'M10 13.500V5a2 2 0 1 1 4 0v8.500a4.5 4.5 0 1 1-4 0zM12 9v8',
  mountain: 'M3 15l5-7 3.5 4.500L14 9l7 6M3 19c3-2 6-2 9 0s6 2 9 0',
  river: 'M9 3c6 4-5 7 0 11 3 2.5 1 5-1 7M15 3c6 4-5 7 0 11 3 2.5 1 5-1 7',
  settings:
    'M12 8.500a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM12 2.500v3M12 18.500v3M2.5 12h3M18.5 12h3M5.3 5.300l2.1 2.100M16.6 16.600l2.1 2.100M18.7 5.300l-2.1 2.100M7.4 16.600l-2.1 2.1',
  warning: 'M12 4L2.5 20h19zM12 10v4.500M12 17.200v.3',
} as const;

export type IconName = keyof typeof PATHS;

/** Zeichnet ein Symbol aus der Liste oben */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Schriftzug mit Wellen, angelehnt an das Mockup */
export function Logo() {
  return (
    <span className="logo">
      <svg viewBox="0 0 40 32" aria-hidden="true">
        <path d="M3 9c6-7 12-7 18-1s11 5 16 0" stroke="#17a5a0" />
        <path d="M3 17c6-7 12-7 18-1s11 5 16 0" stroke="#1583c4" />
        <path d="M3 25c6-7 12-7 18-1s11 5 16 0" stroke="#12305a" />
      </svg>
      <span>Badestellen-Finder</span>
    </span>
  );
}
