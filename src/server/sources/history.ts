import type { Choice, Lead, PullRequest, SubAgent, Task } from '../../shared/types.ts';
import { closingQuestion, headline, oneLine } from '../lib/redact.ts';

/** Where the work stands, as the agent wrote it for the wall. */
export interface Standing {
  topic?: string;
  state?: string;
  /** What is under way elsewhere, or awaited from someone. */
  waiting?: string;
  /** What the user has to do. */
  todo?: string;
}

/** Summary of a conversation file, built line by line and stored between two runs. */
export interface History {
  id: string;
  /** Run by a script rather than by a person. */
  headless?: boolean;
  cwd?: string;
  branch?: string;
  title?: string;
  /** Id Claude Code gives to the request under way; suggestions refer to it. */
  promptId?: string;
  /** Last request of the user. */
  mission?: string;
  /** Last one long enough to tell what it is about. */
  request?: string;
  model?: string;
  startedAt?: number;
  lastAt: number;
  /** Who acts next, judging from the last line. */
  turn: 'agent' | 'user';
  error?: string;
  /** Question that blocks the agent until it is answered. */
  prompt?: { id: string; text: string };
  /** Last thing the agent said, in one sentence. */
  said?: string;
  /** Whether the request under way is the cockpit's, for a card. */
  briefing?: boolean;
  /** Its last card, for the request under way. */
  standing?: Standing;
  /** Subject of the whole work, which stays from one request to the next. */
  topic?: string;
  /** What it announced it would do for the request under way. */
  plan?: string;
  /** Last action it described. */
  doing?: string;
  /** Question its last message ends with. */
  question?: string;
  /** Answers it proposed; set, even empty, once it has summed up its turn. */
  proposed?: Choice[];
  /** Id of the agent's last message, until someone writes after it. */
  answerId?: string;
  tasks: Task[];
  /** Ids given to `tasks` by agents that update them one by one. */
  taskIds: string[];
  subAgents: SubAgent[];
  pullRequests: PullRequest[];
  leads: Lead[];
  /** Call that gave work to a thread only its result names. */
  unnamedLead?: string;
}

const MAX_SUB_AGENTS = 40;
/** « Yes, go on » says nothing of the work. */
const TELLING = 25;

export function emptyHistory(id: string): History {
  return {
    id,
    lastAt: 0,
    turn: 'user',
    tasks: [],
    taskIds: [],
    subAgents: [],
    pullRequests: [],
    leads: [],
  };
}

export function touch(history: History, at: number): void {
  history.startedAt ??= at;
  history.lastAt = Math.max(history.lastAt, at);
}

export function agentSaid(history: History, text: string): void {
  // The summary of a turn says it better than the full answer written after it.
  if (text.trim() === '' || history.proposed) return;
  history.said = headline(text);
  history.question = closingQuestion(text);
}

export function lead(history: History, key: string): void {
  history.leads = [...history.leads.filter((known) => known.key !== key), { key, at: history.lastAt }];
}

export function pushSubAgent(history: History, agent: SubAgent): void {
  history.subAgents.push(agent);
  if (history.subAgents.length > MAX_SUB_AGENTS) history.subAgents.shift();
}

/** Starts a new request: what was said and proposed before belongs to the previous one. */
export function newMission(history: History, text: string): void {
  history.mission = oneLine(text, 280);
  if (history.mission.length >= TELLING) history.request = history.mission;
  history.prompt = undefined;
  history.error = undefined;
  history.said = undefined;
  history.standing = undefined;
  history.plan = undefined;
  history.doing = undefined;
  history.question = undefined;
  history.proposed = undefined;
  if (history.tasks.every((task) => task.status === 'completed')) {
    history.tasks = [];
    history.taskIds = [];
  }
}
