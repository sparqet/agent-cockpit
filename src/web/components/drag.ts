import { useState, type DragEvent, type RefObject } from 'react';
import type { Session } from '../../shared/types.ts';
import { movingKey, setMoving, type Side } from '../lib/moving.ts';

interface Options {
  session: Session;
  box: RefObject<HTMLElement | null>;
  /** Which way the windows follow each other: side by side, or one under the other. */
  along: 'x' | 'y';
  /** Tells that this window is being dragged, then that it no longer is. */
  onDrag: (session?: Session) => void;
  /** Called with the key of a window dropped on this one, and where. */
  onDropped: (key: string, on: Session, side: Side) => void;
}

/** Lets a window be dragged by its handle, and others be dropped on it. */
export function useDrag({ session, box, along, onDrag, onDropped }: Options) {
  /** Where a window dragged over this one would go. */
  const [drop, setDrop] = useState<Side>();
  /** Whether the window is the one being dragged: it fades where it is, to show what moves. */
  const [lifted, setLifted] = useState(false);
  const sideAt = (event: DragEvent): Side => {
    const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
    const at = along === 'x' ? (event.clientX - left) / width : (event.clientY - top) / height;
    // A window in a feature is already with others: one dropped on it joins them.
    if (session.feature) return at < 0.5 ? 'before' : 'after';
    return at < 0.3 ? 'before' : at > 0.7 ? 'after' : 'with';
  };
  /** Takes the event for this window, when it carries another one. */
  const take = (event: DragEvent): string | undefined => {
    const moving = movingKey();
    if (!moving || moving === session.key) return undefined;
    event.preventDefault();
    event.stopPropagation();
    return moving;
  };
  const target = {
    onDragOver: (event: DragEvent) => {
      if (!take(event)) return;
      event.dataTransfer.dropEffect = 'move';
      setDrop(sideAt(event));
    },
    onDragLeave: (event: DragEvent) => {
      const inside = event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget);
      if (!inside) setDrop(undefined);
    },
    onDrop: (event: DragEvent) => {
      const moving = take(event);
      setDrop(undefined);
      if (moving) onDropped(moving, session, sideAt(event));
    },
  };
  const handle = {
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.setData('text/plain', session.key);
      event.dataTransfer.effectAllowed = 'move';
      if (box.current) event.dataTransfer.setDragImage(box.current, 20, 16);
      setMoving(session.key);
      onDrag(session);
      // After the browser took its picture of the window, which must stay plain.
      requestAnimationFrame(() => setLifted(true));
    },
    onDragEnd: () => {
      setMoving();
      onDrag(undefined);
      setLifted(false);
    },
  };
  return { drop, lifted, target, handle };
}
