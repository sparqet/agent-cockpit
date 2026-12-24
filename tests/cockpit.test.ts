import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { FastifyInstance } from 'fastify';
import { Actions } from '../src/server/actions.ts';
import { createApp } from '../src/server/app.ts';
import { ConfigFile } from '../src/server/config.ts';
import { Hub } from '../src/server/hub.ts';
import { ClaudeSource } from '../src/server/sources/claude/source.ts';
import { Store } from '../src/server/store.ts';
import { Terminals } from '../src/server/terminals.ts';
import type { Session } from '../src/shared/types.ts';
import { fakeCapy } from './helpers/capy.ts';
import { answered, fakeWorld, said, text, until, type World } from './helpers/world.ts';

const FREE = '11111111-1111-4111-8111-111111111111';
const HELD = '22222222-2222-4222-8222-222222222222';
const DESKTOP = '33333333-3333-4333-8333-333333333333';

let world: World;
let app: FastifyInstance;
let hub: Hub;
let store: Store;
let claude: ClaudeSource;
let terminals: Terminals;
let actions: Actions;
const capy = fakeCapy({
  capy_projects: 'project_1  Shop  team/shop@main',
  capy_new:
    'jam_09  [working]  New one\n    last activity 2026-01-03T10:00:00Z  model m-1  project project_1',
});
let cookie: string;
let cwd: string;
let stopped = false;

before(async () => {
  world = fakeWorld();
  cwd = world.folder('work/app');
  world.transcript('app', FREE, [said(1, 'First request', { cwd }), answered(2, [text('First answer')])]);
  world.transcript('app', HELD, [said(1, 'Held request', { cwd }), answered(2, [text('Held answer')])]);
  world.transcript('app', DESKTOP, [said(1, 'Desktop request', { cwd }), answered(2, [text('Done')])]);
  world.inDesktop(DESKTOP, 'local_abc');
  world.elsewhere(HELD, 'idle');
  const config = new ConfigFile(world.paths.data);
  store = new Store(world.paths.data);
  hub = new Hub(store, () => undefined);
  claude = new ClaudeSource(world.paths, store, { usage: () => undefined, progress: () => undefined });
  terminals = new Terminals(
    (terminal) => hub.terminalChanged(terminal),
    (terminal) => hub.terminalClosed(terminal),
  );
  actions = new Actions({
    config,
    paths: world.paths,
    hub,
    terminals,
    claude,
    capy: capy.source,
    sources: [claude],
    rests: 200,
    starts: 0,
  });
  const { token, port } = config.value;
  cookie = `cockpit=${token}`;
  app = await createApp({
    port,
    token,
    hub,
    actions,
    terminals,
    sources: [claude],
    version: 'v1',
    webRoot: '',
    quit: () => (stopped = true),
  });
  await claude.start(hub);
  await until(() => hub.state().sessions.length === 3);
});

after(async () => {
  terminals.closeAll();
  actions.close();
  claude.stop();
  capy.source.stop();
  await app.close();
  store.close();
  world.cleanUp();
});

const request = (
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  url: string,
  body?: object,
  headers: object = {},
) => app.inject({ method, url, payload: body, headers: { host: 'localhost:4400', cookie, ...headers } });

async function act(id: string, action: string, body: object = {}) {
  const response = await request('POST', `/api/sessions/claude:${id}/${action}`, body);
  return { code: response.statusCode, ...response.json<{ key?: string; error?: string }>() };
}

function session(key: string | undefined): Session {
  const found = hub.session(key ?? '');
  assert.ok(found, `no session ${key}`);
  return found;
}

test('refuses other sites, other hosts and visitors without the token', async () => {
  const code = async (headers: object) => (await request('GET', '/api/none', undefined, headers)).statusCode;
  assert.equal(await code({}), 404);
  assert.equal(await code({ cookie: '' }), 401);
  assert.equal(await code({ cookie: 'cockpit=wrong' }), 401);
  assert.equal(await code({ host: 'evil.example' }), 403);
  assert.equal(await code({ origin: 'https://evil.example' }), 403);
});

test('shows a conversation', async () => {
  const page = (await request('GET', `/api/sessions/claude:${FREE}/messages`)).json<{ items: object[] }>();
  assert.equal(page.items.length, 2);
});

