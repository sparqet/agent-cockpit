import { existsSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { t } from '../shared/texts/index.ts';

const known = new Map<string, string>();

/** Folder holding `.git`, starting from `folder` and going up. */
function gitRoot(folder: string): string | undefined {
  for (let current = folder; ; current = dirname(current)) {
    if (existsSync(join(current, '.git'))) return current;
    if (current === dirname(current)) return undefined;
  }
}

/** Main repository of a checkout: a linked worktree has a `.git` file that points to it. */
function gitConfig(root: string): string | undefined {
  const git = join(root, '.git');
  try {
    if (statSync(git).isDirectory()) return readFileSync(join(git, 'config'), 'utf8');
    const target = /^gitdir: (.+)$/m.exec(readFileSync(git, 'utf8'))?.[1];
    return target ? readFileSync(join(resolve(root, target), '..', '..', 'config'), 'utf8') : undefined;
  } catch {
    return undefined;
  }
}

export function repoName(gitConfigText: string): string | undefined {
  const url = /\[remote "origin"\][^[]*?url\s*=\s*(\S+)/.exec(gitConfigText)?.[1];
  return url ? /([^/:]+?)(?:\.git)?\/?$/.exec(url)?.[1] : undefined;
}

const origins = new Map<string, string | undefined>();

/** Address of the repository a folder belongs to, without the password some hold. */
export function originOf(cwd: string): string | undefined {
  if (!origins.has(cwd)) {
    const root = gitRoot(cwd);
    const url = /\[remote "origin"\][^[]*?url\s*=\s*(\S+)/.exec((root && gitConfig(root)) ?? '')?.[1];
    origins.set(cwd, url?.replace(/^(\w+:\/\/)[^/@]*@/, '$1'));
  }
  return origins.get(cwd);
}

/** Name under which a session is grouped: its repository, or else its folder. */
export function projectName(cwd?: string, repo?: string): string {
  if (repo) return repo.split('/').at(-1) ?? repo;
  if (!cwd) return t.sessions.noProject;
  const cached = known.get(cwd);
  if (cached) return cached;
  // A worktree that was deleted since still belongs to its repository.
  const folder = cwd.replace(/\/\.claude\/worktrees\/.*$/, '');
  if (folder.includes('/scratch-workspaces/')) return t.sessions.noProject;
  const root = gitRoot(folder);
  const name = (root && repoName(gitConfig(root) ?? '')) ?? basename(root ?? folder);
  known.set(cwd, name);
  return name;
}
