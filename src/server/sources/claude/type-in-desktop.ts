import { readFileSync } from 'node:fs';
import { Refusal } from '../../lib/errors.ts';
import { run } from '../../lib/run.ts';
import { asObject, asString } from '../../lib/values.ts';
import { t } from '../../../shared/texts/index.ts';

const SCRIPT = new URL('type-in-desktop.jxa', import.meta.url);

/** What the script answers when it could not send, each with its explanation. */
const FAILURES = ['permission', 'closed', 'draft', 'changed', 'unsent'] as const;

/** A session of the desktop app: the id the app uses, and the name it shows in its list. */
export interface DesktopTarget {
  appId: string;
  title: string;
}

/** Address of a session in the desktop app, given the id the app itself uses. */
export function desktopLink(appId: string): string {
  return `claude://claude.ai/epitaxy/${appId}`;
}

let last: Promise<unknown> = Promise.resolve();

/**
 * Sends a message in Claude Desktop the way its user does, which keeps one conversation, visible on both
 * sides. The app has no other way in: a message from a program arrives there as another agent's.
 */
export function typeInDesktop(target: DesktopTarget, text: string): Promise<void> {
  // One at a time: they share the app's window and its message box.
  const turn = last.then(() => type(target, text));
  last = turn.catch(() => undefined);
  return turn;
}

async function type({ appId, title }: DesktopTarget, text: string): Promise<void> {
  const { ok, stdout, stderr } = await run(
    'osascript',
    ['-l', 'JavaScript', '-e', readFileSync(SCRIPT, 'utf8')],
    { input: JSON.stringify({ link: desktopLink(appId), session: appId, title, text }), timeout: 45_000 },
  );
  const result = ok ? readResult(stdout) : undefined;
  if (result === 'sent') return;
  if (!result) console.error('[cockpit] Claude Desktop:', stderr.split('\n')[0]);
  throw new Refusal(t.desktop[FAILURES.find((failure) => failure === result) ?? 'failed']);
}

function readResult(output: string): string | undefined {
  try {
    return asString(asObject(JSON.parse(output))?.result);
  } catch {
    return undefined;
  }
}
