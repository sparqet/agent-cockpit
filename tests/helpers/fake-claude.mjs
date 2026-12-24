#!/usr/bin/env node
// Stands in for Claude Code: same commands, same answers, no account and no network.
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';

const home = process.env.FAKE_CLAUDE_HOME;
const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
// Claude Code rewrites its registry whenever a session changes state; the cockpit watches it.
const registry = join(home, '..', 'claude', 'sessions', `${process.pid}.json`);
const running = join(home, 'running');
mkdirSync(running, { recursive: true });

if (args[0] === 'auth') {
  console.log(readFileSync(join(home, 'auth.json'), 'utf8'));
} else if (args[0] === 'agents') {
  console.log(`[${readdirSync(running).map((file) => readFileSync(join(running, file), 'utf8'))}]`);
} else {
  const sessionId = option('--session-id') ?? option('--resume');
  const file = join(running, `${process.pid}.json`);
  const status = existsSync(join(home, 'busy')) ? 'busy' : 'idle';
  writeFileSync(file, JSON.stringify({ sessionId, status, cwd: process.cwd() }));
  writeFileSync(registry, '{}');
  appendFileSync(join(home, 'launches.jsonl'), `${JSON.stringify(args)}\n`);
  process.on('SIGHUP', () => {
    rmSync(file, { force: true });
    process.exit(0);
  });
  console.log('fake claude ready\n❯ ');
  process.stdin.setRawMode?.(true);
  // Dictation as Claude Code does it: a key held down records, its release leaves the words in the prompt, and
  // the editor shortcut hands the prompt over.
  let prompt = '';
  let released;
  process.stdin.on('data', (data) => {
    const keys = data.toString();
    if (/^ +$/.test(keys)) {
      if (!released) console.log('listening…');
      clearTimeout(released);
      released = setTimeout(() => {
        released = undefined;
        prompt = 'bonjour le monde\n';
        console.log('\u001b[2J\u001b[H❯ bonjour le monde');
      }, 300);
    } else if (keys === '\u0007') {
      const file = join(home, `prompt-${process.pid}.txt`);
      writeFileSync(file, prompt);
      spawnSync(process.env.EDITOR, [file]);
      prompt = readFileSync(file, 'utf8');
      console.log(`\u001b[2J\u001b[H❯ ${prompt}`);
    } else {
      appendFileSync(join(home, 'typed.txt'), data);
    }
  });
}