test('never touches a session held by another application', async () => {
  for (const status of ['idle', 'busy']) {
    world.elsewhere(HELD, status);
    const { code, error } = await act(HELD, 'send', { text: 'Hello' });
    assert.equal(code, 409);
    assert.match(error ?? '', /another application/);
  }
});

test('writes in the very session of Claude Desktop, even at work', async () => {
  const key = `claude:${DESKTOP}`;
  world.elsewhere(DESKTOP, 'busy');
  await claude.liveStatus(DESKTOP);
  await until(() => session(key).status === 'working');
  assert.equal(session(key).reach, 'desktop');
  const text = 'Vas-y « maintenant »\n"et" $HOME';
  assert.deepEqual(await act(DESKTOP, 'send', { text }), { code: 200, key });
  assert.deepEqual(world.typedInDesktop(), {
    link: 'claude://claude.ai/epitaxy/local_abc',
    session: 'local_abc',
    title: 'In Desktop',
    text,
  });
  assert.equal(session(key).terminal, undefined);
  await act(DESKTOP, 'open');
  assert.ok(world.opened().endsWith('claude://claude.ai/epitaxy/local_abc'));
});

test('says when a message did not leave Claude Desktop', async () => {
  for (const [result, message] of [
    ['draft', /already written/],
    ['closed', /Nothing was sent/],
    ['surprise', /Check there/],
  ] as const) {
    world.desktopAnswers(result);
    const { code, error } = await act(DESKTOP, 'send', { text: 'Hello' });
    assert.equal(code, 409);
    assert.match(error ?? '', message);
  }
});

test('a message prepared for a session at work leaves when it has finished, or when asked', async () => {
  const url = `/api/sessions/claude:${DESKTOP}/queue`;
  const queue = () => session(`claude:${DESKTOP}`).queue ?? [];
  world.desktopAnswers('sent');
  world.elsewhere(DESKTOP, 'busy');
  await claude.liveStatus(DESKTOP);
  await until(() => session(`claude:${DESKTOP}`).status === 'working');
  assert.equal((await request('POST', url, { text: '  ' })).statusCode, 409);
  assert.equal((await request('POST', url, { text: 'Then the tests' })).statusCode, 200);
  assert.equal((await request('POST', url, { text: 'Never mind' })).statusCode, 200);
  await until(() => queue().length === 2);
  assert.equal((await request('DELETE', `${url}/${queue()[1]?.id}`)).statusCode, 200);
  await until(() => queue().length === 1);
  assert.equal((await request('POST', `${url}/${queue()[0]?.id}`)).statusCode, 200);
  await until(() => queue().length === 0);
  assert.equal(world.typedInDesktop().text, 'Then the tests');
});

test('writes to a cloud session once its discussion told its id', async () => {
  const lastAt = Date.now();
  const seen = { agent: 'claude', id: 'cloud-1', title: 'Audit', status: 'unknown', reach: 'cloud' } as const;
  hub.upsert({ ...seen, live: false, lastAt, canOpen: true });
  const url = '/api/sessions/claude:cloud-1';
  await until(() => hub.session('claude:cloud-1') !== undefined);
  assert.deepEqual((await request('GET', `${url}/messages`)).json(), { items: [] });
  assert.equal((await act('cloud-1', 'send', { text: 'Go on' })).code, 409);
  hub.upsert({ ...seen, status: 'done', live: false, lastAt, canOpen: true, cloudId: 'session_01AbCdEfGh' });
  await until(() => hub.session('claude:cloud-1')?.cloudId !== undefined);
  assert.deepEqual(await act('cloud-1', 'send', { text: 'Go on' }), { code: 200, key: 'claude:cloud-1' });
  assert.deepEqual(JSON.parse(world.cloud('sent.jsonl')[0] ?? ''), {
    id: 'session_01AbCdEfGh',
    message: 'Go on',
  });
  await until(() => hub.session('claude:cloud-1')?.status === 'working');
  await act('cloud-1', 'open');
  assert.ok(world.opened().endsWith('https://claude.ai/code/session_01AbCdEfGh'));
  // The cloud keeps a message until it is read: nothing is prepared for it here.
  assert.equal((await request('POST', `${url}/queue`, { text: 'Later' })).statusCode, 409);
  hub.remove('claude:cloud-1');
});

