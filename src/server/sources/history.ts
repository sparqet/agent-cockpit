import type { FeedItem, PullRequest, SubAgent, Task } from '../../shared/types.ts';
import { oneLine, plain } from '../lib/redact.ts';

/** Summary of a conversation file, built line by line and stored between two runs. */
export interface History {
  id: string;
  /** Run by a script rather than by a person. */
  headless?: boolean;
  cwd?: string;
  branch?: string;
  title?: string;
  mission?: string;
  model?: string;
  startedAt?: number;
  lastAt: number;
  /** Who acts next, judging from the last line. */
  turn: 'agent' | 'user';
  error?: string;
  question?: { id: string; text: string };
  tasks: Task[];
  /** Ids given to `tasks` by agents that update them one by one. */
  taskIds: string[];
  feed: FeedItem[];
  subAgents: SubAgent[];
  pullRequests: PullRequest[];
}

const MAX_FEED = 8;
const MAX_SUB_AGENTS = 40;

export function emptyHistory(id: string): History {
  return {
    id,
    lastAt: 0,
    turn: 'user',
    tasks: [],
    taskIds: [],
    feed: [],
    subAgents: [],
    pullRequests: [],
  };
}

export function touch(history: History, at: number): void {
  history.startedAt ??= at;
  history.lastAt = Math.max(history.lastAt, at);
}

export function pushFeed(history: History, role: FeedItem['role'], text: string, at: number): void {
  const line = oneLine(role === 'agent' ? plain(text) : text, 320);
  if (line === '') return;
  history.feed.push({ role, text: line, at });
  if (history.feed.length > MAX_FEED) history.feed.shift();
}

export function pushSubAgent(history: History, agent: SubAgent): void {
  history.subAgents.push(agent);
  if (history.subAgents.length > MAX_SUB_AGENTS) history.subAgents.shift();
}

/** Starts a new request: a finished plan belongs to the previous one. */
export function newMission(history: History, text: string, at: number): void {
  history.mission = oneLine(text, 280);
  history.question = undefined;
  history.error = undefined;
  if (history.tasks.every((task) => task.status === 'completed')) {
    history.tasks = [];
    history.taskIds = [];
  }
  pushFeed(history, 'user', text, at);
}
