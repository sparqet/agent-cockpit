import { useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { awaitsUser, type Card } from '../lib/wall.ts';
import { AgentLogo } from './agent-logo.tsx';
import { toggled } from './checklist.tsx';
import { Dialog } from './dialog.tsx';
import { Dictated } from './dictated.tsx';
import { t } from '../../shared/texts/index.ts';

interface Props {
  feature: string;
  cards: Card[];
  nameOf: (agent: string) => string;
  attempt: (action: () => Promise<undefined>) => Promise<boolean>;
  onClose: () => void;
}

const canReceive = ({ reach, cloudId }: Session) =>
  reach !== 'none' && reach !== 'terminal' && (reach !== 'cloud' || cloudId !== undefined);

/** Sends one message to several agents of a feature. One at work gets it once it has finished. */
export function GroupMessage({ feature, cards, nameOf, attempt, onClose }: Props) {
  const reachable = cards.filter(({ session }) => canReceive(session));
  const [text, setText] = useState('');
  // A session that asks something would take the message for its answer: the user says so, or not.
  const [chosen, setChosen] = useState(() =>
    reachable.filter((card) => !awaitsUser(card)).map(({ session }) => session.key),
  );
  const targets = reachable.map(({ session }) => session).filter(({ key }) => chosen.includes(key));
  const send = () => {
    const message = text.trim();
    if (!message || targets.length === 0) return;
    // Each message is kept by the cockpit until it has left: one that does not leave stays on its window.
    for (const { key, reach, status } of targets) {
      void attempt(async () => {
        if (reach === 'cloud') await api.send(key, message);
        else await api.queue(key, message, status !== 'working');
      });
    }
    onClose();
  };
  const noteOf = (card: Card) =>
    awaitsUser(card) ? t.group.asks : card.session.status === 'working' ? t.group.whenDone : '';
  return (
    <Dialog title={t.group.title(feature)} onClose={onClose} onSubmit={send}>
      <Dictated
        rows={4}
        autoFocus
        aria-label={t.group.message}
        placeholder={t.group.message}
        voiceKey={reachable[0]?.session.key}
        owner="group"
        value={text}
        onText={setText}
        attempt={attempt}
      />
      <div className="recipients">
        {cards.map((card) => {
          const { key, agent, title } = card.session;
          const can = reachable.includes(card);
          return (
            <label key={key} className={can ? '' : 'is-out'}>
              <input
                type="checkbox"
                disabled={!can}
                checked={can && chosen.includes(key)}
                onChange={() => setChosen(toggled(chosen, key))}
              />
              <AgentLogo id={agent} name={nameOf(agent)} size={14} />
              <span>{title}</span>
              <small>{can ? noteOf(card) : t.group.notFromHere}</small>
            </label>
          );
        })}
      </div>
      <footer>
        <button className="primary" disabled={!text.trim() || targets.length === 0} title={t.start.key}>
          {t.group.send(targets.length)}
        </button>
      </footer>
    </Dialog>
  );
}
