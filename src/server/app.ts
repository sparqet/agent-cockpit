import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import { z } from 'zod';
import { MAX_COLUMNS, MAX_HEIGHT, MIN_HEIGHT, type ServerEvent } from '../shared/types.ts';
import type { Actions } from './actions.ts';
import type { Hub } from './hub.ts';
import { errorText, Refusal } from './lib/errors.ts';
import { asString } from './lib/values.ts';
import { protect } from './security.ts';
import type { Source } from './sources/source.ts';
import type { Terminals } from './terminals.ts';
import { serveWeb } from './web-files.ts';
import { LOCALES, t } from '../shared/texts/index.ts';

const HEARTBEAT = 25_000;
const MAX_MESSAGE = 200_000;

const Key = z.object({ key: z.string() });
const Message = z.object({ text: z.string().max(MAX_MESSAGE) });
const Size = z.object({
  columns: z.number().int().min(1).max(MAX_COLUMNS),
  height: z.number().int().min(MIN_HEIGHT).max(MAX_HEIGHT).optional(),
});
const Marks = z.object({
  pinned: z.boolean().optional(),
  settled: z.boolean().optional(),
  place: z.number().finite().optional(),
  size: Size.nullable().optional(),
  feature: z.string().max(200).nullable().optional(),
  later: z
    .union([z.strictObject({ until: z.number().int().positive() }), z.strictObject({ after: z.string() })])
    .nullable()
    .optional(),
});
const Preparing = Message.extend({ now: z.boolean().default(false) });
const Address = z.object({ address: z.string().max(500) });
const Prepared = z.object({ key: z.string(), id: z.string() });
const Title = z.object({ title: z.string().max(200) });
const Dictation = z.object({ step: z.enum(['listen', 'heard', 'quiet']), key: z.string().optional() });
const Renaming = z.object({ from: z.string(), to: z.string().max(200) });
const Start = z.object({
  agent: z.string(),
  cwd: z.string(),
  prompt: z.string().max(MAX_MESSAGE),
  feature: z.string().max(200).optional(),
});
const Enabled = z.object({ enabled: z.boolean() });
const Language = z.object({ locale: z.enum(LOCALES) });
const Page = z.object({ before: z.coerce.number().int().positive().optional() });
const TerminalInput = z.discriminatedUnion('type', [
  z.object({ type: z.literal('input'), data: z.string() }),
  z.object({
    type: z.literal('resize'),
    columns: z.number().int().min(20).max(400),
    rows: z.number().int().min(5).max(200),
  }),
]);

export interface AppDeps {
  port: number;
  token: string;
  hub: Hub;
  actions: Actions;
  terminals: Terminals;
  sources: Source[];
  version: string;
  webRoot: string;
  /** Ends the program, once the answer has left. */
  quit: () => void;
}

