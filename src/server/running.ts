import { ConfigFile, defaultPaths } from './config.ts';
import { codeVersion } from './version.ts';
import { t } from '../shared/texts/index.ts';

const ANSWER_TIMEOUT = 10_000;
const STOP_TIMEOUT = 15_000;

/** Asks the cockpit that already runs, if any. */
async function ask(method: 'GET' | 'POST', path: string): Promise<Response | undefined> {
  const { port, token } = new ConfigFile(defaultPaths().data).value;
  return fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: { cookie: `cockpit=${token}` },
    signal: AbortSignal.timeout(ANSWER_TIMEOUT),
  }).catch((error: unknown) => {
    if (error instanceof Error && error.name === 'TimeoutError') throw error;
    return undefined;
  });
}

export type Running = 'none' | 'current' | 'outdated' | 'unknown';

/** What answers on the cockpit's port. `unknown` is a first version, or another program. */
export async function whatRuns(): Promise<Running> {
  const response = await ask('GET', '/api/version');
  if (!response) return 'none';
  if (!response.ok) return 'unknown';
  const { version } = (await response.json()) as { version?: string };
  return version === codeVersion() ? 'current' : 'outdated';
}

/** Stops the cockpit that runs. Returns why it did not, for instance an agent still at work. */
export async function stopRunning(): Promise<string | undefined> {
  const response = await ask('POST', '/api/quit');
  if (response && !response.ok) {
    return ((await response.json()) as { error?: string }).error ?? t.command.refusedToStop;
  }
  const deadline = Date.now() + STOP_TIMEOUT;
  while (Date.now() < deadline) {
    if ((await whatRuns()) === 'none') return undefined;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return t.command.doesNotStop;
}
