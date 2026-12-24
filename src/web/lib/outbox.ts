/** An answer given with one key, that has not left yet. */
export interface Answer {
  key: string;
  message: string;
}

/** How long such an answer waits before it leaves: the time to take it back. */
export const HELD_FOR = 5000;

/**
 * Holds the last answer for a moment. The next one, or the page being closed, makes it leave at once: only the
 * last answer can be taken back, and none is lost.
 */
export function makeOutbox(deliver: (answer: Answer) => void, holdFor = HELD_FOR) {
  let held: (Answer & { timer: ReturnType<typeof setTimeout> }) | undefined;
  const take = (): Answer | undefined => {
    if (!held) return undefined;
    clearTimeout(held.timer);
    const { key, message } = held;
    held = undefined;
    return { key, message };
  };
  const flush = () => {
    const answer = take();
    if (answer) deliver(answer);
  };
  return {
    hold: (answer: Answer) => {
      flush();
      held = { ...answer, timer: setTimeout(flush, holdFor) };
    },
    /** Gives back the answer that waits, which will not leave. */
    takeBack: take,
    flush,
  };
}
