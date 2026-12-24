import { useRef, useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';

/** How long a button is ignored after it slid under a still pointer: the click was meant for another. */
const SETTLE = 500;
/** Where the user last moved the pointer. */
const pointer = { x: NaN, y: NaN };
window.addEventListener(
  'pointermove',
  ({ clientX, clientY }) => Object.assign(pointer, { x: clientX, y: clientY }),
  { capture: true, passive: true },
);

interface Props {
  session: Session;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
}

/** The answers the agent prepared for its question, sent with one click. */
export function Choices({ session, attempt }: Props) {
  const slidAt = useRef(-Infinity);
  const [busy, setBusy] = useState(false);
  if (session.choices.length === 0 || session.reach === 'none' || session.reach === 'terminal') return null;
  const send = async (message: string) => {
    setBusy(true);
    await attempt(() => api.send(session.key, message));
    setBusy(false);
  };
  return (
    <div className="answers">
      {session.choices.map(({ label, message }) => (
        <button
          key={label}
          className="soft"
          title={message === label ? 'Envoyer cette réponse' : message}
          disabled={busy}
          onPointerEnter={({ clientX, clientY }) => {
            if (clientX === pointer.x && clientY === pointer.y) slidAt.current = Date.now();
          }}
          onClick={(event) => {
            const byKeyboard = event.detail === 0;
            if (byKeyboard || Date.now() - slidAt.current > SETTLE) void send(message);
          }}
        >
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
