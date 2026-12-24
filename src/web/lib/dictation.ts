import { useSyncExternalStore } from 'react';
import { api } from './api.ts';

/** `starting` until Claude Code hears, `writing` while its last words arrive. */
type Phase = 'starting' | 'listening' | 'writing';

/** There is one microphone: the session it listens for, and how far it got. */
let current: { key: string; phase: Phase } | undefined;
const readers = new Set<() => void>();

function set(next: typeof current): void {
  current = next;
  for (const reader of readers) reader();
}

function watch(reader: () => void): () => void {
  readers.add(reader);
  return () => readers.delete(reader);
}

/** The microphone seen from one session: its phase there, or that another session has it. */
export function useDictation(key: string): Phase | 'elsewhere' | undefined {
  return useSyncExternalStore(watch, () => (current && current.key !== key ? 'elsewhere' : current?.phase));
}

/** Turns the microphone on for a session. Fails with what Claude Code answered. */
export async function listen(key: string): Promise<void> {
  if (current) return;
  set({ key, phase: 'starting' });
  try {
    await api.dictation('listen', key);
    set({ key, phase: 'listening' });
  } catch (failure) {
    set(undefined);
    throw failure;
  }
}

/** Turns the microphone off. Resolves to what was said. */
export async function heard(): Promise<string> {
  if (current?.phase !== 'listening') return '';
  set({ key: current.key, phase: 'writing' });
  try {
    return (await api.dictation('heard')).text;
  } finally {
    set(undefined);
  }
}

/** Turns the microphone off and drops what was said. */
export function quiet(): void {
  if (!current) return;
  set(undefined);
  void api.dictation('quiet').catch(() => undefined);
}

// A page that goes away must not leave the microphone on.
window.addEventListener('pagehide', () => {
  if (current) void fetch('/api/dictation', { method: 'POST', keepalive: true, body: '{"step":"quiet"}' });
});
