import { Component, type ReactNode } from 'react';
import { t } from '../../shared/texts/index.ts';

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
        <h1>{t.crash.title}</h1>
        <p>{t.crash.text}</p>
        <code>npm start</code>
        <button className="primary" onClick={() => location.reload()}>
          {t.crash.reload}
        </button>
      </div>
    );
  }
}
