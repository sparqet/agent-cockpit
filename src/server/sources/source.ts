import type {
  ChatPage,
  Choice,
  Lead,
  PullRequest,
  Reach,
  Status,
  SubAgent,
  Task,
} from '../../shared/types.ts';

/** What a source knows about a session. */
export interface Observed {
  agent: string;
  id: string;
  title?: string;
  mission?: string;
  topic?: string;
  request?: string;
  briefing?: boolean;
  carded?: boolean;
  cwd?: string;
  /** owner/name, when the source knows the repository without a local folder. */
  repo?: string;
  branch?: string;
  model?: string;
  status: Status;
  headline?: string;
  waiting?: string;
  doing?: string;
  ask?: string;
  replies?: string[];
  choices?: Choice[];
  live: boolean;
  startedAt?: number;
  lastAt: number;
  tasks?: Task[];
  subAgents?: SubAgent[];
  pullRequests?: PullRequest[];
  leads?: Lead[];
  reach: Reach;
  canOpen?: boolean;
  /** Id of a cloud session, which its messages are sent to. */
  cloudId?: string;
  canInterrupt?: boolean;
}

export interface Sink {
  upsert(session: Observed): void;
  remove(key: string): void;
  /** The conversation of a session changed. */
  messages(key: string): void;
}

/** Watches the sessions of one agent, passively: a source never calls a model. */
export interface Source {
  readonly agent: string;
  start(sink: Sink): Promise<void>;
  stop(): void;
  /** Reports every session again: the cockpit now speaks another language. */
  retell(): void;
  messages(id: string, before?: number): Promise<ChatPage | undefined>;
}

export function sessionKey(agent: string, id: string): string {
  return `${agent}:${id}`;
}
