import { fileURLToPath } from 'node:url';
import type { CockpitState } from '../shared/types.ts';
import { run } from './lib/run.ts';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
/** A few times a day is enough for a notice, and no load for anyone. */
const EVERY = 6 * 60 * 60_000;
const PATIENCE = 15_000;
/** Git asks nothing of the user from here: a remote that wants a password is a remote that says nothing. */
const SILENT = { GIT_TERMINAL_PROMPT: '0', GIT_SSH_COMMAND: 'ssh -oBatchMode=yes' };
const PLAIN = /^[\w@%+=:,./-]+$/;

/**
 * The commit that the repository this folder was cloned from has and this folder lacks, when there is one.
 * Git's own command reads the remote and changes nothing here. No clone, no network, no answer: no update.
 */
export async function newerCommit(root = ROOT): Promise<string | undefined> {
  const git = (...args: string[]) => run('git', args, { cwd: root, timeout: PATIENCE, env: SILENT });
  const branch = (await git('rev-parse', '--abbrev-ref', 'HEAD')).stdout.trim();
  if (!branch || branch === 'HEAD') return undefined;
  const listed = await git('ls-remote', 'origin', `refs/heads/${branch}`);
  const [commit = ''] = listed.ok ? listed.stdout.split(/\s/) : [];
  if (!/^[0-9a-f]{40,64}$/.test(commit)) return undefined;
  // Downloaded is not enough: only what the current commit builds on is in use here.
  const inUse = await git('merge-base', '--is-ancestor', commit, 'HEAD');
  return inUse.ok ? undefined : commit.slice(0, 7);
}

/** What the user types to take the update: it replaces the cockpit that runs. */
export function updateCommand(root = ROOT): string {
  const folder = root.replace(/\/$/, '');
  const quoted = PLAIN.test(folder) ? folder : `'${folder.replaceAll("'", `'\\''`)}'`;
  return `cd ${quoted} && git pull && npm install && npm start`;
}

/** Tells whether an update exists: at start, then a few times a day. Returns what stops it. */
export function watchUpdates(tell: (update: CockpitState['update']) => void, root = ROOT): () => void {
  const check = () =>
    void newerCommit(root).then((commit) =>
      tell(commit ? { commit, command: updateCommand(root) } : undefined),
    );
  check();
  const timer = setInterval(check, EVERY);
  timer.unref();
  return () => clearInterval(timer);
}
