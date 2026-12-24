import type { Locale } from './texts/index.ts';

/** Vocabulary shared by the server and the interface; nothing here is specific to one agent. */

export type Status = 'working' | 'attention' | 'error' | 'done' | 'idle' | 'unknown';

export interface Task {
  title: string;
  status: 'pending' | 'in_progress' | 'completed';
}

export interface SubAgent {
  id: string;
  title: string;
  status: 'running' | 'done' | 'error';
}

export interface PullRequest {
  number: number;
  repo: string;
  url: string;
  state?: string;
}

/** An answer the agent prepared: what its button says, and the message it sends. */
export interface Choice {
  label: string;
  message: string;
}

/** A message the user prepared for when the agent has finished. */
export interface Queued {
  id: string;
  text: string;
  /** Set while it leaves. */
  left?: boolean;
  /** Why it did not leave: it stays until the user decides. */
  refused?: string;
}

/** When a session the user put off comes back: at a time, or once another session has finished. */
export interface Later {
  until?: number;
  after?: string;
}

export interface Lead {
  key: string;
  at: number;
}

/**
 * How a message reaches a session.
 *
 * - direct: typed into the agent running in the cockpit
 * - resume: nobody holds the session, so the cockpit resumes it
 * - desktop: typed into Claude Desktop, which knows the session
 * - remote: sent through the agent's own service
 * - terminal: only by typing in the agent's terminal
 * - cloud: through Claude's servers, once the user gave its address; nothing of it can be read
 * - none: not from here
 */
export type Reach = 'direct' | 'resume' | 'desktop' | 'remote' | 'cloud' | 'terminal' | 'none';

export interface Session {
  key: string;
  agent: string;
  id: string;
  title: string;
  mission?: string;
  /** What the whole work is for, in the words of the agent. */
  topic?: string;
  /** Last request of the user that tells what it is about. */
  request?: string;
  /** Whether where it stands comes from the card it wrote, not from the start of its answer. */
  carded?: boolean;
  /** Whether it is writing its card, at the cockpit's request. */
  briefing?: boolean;
  project: string;
  cwd?: string;
  branch?: string;
  model?: string;
  status: Status;
  /** Where it stands, written by the agent or its application. */
  headline?: string;
  /** What is under way elsewhere or awaited from someone, in its own words. */
  waiting?: string;
  /** Action under way. */
  doing?: string;
  /** What it expects from the user. */
  ask?: string;
  /** Next messages it suggests, to be reviewed before they are sent. */
  replies: string[];
  /** Buttons it offers to answer its question. */
  choices: Choice[];
  /** Whether a process holds the session right now. */
  live: boolean;
  startedAt?: number;
  lastAt: number;
  tasks: Task[];
  subAgents: SubAgent[];
  pullRequests: PullRequest[];
  /** Sessions of other agents that this one gives work to, and when it last did. */
  leads: Lead[];
  reach: Reach;
  /** Whether the session can be shown in its own application. */
  canOpen: boolean;
  canInterrupt: boolean;
  terminal?: TerminalInfo;
  pinned: boolean;
  /** Name of the feature the user put it under. */
  feature?: string;
  /** Whether the user declared it finished. An agent that stops running does not decide that. */
  settled: boolean;
  /** Where the user put its window among the others; without it, the latest session comes first. */
  place?: number;
  /** The size the user gave its window; without it, the window is as tall as what it shows. */
  size?: Size;
  /** When a message left the cockpit for it, as long as its agent has not shown that it took it up. */
  sent?: number;
  /** Messages that leave by themselves, one after the other, each time the agent has finished. */
  queue: Queued[];
  /** Id of a cloud session, once the user gave it: Claude lists those sessions without it. */
  cloudId?: string;
  /** Set while the user has put it off. */
  later?: Later;
  /** When it came back after it was put off. */
  back?: number;
}

/** The sizes a window can take on the wall. */
export const MAX_COLUMNS = 6;
export const MIN_HEIGHT = 120;
export const MAX_HEIGHT = 1600;

/** A window's size on the wall: how many columns it spans, and its height in pixels when the user set one. */
export interface Size {
  columns: number;
  height?: number;
}

interface TerminalInfo {
  id: string;
  /** Last lines on screen, sent for agents without a readable history. */
  screen?: string[];
  /** Whether Claude's own applications can write in it too. */
  shared: boolean;
}

export interface Agent {
  id: string;
  name: string;
  installed: boolean;
  signedIn: boolean;
  /** Whether a first message can be given when starting it. */
  takesPrompt: boolean;
  /** Shell command that installs it. */
  install?: string;
  note?: string;
  /** Where it can be started, when it works in projects of its own service and not in a folder. */
  places?: { id: string; name: string }[];
}

/** A group the user made for the sessions that work on the same thing. */
export interface Feature {
  name: string;
  /** Rank of its colour, kept when others come and go. */
  color: number;
}

export interface PlanUsage {
  at: number;
  fiveHour?: number;
  sevenDay?: number;
}

export interface CockpitState {
  /** Version of the server; a page built for another one reloads. */
  version: string;
  /** The commit the cockpit runs, when its folder is a repository: what an update is checked against. */
  commit?: string;
  sessions: Session[];
  agents: Agent[];
  /** The language the cockpit speaks. */
  locale: Locale;
  /** A newer commit of the cockpit exists where it was cloned from: its name, and the command that takes it. */
  update?: { commit: string; command: string };
  /** Agents whose own service does not answer: what the wall shows of them dates from its last answer. */
  unreachable: string[];
  usage?: PlanUsage;
  notifications: boolean;
  /** Whether Claude sessions started elsewhere send the message they suggest. */
  suggestions: boolean;
  /** Whether Claude is asked to say where each session stands. */
  standing: boolean;
  /** Whether the Claude sessions started here can be written in from Claude's applications too. */
  sharing: boolean;
  features: Feature[];
  reading?: { done: number; total: number };
}

export type ServerEvent =
  | { type: 'state'; state: CockpitState }
  | { type: 'sessions'; sessions: Session[]; removed: string[] }
  | { type: 'meta'; meta: Omit<CockpitState, 'sessions'> }
  | { type: 'messages'; key: string };

export interface ChatItem {
  id: string;
  role: 'user' | 'agent' | 'tool' | 'notice';
  at?: number;
  text?: string;
  /** How many images came with it. */
  images?: number;
  tool?: { name: string; summary: string; input?: string; output?: string; failed?: boolean; done: boolean };
}

export interface ChatPage {
  items: ChatItem[];
  /** Pass back as `before` to read older messages. */
  before?: number;
}
