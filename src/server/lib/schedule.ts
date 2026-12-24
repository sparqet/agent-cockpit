/** Groups bursts of calls by key: `action` runs once per key, `delay` ms after the first call. */
export function coalesce<Key>(delay: number, action: (key: Key) => void): (key: Key) => void {
  const waiting = new Set<Key>();
  return (key) => {
    if (waiting.has(key)) return;
    waiting.add(key);
    setTimeout(() => {
      waiting.delete(key);
      action(key);
    }, delay).unref();
  };
}

/** Runs tasks one after the other; a failure never stops the queue. */
export class SerialQueue {
  #tail: Promise<void> = Promise.resolve();

  add(task: () => Promise<void>): Promise<void> {
    this.#tail = this.#tail.then(task).catch((error: unknown) => {
      console.error('[cockpit]', error instanceof Error ? error.message : error);
    });
    return this.#tail;
  }
}
