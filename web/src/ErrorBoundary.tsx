/** Fängt Fehler der Karte ab, damit Suche und Liste nutzbar bleiben */
import { Component, type ReactNode } from 'react';

interface Props {
  onError: () => void;
  children: ReactNode;
}

/** React verlangt hierfür eine Klasse, für Funktionen gibt es diese Möglichkeit nicht */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  /** Wird bei einem Fehler aufgerufen und merkt sich, dass etwas schiefging */
  static getDerivedStateFromError() {
    return { failed: true };
  }

  /** Meldet den Fehler an die App weiter */
  override componentDidCatch() {
    this.props.onError();
  }

  /** Zeigt den Inhalt oder nach einem Fehler nichts */
  override render() {
    if (this.state.failed) return null;
    return this.props.children;
  }
}
