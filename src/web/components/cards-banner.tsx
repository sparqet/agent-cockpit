import { useState } from 'react';
import { cardRequest } from '../../shared/requests.ts';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { t } from '../../shared/texts/index.ts';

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
      await attempt(() => api.send(key, cardRequest('claude')));
    }
    setSending(undefined);
    setArmed(false);
  };
  if (sending) {
    return <div className="banner">{t.cards.asking(t.common.of(sending.done + 1, sending.total))}</div>;
  }
  return (
    <div className="banner">
      <span>{t.cards.offer(count)}</span>
      {armed ? (
        <button className="primary" onClick={() => void askAll()}>
          {t.cards.confirm(count)}
        </button>
      ) : (
        <button className="soft" onClick={() => setArmed(true)}>
          {t.cards.askAll(count)}
        </button>
      )}
      <button className="soft" onClick={onLater}>
        {t.cards.later}
      </button>
    </div>
  );
}
