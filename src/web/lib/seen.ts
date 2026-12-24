import { useSyncExternalStore } from 'react';
import type { Session } from '../../shared/types.ts';

const STORED = 'cockpit.seen';
/** What was seen this long ago is forgotten: sessions that old have left the wall. */
const KEPT_FOR = 45 * 24 * 60 * 60_000;

interface Seen {
  /** When this browser started to remember: what happened before is not new. */
  since: number;
  /** Until when the user has seen each session. */
  at: Record<string, number>;
}

function read(): Seen {
  try {
    const stored = JSON.parse(localStorage.getItem(STORED) ?? '') as Seen;
    if (typeof stored.since === 'number' && typeof stored.at === 'object') return stored;
  } catch {
    // The first visit, or something else wrote there.
  }
  const first = { since: Date.now(), at: {} };
  localStorage.setItem(STORED, JSON.stringify(first));
  return first;
}

let seen = read();
const readers = new Set<() => void>();

function watch(reader: () => void): () => void {
  readers.add(reader);
  return () => readers.delete(reader);
}

/** When something last happened there that the user may want to see. */
const newsOf = ({ lastAt, back = 0 }: Session) => Math.max(lastAt, back);

const seenAt = (key: string): number => seen.at[key] ?? seen.since;

/** Whether a session stopped, or came back, since the user last looked at it. One at work has yet to say what is new. */
export function isNew(session: Session): boolean {
  const { key, status, settled, later } = session;
  return status !== 'working' && !settled && !later && newsOf(session) > seenAt(key);
}

export function markSeen(session: Session): void {
  const news = newsOf(session);
  // What happens in the cloud is known late: seeing the window now is not seeing what it does not tell yet.
  const until = session.reach === 'cloud' ? news : Math.max(news, Date.now());
  if (until <= seenAt(session.key)) return;
  const kept = Object.entries(seen.at).filter(([, at]) => Date.now() - at < KEPT_FOR);
  seen = { ...seen, at: { ...Object.fromEntries(kept), [session.key]: until } };
  localStorage.setItem(STORED, JSON.stringify(seen));
  for (const reader of readers) reader();
}

/** Draws again what tells the news, each time some is seen. Gives until when a session was seen. */
export function useSeen(): (key: string) => number {
  useSyncExternalStore(watch, () => seen);
  return seenAt;
}
