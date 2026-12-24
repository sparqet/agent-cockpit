import { watch, type FSWatcher } from 'node:fs';
import { join } from 'node:path';
import { run } from '../../lib/run.ts';
import { coalesce, SerialQueue } from '../../lib/schedule.ts';
import { asArray, asObject, asString } from '../../lib/values.ts';

export interface LiveSession {
  id: string;
  status: 'busy' | 'waiting' | 'idle' | 'unknown';
  state?: string;
  waitingFor?: string;
  name?: string;
  cwd?: string;
}

const STATUSES = new Set(['busy', 'waiting', 'idle']);
/** Safety net for a missed file event; the command itself is local and calls no model. */
const REFRESH = 60_000;

export function parseAgents(output: string): LiveSession[] {
  let list: unknown;
  try {
    list = JSON.parse(output);
  } catch {
    return [];
  }
  return asArray(list).flatMap((item) => {
    const agent = asObject(item);
    const id = asString(agent?.sessionId);
    if (!agent || !id) return [];
    const status = asString(agent.status);
    return [
      {
        id,
        status: status && STATUSES.has(status) ? (status as LiveSession['status']) : 'unknown',
        state: asString(agent.state),
        waitingFor: asString(agent.waitingFor),
        name: asString(agent.name),
        cwd: asString(agent.cwd),
      },
    ];
  });
}

/**
 * Sessions with a running process, from `claude agents --json`, the documented way to read session
 * state from a script. Claude Code rewrites its session registry on every change of state: watching
 * that folder says when to run the command again, so nothing is polled at a high rate.
 */
export class LiveSessions {
  readonly #claudeDir: string;
  readonly #onChange: (sessions: Map<string, LiveSession>) => void;
  readonly #queue = new SerialQueue();
  #watcher?: FSWatcher;
  #timer?: NodeJS.Timeout;

  constructor(claudeDir: string, onChange: (sessions: Map<string, LiveSession>) => void) {
    this.#claudeDir = claudeDir;
    this.#onChange = onChange;
  }

  async start(): Promise<void> {
    await this.refresh();
    const schedule = coalesce<'all'>(400, () => void this.refresh());
    try {
      this.#watcher = watch(join(this.#claudeDir, 'sessions'), () => schedule('all'));
      this.#watcher.on('error', () => undefined);
    } catch {
      // The folder appears with the first session; the periodic refresh covers the meantime.
    }
    this.#timer = setInterval(() => schedule('all'), REFRESH);
    this.#timer.unref();
  }

  stop(): void {
    this.#watcher?.close();
    clearInterval(this.#timer);
  }

  refresh(): Promise<void> {
    return this.#queue.add(async () => {
      const { ok, stdout } = await run('claude', ['agents', '--json', '--all']);
      if (ok) this.#onChange(new Map(parseAgents(stdout).map((session) => [session.id, session])));
    });
  }
}
