import { useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { SendButton } from './send-button.tsx';

const ASK_CARD = 'Fais le point sur cette session, avec sa fiche. Ne lance rien de nouveau.';

interface Props {
  session: Session;
  /** Whether Claude has been asked to write a card, which this session may not have yet. */
  withCard?: boolean;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
}

/** Messages sent with one click: the answers the agent prepared, or a request for the missing card. */
export function Choices({ session, withCard, attempt }: Props) {
  const [busy, setBusy] = useState(false);
  const { key, agent, status, reach, topic } = session;
  if (reach === 'none' || reach === 'terminal') return null;
  const lacksCard = withCard === true && agent === 'claude' && !topic && status !== 'working';
  if (session.choices.length === 0 && !lacksCard) return null;
  const send = async (message: string) => {
    setBusy(true);
    await attempt(() => api.send(key, message));
    setBusy(false);
  };
  return (
    <div className={`answers ${session.choices.length > 0 ? 'is-asked' : ''}`}>
      {session.choices.map(({ label, message }) => (
        <SendButton
          key={label}
          title={message === label ? 'Envoyer cette réponse' : message}
          disabled={busy}
          onSend={() => void send(message)}
        >
          {label}
        </SendButton>
      ))}
      {lacksCard && session.choices.length === 0 && (
        <SendButton
          title="Demande à Claude d’écrire la fiche de cette session. Compte comme un message."
          disabled={busy}
          onSend={() => void send(ASK_CARD)}
        >
          Faire le point
        </SendButton>
      )}
    </div>
  );
}
