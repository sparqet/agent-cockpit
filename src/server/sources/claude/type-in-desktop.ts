import { readFileSync } from 'node:fs';
import { Refusal } from '../../lib/errors.ts';
import { run } from '../../lib/run.ts';
import { asObject, asString } from '../../lib/values.ts';

const SCRIPT = new URL('type-in-desktop.jxa', import.meta.url);

const FAILURES: Record<string, string> = {
  permission:
    'macOS demande si l’application qui a lancé le cockpit peut contrôler Claude. Accepte dans Réglages › Confidentialité et sécurité › Accessibilité, puis renvoie.',
  closed: 'Claude Desktop n’a pas affiché cette session prête à recevoir un message. Rien n’a été envoyé.',
  draft: 'Un texte est déjà écrit dans cette session, dans Claude. Envoie-le ou efface-le, puis réessaie.',
  changed:
    'Rien n’a été envoyé : la zone de saisie de Claude a changé pendant l’envoi. Ton texte y est peut-être déjà.',
  unsent: 'Ton message est écrit dans Claude, mais pas parti. Vérifie-le là-bas, puis appuie sur Entrée.',
};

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
  throw new Refusal(
    FAILURES[result ?? ''] ?? 'L’envoi dans Claude Desktop a échoué. Vérifie là-bas avant de renvoyer.',
  );
}

function readResult(output: string): string | undefined {
  try {
    return asString(asObject(JSON.parse(output))?.result);
  } catch {
    return undefined;
  }
}
