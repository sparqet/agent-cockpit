import { useRef, type PointerEvent } from 'react';
import { MAX_HEIGHT, MIN_HEIGHT, type Size } from '../../shared/types.ts';
import { t } from '../../shared/texts/index.ts';

/** Heights go by steps, so that windows side by side are easily given the same one. */
const STEP = 10;
/** A press that does not travel this far is a click, not a resize. */
const TRAVEL = 4;

interface Props {
  /** How many columns the window spans now, and how many its wall has. */
  span: number;
  columns: number;
  /** The size under the pointer while it is dragged. */
  onPreview: (size: Size) => void;
  /** The size to keep; null gives the window back its own. */
  onDone: (size: Size | null) => void;
}

/** The corner a window is resized by: dragged to size it, double-clicked to let it size itself again. */
export function Grip({ span, columns, onPreview, onDone }: Props) {
  const drag = useRef<{ tile: Element; column: number; gap: number; x: number; y: number; moved: boolean }>(
    undefined,
  );
  const sizeAt = (event: PointerEvent): Size | undefined => {
    const from = drag.current;
    if (!from) return undefined;
    from.moved ||= Math.hypot(event.clientX - from.x, event.clientY - from.y) > TRAVEL;
    if (!from.moved) return undefined;
    const { left, top } = from.tile.getBoundingClientRect();
    const wide = Math.round((event.clientX - left + from.gap) / (from.column + from.gap));
    const tall = Math.round((event.clientY - top) / STEP) * STEP;
    return {
      columns: Math.min(Math.max(wide, 1), columns),
      height: Math.min(Math.max(tall, MIN_HEIGHT), MAX_HEIGHT),
    };
  };
  const start = (event: PointerEvent<HTMLElement>) => {
    const tile = event.currentTarget.closest('.tile');
    if (!tile?.parentElement) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const gap = parseFloat(getComputedStyle(tile.parentElement).columnGap) || 0;
    const column = (tile.getBoundingClientRect().width - gap * (span - 1)) / span;
    drag.current = { tile, column, gap, x: event.clientX, y: event.clientY, moved: false };
  };
  const end = (event: PointerEvent) => {
    const size = sizeAt(event);
    drag.current = undefined;
    if (size) onDone(size);
  };
  return (
    <span
      className="grip"
      title={t.tile.resize}
      onPointerDown={start}
      onPointerMove={(event) => {
        const size = sizeAt(event);
        if (size) onPreview(size);
      }}
      onPointerUp={end}
      onPointerCancel={() => (drag.current = undefined)}
      onDoubleClick={() => onDone(null)}
    />
  );
}
