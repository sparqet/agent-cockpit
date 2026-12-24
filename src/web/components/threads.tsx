import type { Session } from '../../shared/types.ts';
import { AgentLogo } from './agent-logo.tsx';
import { StatusIcon } from './status.tsx';

interface Props {
  threads: Session[];
  nameOf: (agent: string) => string;
  onOpen: (key: string) => void;
}

/** Sessions of other agents that a session gives work to. */
export function Threads({ threads, nameOf, onOpen }: Props) {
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
    </ul>
  );
}
