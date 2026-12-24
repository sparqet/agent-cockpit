import { Check, Info, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { t } from '../../shared/texts/index.ts';

/** What the page tells the user in passing, with a way to take back what was just done. */
export interface Notice {
  text: string;
  undo?: () => void;
  /** The session it tells an answer for, which has not left yet. */
  answers?: string;
  /** Says why nothing was done, where the others say what was. */
  aside?: boolean;
}

interface Props {
  kind: 'good' | 'error';
  notice: Notice;
  /** How long it stays, as long as the pointer is not on it. */
  lasts: number;
  /** The same function from one drawing to the next: a new one starts the wait again. */
  onClose: () => void;
}

export function Toast({ kind, notice, lasts, onClose }: Props) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(onClose, lasts);
    return () => clearTimeout(timer);
  }, [held, lasts, notice.text, onClose]);
  const undo = () => {
    notice.undo?.();
    onClose();
  };
  return (
    <div
      className={`toast is-${kind}`}
      role={kind === 'error' ? 'alert' : 'status'}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
    >
      {kind === 'error' ? (
        <TriangleAlert size={15} />
      ) : notice.aside ? (
        <Info size={15} />
      ) : (
        <Check size={15} />
      )}
      <span>{notice.text}</span>
      {notice.undo && (
        <button className="toast-action" onClick={undo}>
          {t.dialog.undo}
        </button>
      )}
      <button className="icon" title={t.dialog.close} onClick={onClose}>
        <X size={14} />
      </button>
    </div>
  );
}
