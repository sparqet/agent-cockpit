import type { ChatItem } from '../../../shared/types.ts';
import { clip, oneLine, redact } from '../../lib/redact.ts';

export interface CapyThread {
  id: string;
  status: string;
  title: string;
  lastActivityAt: number;
  model?: string;
  projectId?: string;
  needsUser: boolean;
  question?: string;
}

const HEAD = /^(jam_\w+)\s+\[(\w+)\]\s+(.*)$/;
const DETAIL = /^\s+last activity (\S+)\s+model (\S+)\s+project (\S+)(.*)$/;
const ASK = /^\s+asks \(([^)]*)\): (.*)$/;
const MESSAGE = /^--- (\w+) · (.*?) · (\S*) · (\S+)$/;
const PROJECT = /^(project_\w+)\s\s(.*?)\s\s(\S.*)?$/;

/** Reads the text answered by the `capy_threads` and `capy_status` tools. */
export function parseThreads(output: string): CapyThread[] {
  const threads: CapyThread[] = [];
  for (const line of output.split('\n')) {
    const head = HEAD.exec(line);
    if (head) {
      const [, id = '', status = '', title = ''] = head;
      threads.push({ id, status, title: oneLine(title, 160), lastActivityAt: 0, needsUser: false });
      continue;
    }
    const thread = threads.at(-1);
    const detail = DETAIL.exec(line);
    if (thread && detail) {
      thread.lastActivityAt = Date.parse(detail[1] ?? '') || 0;
      thread.model = detail[2] === 'None' ? undefined : detail[2];
      thread.projectId = detail[3];
      thread.needsUser = detail[4]?.includes('NEEDS YOU') ?? false;
    }
    const ask = ASK.exec(line);
    if (thread && ask) thread.question = oneLine(ask[2] ?? '', 400);
  }
  return threads;
}

/** Project id -> first repository (owner/name). */
export function parseProjects(output: string): Map<string, string> {
  const repos = new Map<string, string>();
  for (const line of output.split('\n')) {
    const match = PROJECT.exec(line);
    const repo = match?.[3]?.split(',')[0]?.split('@')[0]?.trim();
    if (match?.[1] && repo) repos.set(match[1], repo);
  }
  return repos;
}

/** Reads the text answered by the `capy_read` tool. */
export function parseMessages(output: string): ChatItem[] {
  const items: ChatItem[] = [];
  let current: { source: string; who: string; at: number; id: string; lines: string[] } | undefined;
  const flush = () => {
    if (!current) return;
    const { source, who, at, id } = current;
    const text = redact(current.lines.join('\n').trim());
    if (source === 'tool') {
      const summary = oneLine(text || who, 160);
      items.push({ id, role: 'tool', at, tool: { name: who, summary, input: clip(text, 4000), done: true } });
    } else if (text) {
      items.push({ id, role: source === 'assistant' ? 'agent' : 'user', at, text });
    }
  };
  for (const line of output.split('\n')) {
    const match = MESSAGE.exec(line);
    if (match) {
      flush();
      const [, source = '', who = '', at = '', id = ''] = match;
      current = { source, who, at: Date.parse(at) || 0, id, lines: [] };
    } else {
      current?.lines.push(line);
    }
  }
  flush();
  return items;
}
