import { watch, type FSWatcher } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { PlanUsage, PullRequest } from '../../../shared/types.ts';
import { oneLine } from '../../lib/redact.ts';
import { coalesce, SerialQueue } from '../../lib/schedule.ts';
import { asArray, asNumber, asObject, asString, type Json } from '../../lib/values.ts';
import { parseClosing, type Closing } from './closing.ts';

export interface DesktopSession {
  /** Id of the Claude Code session behind the Desktop one. */
  id: string;
  /** Id the app itself uses for it, in its links. */
  appId?: string;
  /** The app's id of the session that opened this one, when a session did. */
  openedBy?: string;
  title?: string;
  cwd?: string;
  branch?: string;
  model?: string;
  createdAt?: number;
  lastActivityAt: number;
  archived: boolean;
  error?: string;
  errorAt?: number;
  /** State the app itself wrote at the end of the last turn. */
  summary?: { id: string; category: string; detail: string; action: string };
  /** Question left open at the end of a turn. The app keeps it after the user has answered. */
  closing?: Closing & { after: string };
  pullRequests: PullRequest[];
}

function parsePullRequests(value: unknown): PullRequest[] {
  return asArray(value).flatMap((item) => {
    const pr = asObject(item);
    const [number, repo, url] = [asNumber(pr?.prNumber), asString(pr?.repo), asString(pr?.url)];
    return number && repo && url ? [{ number, repo, url, state: asString(pr?.state)?.toLowerCase() }] : [];
  });
}

/** Reads the fields the cockpit uses; everything else in the file is ignored. */
export function parseDesktopSession(data: Json): DesktopSession | undefined {
  const id = asString(data.cliSessionId);
  if (!id) return undefined;
  const summary = asObject(data.postTurnSummary);
  const category = asString(summary?.status_category);
  const box = asObject(data.answerBox);
  const after = asString(box?.afterUuid);
  const appId = asString(data.sessionId);
  return {
    id,
    appId: appId && /^local_[\w-]+$/.test(appId) ? appId : undefined,
    openedBy: asString(asObject(data.spawnedFrom)?.sessionId),
    title: asString(data.title),
    cwd: asString(data.cwd),
    branch: asString(data.branch),
    model: asString(data.model),
    createdAt: asNumber(data.createdAt),
    lastActivityAt: asNumber(data.lastActivityAt) ?? 0,
    archived: data.isArchived === true,
    error: asString(data.error),
    errorAt: asNumber(data.errorAt),
    summary: category
      ? {
          id: asString(summary?.summarizes_uuid) ?? category,
          category,
          detail: oneLine(asString(summary?.status_detail) ?? '', 300),
          action: oneLine(asString(summary?.needs_action) ?? '', 300),
        }
      : undefined,
    closing: box && after ? { ...parseClosing(box), after } : undefined,
    pullRequests: parsePullRequests(data.prs),
  };
}

/** Latest sample of the usage meters the app records for the account in use. */
export function parsePlanUsage(data: Json, account?: string): PlanUsage | undefined {
  let latest: PlanUsage | undefined;
  for (const item of asArray(data.samples)) {
    const sample = asObject(item);
    const [at, used] = [asNumber(sample?.t), asObject(sample?.u)];
    if (!at || !used || (account && sample?.org !== account) || (latest && latest.at > at)) continue;
    latest = { at, fiveHour: asNumber(used.fh), sevenDay: asNumber(used.sd) };
  }
  return latest;
}

async function readJson(path: string): Promise<Json | undefined> {
  try {
    return asObject(JSON.parse(await readFile(path, 'utf8')));
  } catch {
    return undefined;
  }
}

/**
 * Titles, end-of-turn states and usage recorded by the Claude desktop app.
 *
 * These files are internal to the app and can change with any release, so they only enrich what the
 * official interfaces report: without them the cockpit still works. They are never written.
 */
export class DesktopMetadata {
  readonly #root: string;
  readonly #files = new Map<string, DesktopSession>();
  readonly #queue = new SerialQueue();
  readonly #onSession: (session: DesktopSession) => void;
  readonly #onUsage: (usage?: PlanUsage) => void;
  #watchers: FSWatcher[] = [];

  constructor(
    root: string,
    onSession: (session: DesktopSession) => void,
    onUsage: (usage?: PlanUsage) => void,
  ) {
    this.#root = root;
    this.#onSession = onSession;
    this.#onUsage = onUsage;
  }

  async start(): Promise<void> {
    const sessions = join(this.#root, 'claude-code-sessions');
    const names = await readdir(sessions, { recursive: true }).catch(() => undefined);
    if (!names) return;
    await Promise.all(names.filter(isSessionFile).map((name) => this.#read(sessions, name)));
    const schedule = coalesce<string>(300, (name) => void this.#queue.add(() => this.#read(sessions, name)));
    this.#watch(sessions, { recursive: true }, (name) => {
      if (isSessionFile(name)) schedule(name);
    });
    await this.#readUsage();
    const usage = coalesce<string>(1000, () => void this.#queue.add(() => this.#readUsage()));
    this.#watch(this.#root, {}, (name) => {
      if (name === 'plan-usage-history.json') usage(name);
    });
  }

  stop(): void {
    for (const watcher of this.#watchers) watcher.close();
    this.#watchers = [];
  }

  #watch(path: string, options: { recursive?: boolean }, onChange: (name: string) => void): void {
    const watcher = watch(path, options, (_event, name) => name && onChange(name));
    watcher.on('error', (error) => console.error('[cockpit] watcher:', error.message));
    this.#watchers.push(watcher);
  }

  async #read(root: string, name: string): Promise<void> {
    const path = join(root, name);
    const data = await readJson(path);
    const session = data && parseDesktopSession(data);
    if (!session) return;
    this.#files.set(path, session);
    // Switching accounts leaves a copy per account: the most recent one is the truth.
    const copies = [...this.#files.values()].filter((candidate) => candidate.id === session.id);
    const latest = copies.reduce((a, b) => (b.lastActivityAt > a.lastActivityAt ? b : a));
    this.#onSession(latest);
  }

  async #readUsage(): Promise<void> {
    const path = join(this.#root, 'plan-usage-history.json');
    if (!(await stat(path).catch(() => undefined))) return;
    const [data, config] = await Promise.all([readJson(path), readJson(join(this.#root, 'config.json'))]);
    if (data) this.#onUsage(parsePlanUsage(data, asString(config?.lastActiveOrgUuid)));
  }
}

function isSessionFile(name: string): boolean {
  return /(^|\/)local_[\w-]+\.json$/.test(name);
}
