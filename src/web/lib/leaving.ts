import { useSyncExternalStore } from 'react';
import { awaitAnswer } from './held.ts';

/** Sessions a message is leaving for right now: the page says so before the server has answered. */
const leaving = new Map<string, number>();
const readers = new Set<() => void>();

function watch(reader: () => void): () => void {
  readers.add(reader);
  return () => readers.delete(reader);
}

/** Follows a send from its first instant to the server's answer. */
export async function whileLeaving<Result>(key: string, send: () => Promise<Result>): Promise<Result> {
  const mark = (by: number) => {
    leaving.set(key, (leaving.get(key) ?? 0) + by);
    for (const reader of readers) reader();
  };
  mark(1);
  awaitAnswer(key);
  try {
    return await send();
  } finally {
    mark(-1);
  }
}

/** Whether a message is on its way to a session. */
export function useLeaving(key: string): boolean {
  return useSyncExternalStore(watch, () => (leaving.get(key) ?? 0) > 0);
}
