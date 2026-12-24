import { ChevronRight } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import type { Session } from '../../shared/types.ts';

/** The latest things an agent said and did, newest at the bottom. */
export function Feed({ session }: { session: Session }) {
  const box = useRef<HTMLDivElement>(null);
  const screen = session.terminal?.screen;
  const newest = screen?.join('\n') ?? session.feed.at(-1)?.at;
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [newest]);

  if (screen) {
    return (
      <div className="feed" ref={box}>
        <pre className="screen">{screen.join('\n') || 'Démarrage…'}</pre>
      </div>
    );
  }
  return (
    <div className="feed" ref={box}>
      {session.feed.map((item, index) => (
        <p key={`${item.at}.${index}`} className={`feed-${item.role}`}>
          {item.role === 'tool' && <ChevronRight size={12} />}
          <span>{item.text}</span>
        </p>
      ))}
      {session.feed.length === 0 && <p className="feed-empty">Rien à montrer pour l’instant</p>}
    </div>
  );
}
