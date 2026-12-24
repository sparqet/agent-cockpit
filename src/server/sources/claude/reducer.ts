import { basename } from 'node:path';
import type { Task } from '../../../shared/types.ts';
import { oneLine } from '../../lib/redact.ts';
import { asArray, asNumber, asObject, asString, asTime, contentText, type Json } from '../../lib/values.ts';
import { agentSaid, lead, newMission, pushSubAgent, touch, type History } from '../history.ts';

/** Bookkeeping lines, often large, that say nothing about the work. They start with their type. */
const SKIPPED = /^\{"type":"(?!custom-title|pr-link|assistant|user|system)[a-z-]+"/;

/** Tools whose effect is shown elsewhere in the window. */
export const SILENT_TOOLS = new Set([
  'mcp__ccd_turn__update_plan',
  'mcp__ccd_turn__wrap_up',
  'TodoWrite',
  'TaskCreate',
  'TaskUpdate',
  'ToolSearch',
]);

const CAPY_THREAD = /\bjam_\w{26}\b/g;
/** Giving work to a Capy thread, or waiting for it, with its tools or its command; not just reading it. */
const CAPY_TOOL = /__capy_(send|stop)$/;
const CAPY_COMMAND = /\bcapy\S*\s+(send|wait|stop)\b/;
/** What the Capy command prints before sending; it names the thread when the command itself did not. */
const CAPY_RECEIPT = /\bTo: .*\((jam_\w{26}), \w+\), delivery/;

function leadThreads(history: History, id: string, name: string, input: Json): void {
  const command = asString(input.command) ?? '';
  const isCommand = CAPY_COMMAND.test(command);
  const text = CAPY_TOOL.test(name) ? asString(input.thread) : isCommand ? command : '';
  const threads = new Set(text?.match(CAPY_THREAD));
  for (const thread of threads) lead(history, `capy:${thread}`);
  if (isCommand && threads.size === 0) history.unnamedLead = id;
}

/** A few words on what a tool call does, from the fields agents fill in for people. */
export function toolSummary(name: string, input: Json): string {
  const field = [
    'description',
    'file_path',
    'path',
    'command',
    'query',
    'pattern',
    'url',
    'title',
    'text',
  ].find((candidate) => asString(input[candidate]));
  return oneLine(field ? String(input[field]) : name.replace(/^mcp__/, '').replaceAll('__', ' · '), 160);
}

/** What an action means to a person; nothing when only its raw command is known. */
function described(name: string, input: Json): string | undefined {
  const file = asString(input.file_path);
  if (file && name === 'Read') return `Lit ${basename(file)}`;
  if (file) return `Modifie ${basename(file)}`;
  if (name === 'WebSearch') return `Cherche « ${oneLine(String(input.query), 80)} »`;
  const description = asString(input.description);
  return description && oneLine(description, 120);
}

export function isRelevant(line: Buffer): boolean {
  return !SKIPPED.test(line.toString('latin1', 0, 48));
}

/** What Claude Code and Claude Desktop add to the user's messages. */
const INJECTED =
  /<(system-reminder|local-command-[a-z]+|command-[a-z]+|task-notification|side-sessions-event|ci-monitor-event)\b[^>]*>[\s\S]*?<\/\1>/g;

/** Text typed by a person, or undefined for tool results and injected context. */
export function humanText(entry: Json): string | undefined {
  if (entry.isMeta === true || entry.isCompactSummary === true || entry.toolUseResult !== undefined) return;
  const origin = asString(asObject(entry.origin)?.kind);
  if (origin && origin !== 'human') return;
  const text = contentText(asObject(entry.message)?.content)
    .replace(INJECTED, '')
    // Claude Desktop wraps what was pasted; the text itself is the user's message.
    .replace(/^<\/?pasted_content id="\w+">$/gm, '')
    .trim();
  return text === '' || text.startsWith('[Request interrupted') ? undefined : text;
}

function taskStatus(value: unknown): Task['status'] {
  return value === 'completed' || value === 'in_progress' ? value : 'pending';
}

function toTasks(items: unknown[]): Task[] {
  return items.flatMap((item) => {
    const task = asObject(item);
    const title = asString(task?.content) ?? asString(task?.subject);
    return title ? [{ title: oneLine(title, 140), status: taskStatus(task?.status) }] : [];
  });
}

/** Applies an update of the Desktop task list (1-based positions). */
function updatePlan(history: History, input: Json): void {
  if (Array.isArray(input.items)) {
    history.tasks = toTasks(input.items);
    history.taskIds = [];
    return;
  }
  const { tasks } = history;
  for (const position of asArray(input.done)) {
    const task = tasks[Number(position) - 1];
    if (task) task.status = 'completed';
  }
  if (input.advance === true) {
    const current = tasks.find((task) => task.status === 'in_progress');
    if (current) current.status = 'completed';
    const next = tasks.find((task) => task.status === 'pending');
    if (next) next.status = 'in_progress';
  }
  const started = tasks[(asNumber(input.start) ?? 0) - 1];
  if (started) started.status = 'in_progress';
}

/** End of a turn in the desktop app: a summary, a question and the answers proposed for it. */
function wrapUp(history: History, input: Json): void {
  history.proposed = undefined;
  agentSaid(history, asString(input.recap) ?? '');
  history.question = asString(input.ask) && oneLine(String(input.ask), 240);
  history.proposed = asArray(input.actions).flatMap((item) => {
    const action = asObject(item);
    const message = asString(action?.message) ?? asString(action?.label);
    return message ? [message] : [];
  });
}

function toolUse(history: History, id: string, name: string, input: Json): void {
  switch (name) {
    case 'mcp__ccd_turn__update_plan':
      updatePlan(history, input);
      return;
    case 'mcp__ccd_turn__wrap_up':
      wrapUp(history, input);
      return;
    case 'TodoWrite':
      history.tasks = toTasks(asArray(input.todos));
      history.taskIds = [];
      return;
    case 'TaskCreate': {
      if (history.taskIds.length === 0) history.tasks = [];
      history.tasks.push(...toTasks([input]));
      history.taskIds.push(String(history.taskIds.length + 1));
      return;
    }
    case 'TaskUpdate': {
      const index = history.taskIds.indexOf(String(input.taskId));
      const task = history.tasks[index];
      if (task && input.status !== undefined) task.status = taskStatus(input.status);
      return;
    }
    case 'AskUserQuestion': {
      const question = asString(asObject(asArray(input.questions)[0])?.question);
      history.prompt = { id, text: oneLine(question ?? 'Question', 400) };
      return;
    }
    case 'Agent':
    case 'Task':
      pushSubAgent(history, {
        id,
        title: oneLine(asString(input.description) ?? 'Sous-agent', 120),
        status: 'running',
      });
      return;
  }
}

function toolResult(history: History, block: Json, entry: Json): void {
  const id = asString(block.tool_use_id);
  if (!id) return;
  if (history.prompt?.id === id) history.prompt = undefined;
  const thread = history.unnamedLead === id ? CAPY_RECEIPT.exec(contentText(block.content))?.[1] : undefined;
  if (thread) lead(history, `capy:${thread}`);
  const agent = history.subAgents.find((candidate) => candidate.id === id);
  const launched = asString(asObject(entry.toolUseResult)?.status) === 'async_launched';
  if (agent && !launched) agent.status = block.is_error === true ? 'error' : 'done';
}

/** Marks background sub-agents as finished when their notification arrives. */
function taskNotification(history: History, text: string): void {
  const id = /<tool-use-id>([^<]+)<\/tool-use-id>/.exec(text)?.[1];
  const agent = history.subAgents.find((candidate) => candidate.id === id);
  if (agent) agent.status = /<status>(failed|killed)/.test(text) ? 'error' : 'done';
}

function assistant(history: History, entry: Json): void {
  const message = asObject(entry.message) ?? {};
  if (entry.isApiErrorMessage === true || entry.error !== undefined) {
    history.error = oneLine(contentText(message.content) || String(entry.error), 300);
    history.turn = 'user';
    return;
  }
  history.error = undefined;
  history.model = asString(message.model) ?? history.model;
  history.turn = message.stop_reason === 'end_turn' ? 'user' : 'agent';
  for (const item of asArray(message.content)) {
    const block = asObject(item);
    if (block?.type === 'text') agentSaid(history, asString(block.text) ?? '');
    if (block?.type !== 'tool_use') continue;
    const input = asObject(block.input) ?? {};
    const name = String(block.name);
    if (!name.endsWith('__wrap_up')) history.proposed = undefined;
    history.doing = described(name, input) ?? history.doing;
    leadThreads(history, String(block.id), name, input);
    toolUse(history, String(block.id), name, input);
  }
}

function user(history: History, entry: Json): void {
  history.promptId = asString(entry.promptId) ?? history.promptId;
  const content = asObject(entry.message)?.content;
  for (const item of asArray(content)) {
    const block = asObject(item);
    if (block?.type === 'tool_result') toolResult(history, block, entry);
  }
  const raw = contentText(content);
  if (raw.includes('<task-notification>')) taskNotification(history, raw);
  history.turn = raw.startsWith('[Request interrupted') ? 'user' : 'agent';
  const text = humanText(entry);
  if (text) newMission(history, text);
}

/** Folds one line of a Claude Code transcript into the summary of its session. */
export function reduceClaude(history: History, entry: Json): void {
  if (entry.type === 'custom-title') {
    history.title = asString(entry.customTitle) ?? history.title;
    return;
  }
  if (entry.type === 'pr-link') {
    const [number, repo, url] = [
      asNumber(entry.prNumber),
      asString(entry.prRepository),
      asString(entry.prUrl),
    ];
    if (number && repo && url && !history.pullRequests.some((known) => known.url === url)) {
      history.pullRequests.push({ number, repo, url });
    }
    return;
  }
  const at = asTime(entry.timestamp);
  if (at === undefined || entry.isSidechain === true) return;
  if (entry.type !== 'assistant' && entry.type !== 'user') return;
  history.cwd = asString(entry.cwd) ?? history.cwd;
  history.branch = asString(entry.gitBranch) ?? history.branch;
  if (typeof entry.entrypoint === 'string') history.headless = entry.entrypoint.startsWith('sdk');
  touch(history, at);
  if (entry.type === 'assistant') assistant(history, entry);
  else user(history, entry);
}
