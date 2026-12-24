import { asArray, asObject, asString, contentText, type Json } from '../../lib/values.ts';

/** What Claude Code and Claude Desktop add to the user's messages. */
const INJECTED =
  /<(system-reminder|local-command-[a-z]+|command-[a-z]+|task-notification|side-sessions-event|ci-monitor-event|artifact-view-context)\b[^>]*>[\s\S]*?<\/\1>/g;
/** Claude Desktop wraps what was pasted, and says where it keeps an image. */
const WRAPPING = /^<\/?pasted_content id="\w+">$|\[Image: source: [^\]]*\]/gm;
const COMMAND =
  /<bash-input>([\s\S]*?)<\/bash-input>(?:\s*<bash-stdout>([\s\S]*?)<\/bash-stdout>)?(?:\s*<bash-stderr>([\s\S]*?)<\/bash-stderr>)?/g;
const COMMAND_OUTPUT = /<bash-(stdout|stderr)>[\s\S]*?<\/bash-\1>/g;

export interface UserMessage {
  text: string;
  images: number;
  /** Commands the user ran in the terminal of the session, handed over to the agent. */
  commands: { input: string; output: string }[];
}

/** What a person wrote, or undefined for tool results and injected context. */
export function userMessage(entry: Json): UserMessage | undefined {
  const content = contentOf(entry);
  if (content === undefined) return undefined;
  const raw = contentText(content).replace(INJECTED, '');
  const commands = [...raw.matchAll(COMMAND)].map(([, input, output, errors]) => ({
    input: decoded(input),
    output: [decoded(output), decoded(errors)].filter(Boolean).join('\n'),
  }));
  const text = raw.replace(COMMAND, '').replace(COMMAND_OUTPUT, '').replace(WRAPPING, '').trim();
  if (text.startsWith('[Request interrupted')) return undefined;
  const images = asArray(content).filter((block) => asObject(block)?.type === 'image').length;
  return text || images > 0 || commands.length > 0 ? { text, images, commands } : undefined;
}

/** A message sent while the agent works is kept apart from the others, as something attached to its turn. */
function contentOf(entry: Json): unknown {
  const queued = entry.type === 'attachment' ? asObject(entry.attachment) : undefined;
  if (entry.type === 'attachment' && (queued?.type !== 'queued_command' || queued.commandMode !== 'prompt')) {
    return undefined;
  }
  const source = queued ?? entry;
  if (source.isMeta === true || entry.isCompactSummary === true || entry.toolUseResult !== undefined) return;
  const origin = asString(asObject(source.origin)?.kind);
  if (origin && origin !== 'human') return undefined;
  return queued ? queued.prompt : asObject(entry.message)?.content;
}

function decoded(text = ''): string {
  return text.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&').trim();
}
