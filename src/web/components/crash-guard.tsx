import { Component, type ReactNode } from 'react';

/** Says that the page failed, and how to go on, instead of leaving it empty. */
export class CrashGuard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="stopped" role="alert">
        <h1>L’affichage s’est arrêté</h1>
        <p>Tes agents continuent. Si recharger ne suffit pas, relance le cockpit dans son terminal :</p>
        <code>npm start</code>
        <button className="primary" onClick={() => location.reload()}>
          Recharger
        </button>
      </div>
    );
  }
}
