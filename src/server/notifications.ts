import type { Session } from '../shared/types.ts';
import { run } from './lib/run.ts';

const SCRIPT = [
  'on run argv',
  'display notification (item 1 of argv) with title (item 2 of argv) subtitle (item 3 of argv)',
  'end run',
];

/** Tells the user, through macOS, that a session needs them. */
export function notify(session: Session): void {
  const text = session.ask ?? session.headline ?? 'Regarde dans le cockpit';
  const title = session.status === 'error' ? 'Un agent est bloqué' : 'Un agent t’attend';
  void run('osascript', [...SCRIPT.flatMap((line) => ['-e', line]), text, title, session.title]);
}
