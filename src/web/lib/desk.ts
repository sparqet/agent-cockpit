/** How many discussions fit side by side. */
export const MAX_PANES = 4;

/** Adds a session to those side by side. Once there is no room left, it takes the place of the one in use. */
export function withPane(panes: string[], key: string, inUse?: string): string[] {
  if (panes.includes(key)) return panes;
  if (panes.length < MAX_PANES) return [...panes, key];
  const replaced = inUse !== undefined && panes.includes(inUse) ? inUse : panes.at(-1);
  return panes.map((pane) => (pane === replaced ? key : pane));
}
