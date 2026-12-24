/** Time the pointer rests on a control before its name shows. */
const DELAY = 250;
const GAP = 8;

/**
 * Names the controls under the pointer, sooner and more readably than the browser does. It takes over every
 * `title` on the page, so a control only has to carry one.
 */
export function showTooltips(): void {
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.setAttribute('role', 'tooltip');
  tip.hidden = true;
  document.body.append(tip);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let shown: Element | undefined;

  const hide = () => {
    clearTimeout(timer);
    tip.hidden = true;
    shown = undefined;
  };
  const show = (target: HTMLElement) => {
    // The browser would show its own after a second: the name moves where it will not.
    if (target.title) {
      target.dataset.tip = target.title;
      if (!target.textContent.trim()) target.setAttribute('aria-label', target.title);
      target.removeAttribute('title');
    }
    const text = target.dataset.tip;
    // A title that only repeats what is written in full needs no bubble.
    const cut = target.scrollWidth > target.clientWidth || target.scrollHeight > target.clientHeight;
    if (!text || (text === target.textContent.trim() && !cut)) return;
    tip.textContent = text;
    tip.hidden = false;
    const place = target.getBoundingClientRect();
    const { width, height } = tip.getBoundingClientRect();
    const left = place.left + place.width / 2 - width / 2;
    const above = place.top - height - GAP;
    tip.style.left = `${Math.max(GAP, Math.min(left, innerWidth - width - GAP))}px`;
    tip.style.top = `${above < GAP ? place.bottom + GAP : above}px`;
  };

  document.addEventListener('pointerover', (event) => {
    const target = event.target instanceof Element ? event.target.closest('[title], [data-tip]') : null;
    if (target === shown) return;
    hide();
    if (!(target instanceof HTMLElement)) return;
    shown = target;
    timer = setTimeout(() => show(target), DELAY);
  });
  for (const gone of ['pointerdown', 'keydown', 'wheel', 'blur'] as const) {
    window.addEventListener(gone, hide, { capture: true, passive: true });
  }
}
