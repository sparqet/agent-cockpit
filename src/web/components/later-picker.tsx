import { Clock3 } from 'lucide-react';
import type { Later, Session } from '../../shared/types.ts';
import { laterTimes } from '../lib/later.ts';
import { hourOf } from '../lib/wall.ts';
import { AgentLogo } from './agent-logo.tsx';
import { Dialog } from './dialog.tsx';
import { t } from '../../shared/texts/index.ts';

const MAX_OTHERS = 6;

interface Props {
  session: Session;
  /** The sessions at work, whose end it can wait for. */
  working: Session[];
  now: number;
  nameOf: (agent: string) => string;
  onChoose: (later: Later) => void;
  onClose: () => void;
}

/** Asks when a session put off comes back. */
export function LaterPicker({ session, working, now, nameOf, onChoose, onClose }: Props) {
  const others = working
    .filter(({ key }) => key !== session.key)
    // The one it waits for is most likely in the same feature.
    .toSorted((a, b) => Number(b.feature === session.feature) - Number(a.feature === session.feature))
    .slice(0, MAX_OTHERS);
  return (
    <Dialog title={t.later.title(session.title)} onClose={onClose}>
      <div className="choices">
        {laterTimes(now).map(({ name, until }, index) => (
          <button key={name} type="button" autoFocus={index === 0} onClick={() => onChoose({ until })}>
            <Clock3 size={14} /> {t.later[name]} <small>{hourOf(until)}</small>
          </button>
        ))}
      </div>
      {others.length > 0 && (
        <div className="later-after">
          <h2>{t.later.whenStops}</h2>
          {others.map((other) => (
            <button key={other.key} type="button" onClick={() => onChoose({ after: other.key })}>
              <AgentLogo id={other.agent} name={nameOf(other.agent)} size={14} />
              <span>{other.title}</span>
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}
