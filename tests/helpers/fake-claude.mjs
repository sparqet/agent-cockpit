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
} else if (args.includes('--cloud')) {
  // A message left to a cloud session: noted, and answered the way the documentation says.
  const id = option('--cloud');
  const message = readFileSync(0, 'utf8');
  const lost = id.endsWith('gone');
  if (!lost) appendFileSync(join(home, 'cloud-sent.jsonl'), `${JSON.stringify({ id, message })}\n`);
  console.log(
    JSON.stringify(
      lost ? { ok: false, session_id: id, error: 'Session not found' } : { ok: true, session_id: id },
    ),
  );
} else if (args.includes('--teleport')) {
  // The list of the cloud sessions of the project git names. It leaves with Escape; any other key is noted.
  const { stdout } = spawnSync('git', ['config', 'remote.origin.url'], { encoding: 'utf8' });
  appendFileSync(
    join(home, 'cloud-lists.jsonl'),
    `${JSON.stringify({ cwd: process.cwd(), origin: stdout.trim() })}\n`,
  );
  const list = join(home, 'cloud.txt');
  console.log(existsSync(list) ? readFileSync(list, 'utf8') : 'No cloud sessions');
  process.stdin.setRawMode?.(true);
  process.stdin.on('data', (data) => {
    if (data.toString() === '\u001b') process.exit(0);
    appendFileSync(join(home, 'cloud-keys.txt'), data);
  });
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
