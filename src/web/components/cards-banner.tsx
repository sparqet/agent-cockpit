import { useState } from 'react';
import { ASK_CARD } from '../../shared/requests.ts';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

interface Props {
  /** Resting sessions that have no card yet. */
  sessions: Session[];
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  onLater: () => void;
}

/** Offers to ask for the missing cards at once. Each is a message, so the user confirms their number. */
export function CardsBanner({ sessions, attempt, onLater }: Props) {
  const [armed, setArmed] = useState(false);
  const [sending, setSending] = useState<{ done: number; total: number }>();
  const count = sessions.length;
  const askAll = async () => {
    const keys = sessions.map(({ key }) => key);
    // One after the other: they go through the same window of Claude.
    for (const [done, key] of keys.entries()) {
      setSending({ done, total: keys.length });
      await attempt(() => api.send(key, ASK_CARD));
    }
    setSending(undefined);
    setArmed(false);
  };
  if (sending) {
    return (
      <div className="banner">
        Demande des résumés : {sending.done + 1} sur {sending.total}…
      </div>
    );
  }
  return (
    <div className="banner">
      <span>
        {count} sessions au repos n’ont pas encore de résumé. Leur en demander un envoie {count} messages sur
        ton abonnement. Celles qui travaillent ne sont pas dérangées.
      </span>
      {armed ? (
        <button className="primary" onClick={() => void askAll()}>
          Confirmer : {count} messages
        </button>
      ) : (
        <button className="soft" onClick={() => setArmed(true)}>
          Demander les {count} résumés
        </button>
      )}
      <button className="soft" onClick={onLater}>
        Plus tard
      </button>
    </div>
  );
}
