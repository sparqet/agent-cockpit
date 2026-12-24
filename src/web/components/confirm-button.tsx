import { useEffect, useState, type ReactNode } from 'react';

/** How long the button waits for its second click. */
const ARMED = 4000;

interface Props {
  /** What it does, then what the second click is asked with. */
  children: ReactNode;
  confirm: string;
  title?: string;
  onConfirm: () => void;
}

/** A button for what cannot be taken back: the first click asks, the second one does it. */
export function ConfirmButton({ children, confirm, title, onConfirm }: Props) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), ARMED);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button
      className={`soft ${armed ? 'is-armed' : ''}`}
      title={title}
      onBlur={() => setArmed(false)}
      onClick={() => {
        setArmed(!armed);
        if (armed) onConfirm();
      }}
    >
      {armed ? confirm : children}
    </button>
  );
}
