import { createContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/** How many columns the wall around a window has: a window cannot span more. */
export const Columns = createContext(1);

/** A grid of windows, which tells them how many columns it has room for. */
export function Wall({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(1);
  useLayoutEffect(() => {
    const wall = box.current;
    if (!wall) return;
    // Counted as the style sheet does: a window that spans too many columns would add one to the grid itself.
    const count = () => {
      const style = getComputedStyle(wall);
      const gap = parseFloat(style.columnGap) || 0;
      const narrowest = parseFloat(style.getPropertyValue('--window')) || wall.clientWidth;
      setColumns(Math.max(1, Math.floor((wall.clientWidth + gap) / (narrowest + gap))));
    };
    count();
    const observer = new ResizeObserver(count);
    observer.observe(wall);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="wall" ref={box}>
      <Columns value={columns}>{children}</Columns>
    </div>
  );
}