test('resumes a free session itself, then types into it', async () => {
  const { key } = await act(FREE, 'send', { text: '-starts with a dash' });
  assert.equal(key, `claude:${FREE}`);
  const launch = await waitForLaunch(' -starts with a dash');
  assert.equal(launch[launch.indexOf('--resume') + 1], FREE);
  await until(() => session(key).reach === 'direct');
  assert.equal((await act(FREE, 'send', { text: 'two\nlines\u001b[A' })).code, 200);
  await until(() => world.typed().endsWith('\r'));
  assert.equal(world.typed(), '\u001b[200~two\nlines[A\u001b[201~\r');
});

test('dictates with Claude’s own voice, for any session, and sends nothing', async () => {
  const dictation = async (body: object) => {
    const response = await request('POST', '/api/dictation', body);
    return { code: response.statusCode, ...response.json<{ text?: string; error?: string }>() };
  };
  const before = world.typed();
  assert.deepEqual(await dictation({ step: 'listen', key: `claude:${HELD}` }), { code: 200, text: '' });
  assert.deepEqual(await dictation({ step: 'heard' }), { code: 200, text: 'bonjour le monde' });
  // A second time, with the Claude Code that already listens.
  assert.equal((await dictation({ step: 'listen', key: `claude:${DESKTOP}` })).code, 200);
  assert.equal((await dictation({ step: 'heard' })).text, 'bonjour le monde');
  assert.equal(world.typed(), before);
  const listener = world.launches().find((launch) => launch.includes('--tools'));
  const id = listener?.[listener.indexOf('--session-id') + 1];
  assert.match(listener?.join(' ') ?? '', /"mode":"hold","autoSubmit":false/);
  assert.equal(
    hub.state().sessions.some((known) => known.id === id),
    false,
  );
});

test('a session can be shared with Claude, then keeps running when shown there', async () => {
  const key = `claude:${FREE}`;
  assert.equal((await act(FREE, 'share')).code, 200);
  await until(() => session(key).terminal?.shared === true && session(key).reach === 'direct');
  assert.ok(
    world
      .launches()
      .at(-1)
      ?.some((argument) => argument.startsWith('--remote-control=')),
  );
  assert.equal((await act(FREE, 'open')).code, 200);
  assert.ok(world.opened().endsWith(`claude://resume?session=${FREE}`));
  assert.ok(session(key).terminal);
});

test('stopping an agent keeps its conversation', async () => {
  await act(FREE, 'stop');
  await until(() => session(`claude:${FREE}`).terminal === undefined);
  await claude.liveStatus(FREE);
  await until(() => session(`claude:${FREE}`).reach === 'resume');
});

test('never starts Claude on a billed key', async () => {
  world.signIn({ loggedIn: true, authMethod: 'api_key' });
  const { code, error } = await act(FREE, 'send', { text: 'Hello' });
  assert.equal(code, 409);
  assert.match(error ?? '', /API key/);
  world.signIn({ loggedIn: true, authMethod: 'claude.ai' });
});

test('changes language at once: its sessions, its refusals and its settings', async () => {
  const key = `claude:${HELD}`;
  world.elsewhere(HELD, 'waiting');
  await claude.liveStatus(HELD);
  await until(() => session(key).ask === 'Awaits you');
  assert.equal((await request('PUT', '/api/language', { locale: 'de' })).statusCode, 400);
  assert.equal((await request('PUT', '/api/language', { locale: 'fr' })).statusCode, 200);
  await until(() => session(key).ask === 'Attend ton intervention');
  assert.equal(hub.state().locale, 'fr');
  assert.match((await act(HELD, 'send', { text: 'Hello' })).error ?? '', /autre application/);
  assert.equal(new ConfigFile(world.paths.data).value.locale, 'fr');
  await request('PUT', '/api/language', { locale: 'en' });
  await until(() => session(key).ask === 'Awaits you');
  world.elsewhere(HELD, 'idle');
});

