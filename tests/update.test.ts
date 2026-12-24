import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { newerCommit, updateCommand } from '../src/server/update.ts';

const IDENTITY = ['-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', '-c', 'commit.gpgsign=false'];
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', [...IDENTITY, ...args], { cwd, encoding: 'utf8', stdio: 'pipe' }).trim();

function commit(folder: string, file: string): string {
  writeFileSync(join(folder, file), file);
  git(folder, 'add', file);
  git(folder, 'commit', '-m', `Add ${file}`);
  return git(folder, 'rev-parse', '--short=7', 'HEAD');
}

test('an update is told when the repository the cockpit was cloned from has a commit it lacks', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cockpit-update-'));
  const [author, origin, copy] = ['author', 'origin', 'copy'].map((name) => join(root, name));
  try {
    git(root, 'init', '-b', 'main', 'author');
    commit(author ?? '', 'one');
    git(root, 'clone', '--bare', 'author', 'origin');
    git(root, 'clone', 'origin', 'copy');
    git(author ?? '', 'remote', 'add', 'origin', origin ?? '');
    assert.equal(await newerCommit(copy), undefined);

    const newer = commit(author ?? '', 'two');
    git(author ?? '', 'push', 'origin', 'main');
    assert.equal(await newerCommit(copy), newer);

    // Downloaded without being taken, it is still to take.
    git(copy ?? '', 'fetch');
    assert.equal(await newerCommit(copy), newer);

    git(copy ?? '', 'pull');
    assert.equal(await newerCommit(copy), undefined);
    // A copy with work of its own lacks nothing.
    commit(copy ?? '', 'mine');
    assert.equal(await newerCommit(copy), undefined);
    // A folder that is no clone has no update to hear of.
    assert.equal(await newerCommit(tmpdir()), undefined);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the update command goes to the folder of the cockpit, whatever its name', () => {
  assert.equal(
    updateCommand('/home/sam/agent-cockpit/'),
    'cd /home/sam/agent-cockpit && git pull && npm install && npm start',
  );
  assert.equal(
    updateCommand("/home/sam/my tools/it's/"),
    `cd '/home/sam/my tools/it'\\''s' && git pull && npm install && npm start`,
  );
});
