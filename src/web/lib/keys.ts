/** Whether a key press writes somewhere, and is not a shortcut of the page. */
export const isTyping = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('input, textarea, select, .agent-terminal') !== null;

/** The digit of a key, whatever the keyboard writes with it: a French one needs Shift for digits. */
export function digitOf(event: Pick<KeyboardEvent, 'code'>): number | undefined {
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1];
  return digit === undefined ? undefined : Number(digit);
}
