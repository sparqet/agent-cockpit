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
  // The list of the cloud sessions of the project git names, or one of them. Every key is noted.
  const { stdout } = spawnSync('git', ['config', 'remote.origin.url'], { encoding: 'utf8' });
  const asked = option('--teleport');
  appendFileSync(
    join(home, 'cloud-lists.jsonl'),
    `${JSON.stringify({ cwd: process.cwd(), origin: stdout.trim(), asked })}\n`,
  );
  const read = (name) => (existsSync(join(home, name)) ? readFileSync(join(home, name), 'utf8') : undefined);
  const list = (read('cloud.txt') ?? 'No cloud sessions').split('\n');
  const rows = list.flatMap((line, index) => (/^\s*❯?\s*\d+\. /.test(line) ? [index] : []));
  const talks = JSON.parse(read('cloud-talks.json') ?? '[]');
  let cursor = 0;
  let talk;
  let typed = '';
  const draw = (text) => console.log(`\u001b[2J\u001b[H${text}`);
  const load = (found) => {
    if (!found) process.exit(1);
    // The real one puts the folder it runs in on the branch of the session, wherever git is pointed at.
    const { GIT_DIR, GIT_WORK_TREE, ...env } = process.env;
    if (GIT_DIR && GIT_WORK_TREE) spawnSync('git', ['checkout', '-q', '-b', 'theirs'], { env });
    talk = found;
    draw('Session resumed\n\n❯ ');
  };
  const drawList = () =>
    draw(
      list
        .map((line, index) => (rows.includes(index) ? line.replace('❯', ' ') : line))
        .map((line, index) => (index === rows[cursor] ? line.replace(/ (\s*\d+\. )/, '❯$1') : line))
        .join('\n'),
    );
  // Like the real one, it writes the conversation down once a command is run in it, and adds lines of its own.
  const exportTo = (path) => {
    const now = new Date().toISOString();
    const added = {
      type: 'user',
      uuid: 'x1',
      timestamp: now,
      message: { role: 'user', content: `<local-command-stdout>Exported to ${path}</local-command-stdout>` },
    };
    const url = `https://claude.ai/code/${talk.id}`;
    const note = {
      parentUuid: null,
      type: 'attachment',
      timestamp: now,
      attachment: { type: 'remote_session_change', url },
    };
    const project = join(home, '..', 'claude', 'projects', 'copied');
    mkdirSync(project, { recursive: true });
    const file = join(project, `${option('--session-id')}.jsonl`);
    const lines = [...talk.entries, note, added].map((entry) => `${JSON.stringify(entry)}\n`);
    // It comes in several steps, the export last.
    writeFileSync(path, 'exported');
    writeFileSync(file, '{"type":"mode"}\n');
    setTimeout(() => appendFileSync(file, lines.join('')), 400);
  };
  if (asked) load(talks.find(({ id }) => id === asked));
  else drawList();
  process.stdin.setRawMode?.(true);
  process.stdin.on('data', (data) => {
    const keys = data.toString();
    if (keys === '\u001b') process.exit(0);
    appendFileSync(join(home, 'cloud-keys.txt'), `${JSON.stringify(keys)}\n`);
    if (talk && keys === '\r') exportTo(typed.replace('/export ', ''));
    else if (talk) typed += keys;
    else if (keys === '\r') load(talks.find(({ title }) => list[rows[cursor]].endsWith(title)));
    else if (keys === '\u001b[B') {
      cursor = (cursor + 1) % rows.length;
      drawList();
    }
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
