import { useEffect, useState } from 'react';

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

/** Whether the user asked their system for less movement on screen. */
export const prefersStill = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
