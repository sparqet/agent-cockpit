import { useRef, type ReactNode } from 'react';

/** How long a button is ignored after it slid under a still pointer: the click was meant for another. */
const SETTLE = 500;
/** Where the user last moved the pointer. */
const pointer = { x: NaN, y: NaN };
window.addEventListener(
  'pointermove',
  ({ clientX, clientY }) => Object.assign(pointer, { x: clientX, y: clientY }),
  { capture: true, passive: true },
);

interface Props {
  title: string;
  disabled: boolean;
  onSend: () => void;
  children: ReactNode;
}

/** A button that sends a message at once: it makes sure that the click was meant for it. */
export function SendButton({ title, disabled, onSend, children }: Props) {
  const slidAt = useRef(-Infinity);
  return (
    <button
      className="soft"
      title={title}
      disabled={disabled}
      onPointerEnter={({ clientX, clientY }) => {
        if (clientX === pointer.x && clientY === pointer.y) slidAt.current = Date.now();
      }}
      onClick={(event) => {
        const byKeyboard = event.detail === 0;
        if (byKeyboard || Date.now() - slidAt.current > SETTLE) onSend();
      }}
    >
      <span>{children}</span>
    </button>
  );
}
