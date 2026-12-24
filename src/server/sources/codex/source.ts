import type { ChatItem, ChatPage } from '../../../shared/types.ts';
import { parseLines, readTail } from '../../lib/jsonl.ts';
import { clip, oneLine, redact } from '../../lib/redact.ts';
import { asArray, asObject, asString, asTime, contentText, type Json } from '../../lib/values.ts';
import type { Store } from '../../store.ts';
import { HistoryIndex } from '../history-index.ts';
import { agentSaid, hasUnfinished, newMission, touch, type History } from '../history.ts';
import { suggestReplies } from '../replies.ts';
import { sessionKey, type Observed, type Sink, type Source } from '../source.ts';

const AGENT = 'codex';
const ROLLOUT = /rollout-[\dT-]+-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;
const PAGE_BYTES = 3 * 1024 * 1024;
const MAX_OUTPUT = 6000;

/** What the user typed, without the context blocks Codex adds as user messages. */
function typed(content: unknown): string | undefined {
  const text = contentText(content).trim();
  return text === '' || /^(<[a-z_]+>|# (AGENTS|Context)|## My request)/i.test(text) ? undefined : text;
}

function callInput(payload: Json): string {
  const raw = asString(payload.arguments) ?? asString(payload.input) ?? '';
  try {
    const parsed = asObject(JSON.parse(raw));
    const command = parsed?.cmd ?? parsed?.command;
    if (Array.isArray(command)) return command.join(' ');
    if (typeof command === 'string') return command;
  } catch {
    // Some tools take free text rather than JSON.
  }
  return raw;
}

function plan(history: History, payload: Json): void {
  try {
    const items = asArray(asObject(JSON.parse(String(payload.arguments)))?.plan);
    history.tasks = items.flatMap((item) => {
      const step = asObject(item);
      const title = asString(step?.step);
      const status = step?.status === 'completed' || step?.status === 'in_progress' ? step.status : 'pending';
      return title ? [{ title: oneLine(title, 140), status }] : [];
    });
  } catch {
    // An unreadable plan leaves the previous one in place.
  }
}

export function reduceCodex(history: History, entry: Json): void {
  const payload = asObject(entry.payload);
  const at = asTime(entry.timestamp);
  if (!payload || at === undefined) return;
  touch(history, at);
  if (entry.type === 'session_meta') {
    history.cwd = asString(payload.cwd) ?? history.cwd;
    history.branch = asString(asObject(payload.git)?.branch) ?? history.branch;
  } else if (entry.type === 'turn_context') {
    history.cwd = asString(payload.cwd) ?? history.cwd;
    history.model = asString(payload.model) ?? history.model;
  } else if (entry.type === 'event_msg') {
    event(history, payload);
  } else if (entry.type === 'response_item' && payload.type === 'message') {
    const text = payload.role === 'user' ? typed(payload.content) : contentText(payload.content);
    if (!text || (payload.role !== 'user' && payload.role !== 'assistant')) return;
    if (payload.role === 'user') newMission(history, text);
    else agentSaid(history, text);
  } else if (entry.type === 'response_item' && payload.name === 'update_plan') {
    plan(history, payload);
  }
}

function event(history: History, payload: Json): void {
  if (payload.type === 'task_started') {
    history.turn = 'agent';
    history.error = undefined;
  } else if (payload.type === 'task_complete' || payload.type === 'turn_aborted') {
    history.turn = 'user';
  } else if (payload.type === 'error') {
    history.error = oneLine(asString(payload.message) ?? 'Erreur', 300);
    history.turn = 'user';
  }
}

export function toCodexChat(entries: Json[]): ChatItem[] {
  const items: ChatItem[] = [];
  const calls = new Map<string, ChatItem>();
  entries.forEach((entry, index) => {
    const payload = asObject(entry.payload);
    if (entry.type !== 'response_item' || !payload) return;
    const at = asTime(entry.timestamp);
    const id = asString(payload.id) ?? `${at ?? 0}.${index}`;
    if (payload.type === 'message' && (payload.role === 'user' || payload.role === 'assistant')) {
      const text = payload.role === 'user' ? typed(payload.content) : contentText(payload.content);
      if (text) items.push({ id, role: payload.role === 'user' ? 'user' : 'agent', at, text: redact(text) });
    } else if (/_call$/.test(String(payload.type))) {
      const input = redact(callInput(payload));
      const name = asString(payload.name) ?? String(payload.type);
      const tool = {
        name,
        summary: oneLine(input || name, 160),
        input: clip(input, MAX_OUTPUT),
        done: false,
      };
      const item: ChatItem = { id, role: 'tool', at, tool };
      calls.set(String(payload.call_id), item);
      items.push(item);
    } else if (/_call_output$/.test(String(payload.type))) {
      const call = calls.get(String(payload.call_id));
      if (!call?.tool) return;
      call.tool.done = true;
      call.tool.output = clip(redact(contentText(payload.output)), MAX_OUTPUT);
    }
  });
  return items;
}

/** A turn without news for this long was cut short: Codex leaves no trace of a closed window. */
const STALE = 10 * 60_000;

export function observeCodex(history: History, now = Date.now()): Observed | undefined {
  if (!history.mission) return undefined;
  const working = history.turn === 'agent' && now - history.lastAt < STALE;
  const cut = history.turn === 'agent' && !working;
  const status = history.error ? 'error' : working ? 'working' : cut ? 'idle' : 'done';
  return {
    agent: AGENT,
    id: history.id,
    mission: history.mission,
    cwd: history.cwd,
    branch: history.branch,
    model: history.model,
    status,
    headline: history.error ?? (working ? undefined : history.question) ?? history.said,
    replies: suggestReplies({
      status,
      question: history.question,
      unfinished: cut || hasUnfinished(history.tasks),
    }),
    live: working,
    startedAt: history.startedAt,
    lastAt: history.lastAt,
    tasks: history.tasks,
    reach: working ? 'none' : 'resume',
  };
}

/** Codex conversations stored on this machine, from the CLI, the app or an editor. */
export class CodexSource implements Source {
  readonly agent = AGENT;
  readonly #index: HistoryIndex;
  #sink?: Sink;

  constructor(codexDir: string, store: Store) {
    this.#index = new HistoryIndex(
      {
        agent: AGENT,
        root: `${codexDir}/sessions`,
        idOf: (path) => ROLLOUT.exec(path)?.[1],
        isRelevant: () => true,
        reduce: reduceCodex,
      },
      store,
      (history) => {
        const session = observeCodex(history);
        if (session) this.#sink?.upsert(session);
        this.#sink?.messages(sessionKey(AGENT, history.id));
      },
    );
  }

  async start(sink: Sink): Promise<void> {
    this.#sink = sink;
    await this.#index.start();
  }

  stop(): void {
    this.#index.stop();
  }

  async messages(id: string, before?: number): Promise<ChatPage | undefined> {
    const path = this.#index.pathOf(id);
    if (!path) return undefined;
    const { lines, start } = await readTail(path, PAGE_BYTES, before);
    const items = toCodexChat(parseLines(lines));
    return { items, before: start > 0 ? start : undefined };
  }
}
