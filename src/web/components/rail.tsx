import { Columns2 } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { Session } from '../../shared/types.ts';
import { isNew, useSeen } from '../lib/seen.ts';
import type { Card } from '../lib/wall.ts';
import { AgentLogo } from './agent-logo.tsx';
import { StatusIcon } from './status.tsx';
import { t } from '../../shared/texts/index.ts';

/** Sessions under one title of the wall. */
export interface RailGroup {
  title: string;
  cards: Card[];
}

interface Props {
  groups: RailGroup[];
  /** The sessions on screen. */
  current: string[];
  nameOf: (agent: string) => string;
  onOpen: (key: string) => void;
  /** Opens a session side by side with the one on screen. */
  onBeside?: (key: string) => void;
}

/** Where the list was: the enlarged window is made anew for each session. */
let scrolled = 0;

/** The wall as a list, beside an enlarged session: one click goes to another. */
export function Rail({ groups, current, nameOf, onOpen, onBeside }: Props) {
  useSeen();
  const list = useRef<HTMLElement>(null);
  const isShown = ({ key }: Session) => current.includes(key);
  useLayoutEffect(() => {
    if (!list.current) return;
    list.current.scrollTop = scrolled;
    list.current.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }, []);
  return (
    <nav
      ref={list}
      className="rail"
      aria-label={t.focus.sessions}
      onScroll={(event) => (scrolled = event.currentTarget.scrollTop)}
    >
      {groups.map(({ title, cards }) => (
        <div key={title}>
          <h3>{title}</h3>
          {cards.map(({ session, status }) => (
            <div key={session.key} className={`rail-line ${isShown(session) ? 'on' : ''}`}>
              <button title={session.title} onClick={() => onOpen(session.key)}>
                <StatusIcon status={status} cloud={session.reach === 'cloud'} />
                <AgentLogo
                  id={session.agent}
                  name={nameOf(session.agent)}
                  size={13}
                  thinking={status === 'working'}
                />
                <span>{session.title}</span>
                {!isShown(session) && isNew(session) && <i className="new-dot" title={t.news.mark} />}
              </button>
              {onBeside && !isShown(session) && (
                <button className="icon" title={t.desk.beside} onClick={() => onBeside(session.key)}>
                  <Columns2 size={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      ))}
    </nav>
  );
}
