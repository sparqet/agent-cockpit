import type { Session } from '../shared/types.ts';
import { run } from './lib/run.ts';
import { t } from '../shared/texts/index.ts';

const SCRIPT = [
  'on run argv',
  'display notification (item 1 of argv) with title (item 2 of argv) subtitle (item 3 of argv)',
  'end run',
];

/** Tells the user, through macOS, that a session needs them. */
export function notifyNeed(session: Session): void {
  const text = session.ask ?? session.headline ?? t.notification.look;
  notify(session, text, session.status === 'error' ? t.notification.stuck : t.notification.awaits);
}

/** Tells the user, through macOS, something about a session. */
export function notify(session: Session, text: string, title = 'Agent Cockpit'): void {
  void run('osascript', [...SCRIPT.flatMap((line) => ['-e', line]), text, title, session.title]);
}
