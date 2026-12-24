import type { ChatItem, SubAgent } from '../../../shared/types.ts';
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
const PROJECT = /^(project_\w+)\s\s(.*?)(?:\s\s(\S.*))?$/;
const SUBAGENT = /^\s+subagent (\S+) \[(\w+)\] (.*)$/;
const SUBAGENT_STATUSES: Record<string, SubAgent['status']> = {
  working: 'running',
  waiting: 'running',
  failed: 'error',
};

export interface CapyProject {
  id: string;
  name: string;
  /** First repository, as owner/name. */
  repo?: string;
}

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

/** Reads the text answered by the `capy_projects` tool. */
export function parseProjects(output: string): CapyProject[] {
  return output.split('\n').flatMap((line) => {
    const [, id, name = '', repos] = PROJECT.exec(line) ?? [];
    const repo = repos?.split(',')[0]?.split('@')[0]?.trim();
    return id ? [{ id, name: name.trim() || id, repo: repo || undefined }] : [];
  });
}

/** Reads the agents a thread gave work to, in the text answered by the `capy_status` tool. */
export function parseSubAgents(output: string): SubAgent[] {
  return output.split('\n').flatMap((line) => {
    const [, id, status = '', title = ''] = SUBAGENT.exec(line) ?? [];
    return id ? [{ id, title: oneLine(title, 160), status: SUBAGENT_STATUSES[status] ?? 'done' }] : [];
  });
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
