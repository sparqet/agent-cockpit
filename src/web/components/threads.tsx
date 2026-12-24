import type { Session } from '../../shared/types.ts';
import { AgentLogo } from './agent-logo.tsx';
import { StatusIcon } from './status.tsx';
import { t } from '../../shared/texts/index.ts';

interface Props {
  threads: Session[];
  nameOf: (agent: string) => string;
  onOpen: (key: string) => void;
  /** How many more there are than the ones listed, and what shows them all. */
  more?: number;
  onMore?: () => void;
}

/** The sessions under another: those it opened, and those of other agents it gives work to. */
export function Threads({ threads, nameOf, onOpen, more = 0, onMore }: Props) {
  if (threads.length === 0) return null;
  return (
    <ul className="threads">
      {threads.map(({ key, agent, title, status, headline }) => (
        <li key={key}>
          <button title={headline ?? title} onClick={() => onOpen(key)}>
            <AgentLogo id={agent} name={nameOf(agent)} size={14} />
            <span>{title}</span>
            <StatusIcon status={status} />
          </button>
        </li>
      ))}
      {more > 0 && (
        <li>
          <button className="more" onClick={onMore}>
            {t.agents.more(more)}
          </button>
        </li>
      )}
    </ul>
  );
}
