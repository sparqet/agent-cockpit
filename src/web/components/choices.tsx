import { useRef, useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

/** A window can slide under a still pointer: a click that quick was meant for what was there before. */
const SETTLE = 250;

interface Props {
  session: Session;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
}

/** The answers the agent prepared for its question, sent with one click. */
export function Choices({ session, attempt }: Props) {
  const enteredAt = useRef(0);
  const [busy, setBusy] = useState(false);
  if (session.choices.length === 0 || session.reach === 'none' || session.reach === 'terminal') return null;
  const send = async (message: string) => {
    setBusy(true);
    await attempt(() => api.send(session.key, message));
    setBusy(false);
  };
  return (
    <div className="choices">
      {session.choices.map(({ label, message }) => (
        <button
          key={label}
          className="soft"
          title={message === label ? 'Envoyer cette réponse' : message}
          disabled={busy}
          onPointerEnter={() => (enteredAt.current = Date.now())}
          onClick={(event) => {
            const byKeyboard = event.detail === 0;
            if (byKeyboard || Date.now() - enteredAt.current > SETTLE) void send(message);
          }}
        >
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
