import type { ChatItem, ChatPage } from '../../../shared/types.ts';
import { parseLines, readTail } from '../../lib/jsonl.ts';
import { clip, redact } from '../../lib/redact.ts';
import { asArray, asObject, asString, asTime, contentText, type Json } from '../../lib/values.ts';
import { humanText, isRelevant, SILENT_TOOLS, toolSummary } from './reducer.ts';

const PAGE_BYTES = 3 * 1024 * 1024;
const MIN_ITEMS = 12;
const MAX_OUTPUT = 6000;

function toolInput(input: Json): string {
  const command = asString(input.command);
  return clip(redact(command ?? JSON.stringify(input, null, 2)), MAX_OUTPUT);
}

/** Turns transcript lines into the conversation shown to the user. */
export function toChat(entries: Json[]): ChatItem[] {
  const items: ChatItem[] = [];
  const tools = new Map<string, ChatItem>();
  for (const entry of entries) {
    if (entry.isSidechain === true) continue;
    const at = asTime(entry.timestamp);
    const id = asString(entry.uuid) ?? String(items.length);
    const content = asObject(entry.message)?.content;
    if (entry.type === 'system' && entry.subtype === 'compact_boundary') {
      items.push({ id, role: 'notice', at, text: 'Contexte compacté' });
    }
    if (entry.type === 'user') {
      for (const item of asArray(content)) {
        const block = asObject(item);
        const call = block?.type === 'tool_result' ? tools.get(String(block.tool_use_id)) : undefined;
        if (!block || !call?.tool) continue;
        call.tool.done = true;
        call.tool.failed = block.is_error === true;
        call.tool.output = clip(redact(contentText(block.content)), MAX_OUTPUT);
      }
      const text = humanText(entry);
      if (text) items.push({ id, role: 'user', at, text: redact(text) });
    }
    if (entry.type === 'assistant') {
      asArray(content).forEach((item, index) => {
        const block = asObject(item);
        if (block?.type === 'text' && asString(block.text)) {
          const role = entry.isApiErrorMessage === true ? 'notice' : 'agent';
          items.push({ id: `${id}.${index}`, role, at, text: redact(String(block.text)) });
        } else if (block?.type === 'tool_use' && !SILENT_TOOLS.has(String(block.name))) {
          const name = String(block.name);
          const input = asObject(block.input) ?? {};
          const call: ChatItem = {
            id: `${id}.${index}`,
            role: 'tool',
            at,
            tool: { name, summary: toolSummary(name, input), input: toolInput(input), done: false },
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