test('a window keeps the place and the size the user gave it', async () => {
  const url = `/api/sessions/claude:${FREE}`;
  const size = { columns: 2, height: 420 };
  assert.equal((await request('PATCH', url, { place: -12.5, size })).statusCode, 200);
  await until(() => session(`claude:${FREE}`).place === -12.5);
  assert.deepEqual(session(`claude:${FREE}`).size, size);
  assert.deepEqual(store.marks().get(`claude:${FREE}`)?.size, size);
  // Pinning it changes nothing else, and a null size gives the window back its own.
  await request('PATCH', url, { pinned: true });
  await until(() => session(`claude:${FREE}`).pinned);
  assert.equal(session(`claude:${FREE}`).place, -12.5);
  await request('PATCH', url, { pinned: false, size: null });
  await until(() => !session(`claude:${FREE}`).pinned);
  assert.equal(session(`claude:${FREE}`).size, undefined);
  assert.equal((await request('PATCH', url, { size: { columns: 0 } })).statusCode, 400);
  assert.equal((await request('PATCH', url, { size: { columns: 2, height: 9000 } })).statusCode, 400);
});

test('a hidden window comes back when something new happens', async () => {
  const url = `/api/sessions/claude:${FREE}`;
  await request('PATCH', url, { settled: true });
  await until(() => session(`claude:${FREE}`).settled);
  world.transcript('app', FREE, [answered(120, [text('News')])]);
  await until(() => !session(`claude:${FREE}`).settled);
  assert.equal(session(`claude:${FREE}`).headline, 'News');
});

test('renames a session where it lives, or here when that cannot be done', async () => {
  const rename = async (id: string, title: string) => {
    const url = `/api/sessions/claude:${id}/title`;
    const headers = { host: 'localhost:4400', cookie };
    return (await app.inject({ method: 'PUT', url, payload: { title }, headers })).statusCode;
  };
  world.desktopAnswers('sent');
  assert.equal(await rename(DESKTOP, '  Wallets\nfor  clients '), 200);
  // Claude's own command: its applications then show the same name.
  assert.equal(world.typedInDesktop().text, '/rename Wallets for clients');
  assert.equal(store.marks().get(`claude:${DESKTOP}`)?.title, undefined);
  assert.equal(await rename(HELD, 'Held elsewhere'), 200);
  await until(() => session(`claude:${HELD}`).title === 'Held elsewhere');
  assert.equal(await rename(HELD, ' / '), 409);
});

test('features are made, joined, renamed and gone with their last session', async () => {
  const names = () => hub.meta.features.map(({ name, color }) => `${name} ${color}`);
  const put = async (id: string, feature: string | null) =>
    (await request('PATCH', `/api/sessions/claude:${id}`, { feature })).statusCode;
  assert.equal(await put(FREE, ' Wallet '), 200);
  assert.equal(await put(HELD, 'wallet'), 200);
  assert.equal(await put(DESKTOP, 'KYC'), 200);
  assert.equal(await put(FREE, '  '), 409);
  assert.deepEqual(names(), ['Wallet 0', 'KYC 1']);
  await until(() => session(`claude:${HELD}`).feature === 'Wallet');
  const headers = { host: 'localhost:4400', cookie };
  const payload = { from: 'Wallet', to: 'Wallets' };
  await app.inject({ method: 'PUT', url: '/api/features', payload, headers });
  assert.deepEqual(names(), ['Wallets 0', 'KYC 1']);
  assert.equal(store.marks().get(`claude:${FREE}`)?.feature, 'Wallets');
  await put(FREE, null);
  await put(HELD, 'KYC');
  assert.deepEqual(names(), ['KYC 1']);
  await until(() => session(`claude:${FREE}`).feature === undefined);
  // Undone, it leaves its sessions in none and says which they were, to take it back.
  const undone = await app.inject({ method: 'DELETE', url: '/api/features/KYC', headers });
  assert.deepEqual(
    undone.json<{ keys: string[] }>().keys.toSorted(),
    [`claude:${DESKTOP}`, `claude:${HELD}`].toSorted(),
  );
  assert.deepEqual(names(), []);
  assert.equal(store.marks().get(`claude:${HELD}`)?.feature, undefined);
});

test('makes room for a new version, but never cuts an agent at work', async () => {
  assert.deepEqual((await request('GET', '/api/version')).json(), { version: 'v1' });
  world.keepBusy();
  const { key } = await act(FREE, 'resume');
  await until(() => session(key).status === 'working');
  const refused = await request('POST', '/api/quit');
  assert.equal(refused.statusCode, 409);
  assert.equal(stopped, false);
  await act(FREE, 'stop');
  await until(() => session(key).terminal === undefined);
  assert.equal((await request('POST', '/api/quit')).statusCode, 200);
  await until(() => stopped);
});

