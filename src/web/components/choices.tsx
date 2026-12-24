import { useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { SendButton } from './send-button.tsx';
import { t } from '../../shared/texts/index.ts';

interface Props {
  session: Session;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  /** Called with the message once it has left. */
  onSent?: (message: string) => void;
}

/** Whether the answers an agent prepared can be sent from here. */
export function hasAnswers({ choices, reach }: Session): boolean {
  return choices.length > 0 && reach !== 'none' && reach !== 'terminal';
}

/** The answers the agent prepared, each sent with one click. */
export function Answers({ session, attempt, onSent }: Props) {
  const [busy, setBusy] = useState(false);
  if (!hasAnswers(session)) return null;
  const send = async (message: string) => {
    setBusy(true);
    if (await attempt(() => api.send(session.key, message))) onSent?.(message);
    setBusy(false);
  };
  return (
    <div className="answers" onClick={(event) => event.stopPropagation()}>
      {session.choices.map(({ label, message }) => (
        <SendButton
          key={label}
          title={message === label ? t.composer.sendThis : message}
          disabled={busy}
          onSend={() => void send(message)}
        >
          {label}
        </SendButton>
      ))}
    </div>
  );
}
