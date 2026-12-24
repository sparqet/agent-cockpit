import { useEffect, useState, useSyncExternalStore } from 'react';

/** State kept in this browser between two visits. */
export function useStored<Value>(name: string, initial: Value): [Value, (value: Value) => void] {
  const key = `cockpit.${name}`;
  const [value, setValue] = useState<Value>(() => {
    try {
      const stored = localStorage.getItem(key);
      return stored === null ? initial : (JSON.parse(stored) as Value);
    } catch {
      return initial;
    }
  });
  const store = (next: Value) => {
    setValue(next);
    localStorage.setItem(key, JSON.stringify(next));
  };
  return [value, store];
}

/** Current time, refreshed so that "2 min ago" stays true. */
export function useNow(every = 30_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [every]);
  return now;
}

/** Whether a condition has held for a while, to stay silent about a passing one. */
export function useLasting(condition: boolean, delay: number): boolean {
  const [lasting, setLasting] = useState(false);
  useEffect(() => {
    if (!condition) return;
    const timer = setTimeout(() => setLasting(true), delay);
    return () => {
      clearTimeout(timer);
      setLasting(false);
    };
  }, [condition, delay]);
  return lasting;
}

/** Gives the keyboard back to where it was when what opened over the page closes. */
export function useFocusBack(): void {
  useEffect(() => {
    const before = document.activeElement;
    return () => {
      // Unless what opened next has taken it.
      if (document.activeElement !== document.body) return;
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, []);
}

/** Whether the user asked their system for less movement on screen. */
export const prefersStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const DRAFT = 'cockpit.draft.';
const drafts = new Map<string, string>();
const draftReaders = new Set<() => void>();

function readDraft(key: string): string {
  if (!drafts.has(key)) drafts.set(key, sessionStorage.getItem(DRAFT + key) ?? '');
  return drafts.get(key) ?? '';
}

function writeDraft(key: string, text: string): void {
  drafts.set(key, text);
  if (text) sessionStorage.setItem(DRAFT + key, text);
  else sessionStorage.removeItem(DRAFT + key);
  for (const reader of draftReaders) reader();
}

function watchDrafts(reader: () => void): () => void {
  draftReaders.add(reader);
  return () => draftReaders.delete(reader);
}

/** What is being written to a session: the same text in its small window and in the enlarged one. */
export function useDraft(key: string): [string, (text: string) => void] {
  const text = useSyncExternalStore(watchDrafts, () => readDraft(key));
  return [text, (next) => writeDraft(key, next)];
}

const MAX_RECALLED = 30;
const sentTexts = new Map<string, string[]>();

/** Messages sent to a session from this page, oldest first, to write one again. */
export const sentTo = (key: string): string[] => sentTexts.get(key) ?? [];

export function rememberSent(key: string, text: string): void {
  const others = sentTo(key).filter((sent) => sent !== text);
  sentTexts.set(key, [...others, text].slice(-MAX_RECALLED));
}
