import { useEffect, useRef, type ReactNode } from 'react';

interface Props {
  className?: string;
  title?: string;
  label: ReactNode;
  children: ReactNode;
}

/** A button that opens a small panel, closed by a click elsewhere or by Escape. */
export function Menu({ className = '', title, label, children }: Props) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const inside = event.target instanceof Node && box.current?.contains(event.target);
      const leaves = event instanceof KeyboardEvent ? event.key === 'Escape' : !inside;
      if (box.current && leaves) box.current.open = false;
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, []);
  return (
    <details className="menu" ref={box}>
      <summary className={className} title={title} aria-label={title}>
        {label}
      </summary>
      <div>{children}</div>
    </details>
  );
}
