import { useLayoutEffect, useRef } from 'react';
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
  /** The session that is enlarged. */
  current: string;
  nameOf: (agent: string) => string;
  onOpen: (key: string) => void;
}

/** Where the list was: the enlarged window is made anew for each session. */
let scrolled = 0;

/** The wall as a list, beside an enlarged session: one click goes to another. */
export function Rail({ groups, current, nameOf, onOpen }: Props) {
  useSeen();
  const list = useRef<HTMLElement>(null);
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
            <button
              key={session.key}
              className={session.key === current ? 'on' : ''}
              title={session.title}
              onClick={() => session.key !== current && onOpen(session.key)}
            >
              <StatusIcon status={status} cloud={session.reach === 'cloud'} />
              <AgentLogo
                id={session.agent}
                name={nameOf(session.agent)}
                size={13}
                thinking={status === 'working'}
              />
              <span>{session.title}</span>
              {session.key !== current && isNew(session) && <i className="new-dot" title={t.news.mark} />}
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}