async function waitForLaunch(message: string): Promise<string[]> {
  const find = () => {
    try {
      return world.launches().find((args) => args.at(-1) === message);
    } catch {
      return undefined;
    }
  };
  await until(() => find() !== undefined);
  return find() ?? [];
}

test('starts a Capy thread in one of its projects, with a request', async () => {
  await request('POST', '/api/agents/refresh');
  const offered = hub.state().agents.find(({ id }) => id === 'capy');
  assert.deepEqual(offered?.places, [{ id: 'project_1', name: 'Shop' }]);
  const empty = await request('POST', '/api/agents', { agent: 'capy', cwd: 'project_1', prompt: ' ' });
  assert.equal(empty.statusCode, 409);
  const started = await request('POST', '/api/agents', {
    agent: 'capy',
    cwd: 'project_1',
    prompt: 'Add a page',
    feature: 'Pages',
  });
  assert.equal(started.json<{ key: string }>().key, 'capy:jam_09');
  assert.deepEqual(capy.calls().at(-1), ['capy_new', { project: 'project_1', text: 'Add a page' }]);
  // Its window comes later, already under the feature.
  assert.ok(hub.state().features.some(({ name }) => name === 'Pages'));
  hub.upsert({
    agent: 'capy',
    id: 'jam_09',
    title: 'New one',
    status: 'working',
    reach: 'direct',
    live: true,
    lastAt: Date.now(),
  });
  await until(() => hub.session('capy:jam_09')?.feature === 'Pages');
});

test('shows a session as starting once a message left for it, until its agent takes it up', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  const ownStore = new Store(world.folder('awaited'));
  const own = new Hub(ownStore, () => undefined);
  const settle = () => t.mock.timers.tick(200);
  const seen = (agent: string, reach: 'remote' | 'desktop', patch: object = {}) => {
    own.upsert({
      agent,
      id: 't',
      status: 'attention',
      ask: 'Go?',
      live: false,
      lastAt: 900_000,
      reach,
      ...patch,
    });
    settle();
    return own.session(`${agent}:t`);
  };
  // A cloud agent: its service notes the message at once, and wakes up later.
  seen('capy', 'remote');
  own.sent('capy:t');
  settle();
  const awaited = own.session('capy:t');
  assert.deepEqual([awaited?.status, awaited?.sent, awaited?.ask], ['working', 1_000_200, undefined]);
  assert.equal(seen('capy', 'remote', { lastAt: 1_000_100 })?.sent, 1_000_200);
  t.mock.timers.tick(60_000);
  assert.equal(seen('capy', 'remote', { lastAt: 1_000_100 })?.sent, 1_000_200);
  const started = seen('capy', 'remote', { status: 'working', ask: undefined, lastAt: 1_100_000 });
  assert.deepEqual([started?.status, started?.sent], ['working', undefined]);

  // An agent on this computer that answered without being seen at work.
  seen('claude', 'desktop');
  own.sent('claude:t');
  settle();
  const now = Date.now();
  assert.equal(seen('claude', 'desktop', { lastAt: now })?.status, 'working');
  t.mock.timers.tick(21_000);
  const answered = seen('claude', 'desktop', { status: 'done', ask: undefined, lastAt: now });
  assert.deepEqual([answered?.status, answered?.sent], ['done', undefined]);

  // A message that nothing follows is not waited for forever.
  own.sent('claude:t');
  settle();
  assert.equal(own.session('claude:t')?.status, 'working');
  t.mock.timers.tick(5 * 60_000 + 1000);
  settle();
  assert.deepEqual([own.session('claude:t')?.status, own.session('claude:t')?.sent], ['done', undefined]);
  ownStore.close();
});

test('a session opened by another one in Claude Desktop shows under it', async () => {
  const OPENED = '44444444-4444-4444-8444-444444444444';
  world.transcript('app', OPENED, [said(1, 'Opened request', { cwd }), answered(2, [text('Done')])]);
  world.inDesktop(OPENED, 'local_opened', 'Opened by another', 'local_abc');
  await until(() => session(`claude:${DESKTOP}`).leads.some(({ key }) => key === `claude:${OPENED}`));
  await until(() => session(`claude:${OPENED}`).title === 'Opened by another');
  assert.deepEqual(session(`claude:${OPENED}`).leads, []);
});
