import { Component, createRef, type ReactNode } from 'react';
import { prefersStill } from '../lib/hooks.ts';

const GLIDE = { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' };
/** A window that is new on the wall comes in, instead of appearing. */
const ARRIVAL = { duration: 200, easing: 'ease-out' };

interface Props {
  /** Changes when windows change place: only then are they followed from where they were. */
  order: string;
  children: ReactNode;
}

interface Before {
  /** What the user is on, and how far from the top of the screen it was. */
  anchor?: { element: Element; wall: Element | null; top: number };
  /** Where each window was on the page. */
  places?: Map<string, { left: number; top: number }>;
}

/** What the user is on: where they write, else the window under the pointer. */
function inUse(): Element | undefined {
  const active = document.activeElement?.closest('.tile') ? document.activeElement : null;
  return active ?? document.querySelector('.tile:hover') ?? undefined;
}

/**
 * Keeps the wall calm when it changes. What the user is on stays where it is on the screen, whatever is added
 * or removed above it, and a window that changes place glides there instead of jumping.
 */
export class Glide extends Component<Props> {
  readonly #box = createRef<HTMLDivElement>();

  #places(): Map<string, { left: number; top: number }> {
    const tiles = this.#box.current?.querySelectorAll<HTMLElement>('.tile[data-key]') ?? [];
    return new Map(
      [...tiles].map((tile) => {
        const { left, top } = tile.getBoundingClientRect();
        return [tile.dataset.key ?? '', { left: left + window.scrollX, top: top + window.scrollY }];
      }),
    );
  }

  override getSnapshotBeforeUpdate(before: Props): Before {
    const element = inUse();
    return {
      anchor: element && {
        element,
        wall: element.closest('.wall'),
        top: element.getBoundingClientRect().top,
      },
      places: before.order === this.props.order ? undefined : this.#places(),
    };
  }

  override componentDidUpdate(_props: Props, _state: unknown, { anchor, places }: Before): void {
    // A window that went to another group is not followed there: the page would jump.
    if (anchor?.element.isConnected && anchor.element.closest('.wall') === anchor.wall) {
      const moved = anchor.element.getBoundingClientRect().top - anchor.top;
      if (Math.abs(moved) >= 1) window.scrollBy(0, moved);
    }
    if (!places || prefersStill()) return;
    const tiles = this.#box.current?.querySelectorAll<HTMLElement>('.tile[data-key]') ?? [];
    for (const [key, now] of this.#places()) {
      const tile = [...tiles].find((candidate) => candidate.dataset.key === key);
      const was = places.get(key);
      if (!was) {
        tile?.animate(
          [
            { opacity: 0, transform: 'scale(0.97)' },
            { opacity: 1, transform: 'none' },
          ],
          ARRIVAL,
        );
        continue;
      }
      const [x, y] = [was.left - now.left, was.top - now.top];
      if (Math.abs(x) + Math.abs(y) < 2) continue;
      tile?.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }], GLIDE);
    }
  }

  override render(): ReactNode {
    return <div ref={this.#box}>{this.props.children}</div>;
  }
}
