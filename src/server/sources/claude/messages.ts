import type { ChatItem, ChatPage } from '../../../shared/types.ts';
import { parseLines, readTail } from '../../lib/jsonl.ts';
import { clip, oneLine, redact } from '../../lib/redact.ts';
import { asArray, asObject, asString, asTime, contentText, type Json } from '../../lib/values.ts';
import { isCardRequest } from '../../../shared/requests.ts';
import { isRelevant } from './reducer.ts';
import { readStanding } from '../standing.ts';
import { SILENT_TOOLS, toolName, toolSummary } from './tools.ts';
import { userMessage } from './user-message.ts';
import { t } from '../../../shared/texts/index.ts';

const PAGE_BYTES = 3 * 1024 * 1024;
const MIN_ITEMS = 12;
const MAX_OUTPUT = 6000;

function toolInput(input: Json): string {
  const command = asString(input.command);
  return clip(redact(command ?? JSON.stringify(input, null, 2)), MAX_OUTPUT);
}

/** Tools the agent uses to speak: their input is shown as a message. */
const SPOKEN: Record<string, (input: Json) => string> = {
  ExitPlanMode: (input) => redact(asString(input.plan) ?? t.sessions.planProposed),
  AskUserQuestion: (input) =>
    asArray(input.questions)
      .map((item) => {
        const question = asObject(item);
        const options = asArray(question?.options).map((option) => {
          const { label, description } = asObject(option) ?? {};
          return `- ${t.sessions.option(String(label), String(description ?? ''))}`;
        });
        return redact([asString(question?.question) ?? '', '', ...options].join('\n'));
      })
      .join('\n\n'),
};

/** What the user chose, which only the result of the question tells. */
function answersTo(question: Json, entry: Json, id: string, at?: number): ChatItem[] {
  const answers = asObject(asObject(entry.toolUseResult)?.answers);
  const chosen = asArray(question.questions).flatMap((item) => {
    const answer = answers?.[asString(asObject(item)?.question) ?? ''];
    return answer === undefined ? [] : [Array.isArray(answer) ? answer.join(', ') : String(answer)];
  });
  return chosen.length > 0
    ? [{ id: `${id}.answer`, role: 'user', at, text: redact(chosen.join('\n\n')) }]
    : [];
}

function fromUser(entry: Json, id: string, at?: number): ChatItem[] {
  const message = entry.type === 'user' || entry.type === 'attachment' ? userMessage(entry) : undefined;
  if (!message) return [];
  const { text, images, commands } = message;
  const ran = commands.map(({ input, output }, index): ChatItem => {
    const shown = { input: clip(redact(input), MAX_OUTPUT), output: clip(redact(output), MAX_OUTPUT) };
    return {
      id: `${id}.command${index}`,
      role: 'tool',
      at,
      tool: { name: t.sessions.ranByYou, summary: `$ ${oneLine(input, 160)}`, ...shown, done: true },
    };
  });
  const said = text || images > 0;
  return said ? [...ran, { id, role: 'user', at, text: redact(text), images: images || undefined }] : ran;
}

/** Turns transcript lines into the conversation shown to the user. */
/** What the cockpit asked for its wall is not something the user said. */
function ownRequest(item: ChatItem): ChatItem {
  if (item.role !== 'user' || !isCardRequest(item.text ?? '')) return item;
  return { ...item, role: 'notice', text: t.sessions.summaryAsked };
}

export function toChat(entries: Json[]): ChatItem[] {
  const items: ChatItem[] = [];
  const tools = new Map<string, ChatItem>();
  const questions = new Map<string, Json>();
  for (const entry of entries) {
    if (entry.isSidechain === true) continue;
    const at = asTime(entry.timestamp);
    const id = asString(entry.uuid) ?? String(items.length);
    const content = asObject(entry.message)?.content;
    if (entry.type === 'system' && entry.subtype === 'compact_boundary') {
      items.push({ id, role: 'notice', at, text: t.sessions.compacted });
    }
    if (entry.type === 'user') {
      for (const item of asArray(content)) {
        const block = asObject(item);
        const question = questions.get(String(block?.tool_use_id));
        if (question) items.push(...answersTo(question, entry, id, at));
        const call = block?.type === 'tool_result' ? tools.get(String(block.tool_use_id)) : undefined;
        if (!block || !call?.tool) continue;
        call.tool.done = true;
        call.tool.failed = block.is_error === true;
        call.tool.output = clip(redact(contentText(block.content)), MAX_OUTPUT);
      }
    }
    items.push(...fromUser(entry, id, at).map(ownRequest));
    if (entry.type === 'assistant') {
      asArray(content).forEach((item, index) => {
        const block = asObject(item);
        if (block?.type === 'text' && asString(block.text)) {
          const role = entry.isApiErrorMessage === true ? 'notice' : 'agent';
          // The card is for the wall; the conversation keeps what was said.
          const text = readStanding(redact(String(block.text))).rest.trim();
          if (text) items.push({ id: `${id}.${index}`, role, at, text });
        } else if (block?.type === 'tool_use' && SPOKEN[String(block.name)]) {
          const input = asObject(block.input) ?? {};
          items.push({ id: `${id}.${index}`, role: 'agent', at, text: SPOKEN[String(block.name)]?.(input) });
          if (block.name === 'AskUserQuestion') questions.set(String(block.id), input);
        } else if (block?.type === 'tool_use' && !SILENT_TOOLS.has(String(block.name))) {
          const name = String(block.name);
          const input = asObject(block.input) ?? {};
          const call: ChatItem = {
            id: `${id}.${index}`,
            role: 'tool',
            at,
            tool: {
              name: toolName(name),
              summary: toolSummary(name, input),
              input: toolInput(input),
              done: false,
            },
          };
          tools.set(String(block.id), call);
          items.push(call);
        }
      });
    }
  }
  return items;
}

/** Reads the end of a transcript, going further back when it holds little conversation. */
export async function readChat(path: string, before?: number): Promise<ChatPage> {
  for (let bytes = PAGE_BYTES; ; bytes *= 4) {
    const { lines, start } = await readTail(path, bytes, before);
    const items = toChat(parseLines(lines.filter(isRelevant)));
    if (items.length >= MIN_ITEMS || start === 0 || bytes > 16 * PAGE_BYTES) {
      return { items, before: start > 0 ? start : undefined };
    }
  }
}
