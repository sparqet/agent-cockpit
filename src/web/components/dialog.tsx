import { X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import { useFocusBack } from '../lib/hooks.ts';
import { t } from '../../shared/texts/index.ts';

interface Props {
  title: string;
  onClose: () => void;
  /** Called by its main button, by Enter in a field, and by Cmd+Enter anywhere in it. */
  onSubmit?: () => void;
  children: ReactNode;
}

/** A small window over the page: closed by Escape, its cross or a click beside it. */
export function Dialog({ title, onClose, onSubmit, children }: Props) {
  useFocusBack();
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form
        className="dialog"
        role="dialog"
        aria-modal
        aria-label={title}
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit?.();
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
          event.preventDefault();
          event.currentTarget.requestSubmit();
        }}
      >
        <header>
          <h1>{title}</h1>
          <button type="button" className="icon" title={t.dialog.closeKey} onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        {children}
      </form>
    </div>
  );
}
