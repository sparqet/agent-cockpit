import { useEffect, useSyncExternalStore, type RefObject } from 'react';
import type { Spot } from './wall.ts';

/** A window stays where it is this long after the user left it: the time to come back to it. */
const GRACE = 4000;

/** After a message, its window stays this long: a short exchange never moves it. */
const AFTER_A_MESSAGE = 90_000;

/** The windows the user is on, each with the spot it had when they came to it. */
let held: ReadonlyMap<string, Spot> = new Map();
const leaving = new Map<string, ReturnType<typeof setTimeout>>();
const readers = new Set<() => void>();
/** The window under the pointer, the one that has the keyboard, and those a message just left for. */
const on: { pointer?: string; keyboard?: string } = {};
const answering = new Map<string, ReturnType<typeof setTimeout>>();
/** Where each window is shown now, once the wall has told. */
let spotOf: (key: string) => Spot | undefined = () => undefined;

function set(next: Map<string, Spot>): void {
  held = next;
  for (const reader of readers) reader();
}

function hold(key: string, spot?: Spot): void {
  clearTimeout(leaving.get(key));
  leaving.delete(key);
  if (spot && !held.has(key)) set(new Map(held).set(key, spot));
}

function release(key: string): void {
  const inUse = on.pointer === key || on.keyboard === key || answering.has(key);
  if (inUse || !held.has(key) || leaving.has(key)) return;
  const forget = () => {
    leaving.delete(key);
    const next = new Map(held);
    next.delete(key);
    set(next);
  };
  leaving.set(key, setTimeout(forget, GRACE));
}

/** A message left for this session: its window waits for the answer where it is. */
export function awaitAnswer(key: string): void {
  hold(key, spotOf(key));
  clearTimeout(answering.get(key));
  const over = () => {
    answering.delete(key);
    release(key);
  };
  answering.set(key, setTimeout(over, AFTER_A_MESSAGE));
}

/** Lets windows go where the user just put them: their own move is not one to hold them against. */
export function letGo(...keys: string[]): void {
  for (const key of keys) {
    clearTimeout(leaving.get(key));
    clearTimeout(answering.get(key));
    leaving.delete(key);
    answering.delete(key);
  }
  if (keys.some((key) => held.has(key))) set(new Map([...held].filter(([key]) => !keys.includes(key))));
}

function watch(reader: () => void): () => void {
  readers.add(reader);
  return () => readers.delete(reader);
}

/** The windows that must not move: the user is reading one or writing in it. */
export function useHeld(): ReadonlyMap<string, Spot> {
  return useSyncExternalStore(watch, () => held);
}

function windowOf(target: EventTarget | null): string | undefined {
  return target instanceof Element ? target.closest<HTMLElement>('.tile[data-key]')?.dataset.key : undefined;
}

/** Holds the window under the pointer and the one that has the keyboard, given where each window is shown. */
export function useHolding(spots: RefObject<ReadonlyMap<string, Spot>>): void {
  useEffect(() => {
    spotOf = (key) => spots.current.get(key);
    const move = (by: 'pointer' | 'keyboard', key?: string) => {
      const before = on[by];
      on[by] = key;
      // Asked again while the user stays on it: a window let go after a move is held anew, where it now is.
      if (key) hold(key, spotOf(key));
      if (before && before !== key) release(before);
    };
    const over = (event: PointerEvent) => move('pointer', windowOf(event.target));
    // Without a next element, the pointer left the page.
    const out = (event: PointerEvent) => event.relatedTarget === null && move('pointer');
    const focused = (event: FocusEvent) => move('keyboard', windowOf(event.target));
    const blurred = (event: FocusEvent) => move('keyboard', windowOf(event.relatedTarget));
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerout', out);
    document.addEventListener('focusin', focused);
    document.addEventListener('focusout', blurred);
    return () => {
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerout', out);
      document.removeEventListener('focusin', focused);
      document.removeEventListener('focusout', blurred);
    };
  }, [spots]);
}
