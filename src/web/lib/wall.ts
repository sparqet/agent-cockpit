import type { Session, Status } from '../../shared/types.ts';

const HOUR = 60 * 60_000;
const RECENT = 24 * HOUR;
/** Something left waiting stays on the wall longer than something finished. */
const PENDING = 72 * HOUR;

export type Filter = 'all' | 'attention' | 'working' | 'done';

export const FILTERS: Record<Exclude<Filter, 'all'>, Status[]> = {
  attention: ['attention', 'error'],
  working: ['working'],
  done: ['done'],
};

const RANK: Record<Status, number> = { attention: 0, error: 0, working: 1, done: 2, idle: 3, unknown: 3 };

/** Whether a session deserves a window without being asked for. */
export function isCurrent(session: Session, now: number): boolean {
  if (session.hidden) return false;
  if (session.pinned || session.live || session.terminal) return true;
  const age = now - session.lastAt;
  return age < (FILTERS.attention.includes(session.status) ? PENDING : RECENT);
}

/**
 * Windows in the order they are shown: pinned, then the ones that need the user, then the ones at
 * work. Working windows keep the order they started in, so that none moves while being read.
 */
export function arrange(sessions: Session[]): Session[] {
  return sessions.toSorted((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (RANK[a.status] !== RANK[b.status]) return RANK[a.status] - RANK[b.status];
    if (a.status === 'working') return (b.startedAt ?? 0) - (a.startedAt ?? 0);
    return b.lastAt - a.lastAt;
  });
}

const SECTIONS: { name: string; title: string; holds: (session: Session) => boolean }[] = [
  { name: 'pinned', title: 'Épinglés', holds: (session) => session.pinned },
  { name: 'attention', title: 'T’attendent', holds: ({ status }) => FILTERS.attention.includes(status) },
  { name: 'working', title: 'En cours', holds: ({ status }) => FILTERS.working.includes(status) },
  { name: 'done', title: 'Terminés', holds: () => true },
];

/** Splits arranged windows into the groups shown on the wall, without the empty ones. */
export function inSections(sessions: Session[]) {
  const groups = Map.groupBy(sessions, (session) => SECTIONS.find(({ holds }) => holds(session))?.name);
  return SECTIONS.flatMap(({ name, title }) => {
    const group = groups.get(name);
    return group ? [{ name, title, sessions: group }] : [];
  });
}

export function matches(session: Session, search: string): boolean {
  const text = `${session.title} ${session.mission ?? ''} ${session.project} ${session.agent}`;
  return normalize(text).includes(normalize(search));
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

export function ago(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000);
  if (minutes < 1) return 'à l’instant';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours} h` : `${Math.floor(hours / 24)} j`;
}
