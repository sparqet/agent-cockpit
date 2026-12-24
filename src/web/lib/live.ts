import { useSyncExternalStore } from 'react';

const STORED = 'cockpit.live';

function read(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(STORED) ?? '[]') as string[]);
  } catch {
    return new Set();
  }
}

/** The small windows that show their discussion instead of their summary. */
let live = read();
const readers = new Set<() => void>();

function watch(reader: () => void): () => void {
  readers.add(reader);
  return () => readers.delete(reader);
}

/** Whether a small window follows its discussion, and a way to choose. It is remembered across reloads. */
export function useLive(key: string): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(watch, () => live.has(key));
  const set = (next: boolean) => {
    if (next === live.has(key)) return;
    live = new Set(live);
    if (next) live.add(key);
    else live.delete(key);
    localStorage.setItem(STORED, JSON.stringify([...live]));
    for (const reader of readers) reader();
  };
  return [on, set];
}