export async function createApp(deps: AppDeps): Promise<FastifyInstance> {
  const { hub, actions, terminals, sources } = deps;
  const app = Fastify({ bodyLimit: 1024 * 1024, forceCloseConnections: true });
  protect(app, deps.token, deps.port);
  await app.register(websocket);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof Refusal) return reply.code(409).send({ error: error.message });
    if (error instanceof z.ZodError) return reply.code(400).send({ error: t.refused.invalid });
    console.error('[cockpit]', error);
    return reply.code(500).send({ error: errorText(error) });
  });

  app.get('/api/version', () => ({ version: deps.version }));

  app.post('/api/quit', async (_request, reply) => {
    await actions.requireNoWork();
    reply.raw.on('finish', deps.quit);
    return { ok: true };
  });

  app.get('/api/events', (_request, reply) => stream(reply, hub));

  app.get('/api/sessions/:key/messages', async (request) => {
    const session = hub.session(Key.parse(request.params).key);
    const source = sources.find((candidate) => candidate.agent === session?.agent);
    if (!session || !source || session.reach === 'cloud') return { items: [] };
    return (await source.messages(session.id, Page.parse(request.query).before)) ?? { items: [] };
  });

  app.patch('/api/sessions/:key', (request) => {
    actions.mark(Key.parse(request.params).key, Marks.parse(request.body));
    return { ok: true };
  });

  app.put('/api/sessions/:key/title', async (request) => {
    await actions.rename(Key.parse(request.params).key, Title.parse(request.body).title);
    return { ok: true };
  });

  app.put('/api/sessions/:key/cloud', (request) => {
    actions.linkCloud(Key.parse(request.params).key, Address.parse(request.body).address);
    return { ok: true };
  });

  app.put('/api/features', (request) => {
    const { from, to } = Renaming.parse(request.body);
    actions.renameFeature(from, to);
    return { ok: true };
  });

  app.post('/api/dictation', async (request) => {
    const { step, key } = Dictation.parse(request.body);
    if (step === 'listen') await actions.listen(key ?? '');
    else if (step === 'quiet') await actions.stopListening();
    return { text: step === 'heard' ? await actions.heard() : '' };
  });

  app.post('/api/sessions/:key/send', async (request) => ({
    key: await actions.send(Key.parse(request.params).key, Message.parse(request.body).text),
  }));

  app.post('/api/sessions/:key/queue', (request) => {
    const { text, now } = Preparing.parse(request.body);
    actions.waits.add(Key.parse(request.params).key, text, now);
    return { ok: true };
  });

  app.post('/api/sessions/:key/queue/:id', async (request) => {
    const { key, id } = Prepared.parse(request.params);
    await actions.waits.sendNow(key, id);
    return { key };
  });

  app.delete('/api/sessions/:key/queue/:id', (request) => {
    const { key, id } = Prepared.parse(request.params);
    actions.waits.drop(key, id);
    return { ok: true };
  });

  app.post('/api/sessions/:key/:action', async (request, reply) => {
    const { key } = Key.parse(request.params);
    switch (asString((request.params as { action?: string }).action)) {
      case 'resume':
        return { key: await actions.resume(key) };
      case 'interrupt':
        await actions.interrupt(key);
        return { key };
      case 'stop':
        actions.stop(key);
        return { key };
      case 'share':
        await actions.share(key);
        return { key };
      case 'open':
        await actions.open(key);
        return { key };
      default:
        return reply.code(404).send({ error: t.refused.unknownAction });
    }
  });

  app.post('/api/agents', async (request) => {
    const { agent, cwd, prompt, feature } = Start.parse(request.body);
    return { key: await actions.start(agent, cwd, prompt, feature) };
  });

  app.post('/api/agents/refresh', async () => {
    await actions.refreshAgents();
    return { ok: true };
  });

  app.post('/api/agents/:key/sign-in', (request) => ({
    key: actions.signIn(Key.parse(request.params).key),
  }));

  app.put('/api/notifications', (request) => {
    actions.setNotifications(Enabled.parse(request.body).enabled);
    return { ok: true };
  });

  app.put('/api/language', (request) => {
    actions.setLocale(Language.parse(request.body).locale);
    return { ok: true };
  });

  app.put('/api/sharing', (request) => {
    actions.setSharing(Enabled.parse(request.body).enabled);
    return { ok: true };
  });

  app.put('/api/suggestions', async (request) => {
    await actions.setSuggestions(Enabled.parse(request.body).enabled);
    return { ok: true };
  });

  app.put('/api/standing', async (request) => {
    await actions.setStanding(Enabled.parse(request.body).enabled);
    return { ok: true };
  });

  app.get('/api/terminals/:key', { websocket: true }, (socket, request) => {
    const terminal = terminals.get(Key.parse(request.params).key);
    if (!terminal) {
      socket.close();
      return;
    }
    const leave = terminal.view((data) => socket.send(data));
    socket.on('close', leave);
    socket.on('message', (raw: Buffer) => {
      const message = TerminalInput.safeParse(JSON.parse(raw.toString()));
      if (!message.success) return;
      if (message.data.type === 'input') terminal.write(message.data.data);
      else terminal.resize(message.data.columns, message.data.rows);
    });
  });

  serveWeb(app, deps.webRoot);
  return app;
}

/** Server-sent events: the whole state once, then only what changes. */
function stream(reply: FastifyReply, hub: Hub): void {
  reply.hijack();
  const { raw } = reply;
  raw.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
  const send = (event: ServerEvent) => raw.write(`data: ${JSON.stringify(event)}\n\n`);
  send({ type: 'state', state: hub.state() });
  const leave = hub.listen(send);
  const heartbeat = setInterval(() => raw.write(': \n\n'), HEARTBEAT);
  raw.on('close', () => {
    clearInterval(heartbeat);
    leave();
  });
}
