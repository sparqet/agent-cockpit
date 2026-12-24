import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Actions } from './actions.ts';
import { capyCommand } from './agents.ts';
import { createApp } from './app.ts';
import { ConfigFile, defaultPaths } from './config.ts';
import { Hub } from './hub.ts';
import { notify, notifyNeed } from './notifications.ts';
import { CapySource } from './sources/capy/source.ts';
import { CloudSource } from './sources/claude/cloud.ts';
import { ClaudeSource } from './sources/claude/source.ts';
import { CodexSource } from './sources/codex/source.ts';
import type { Source } from './sources/source.ts';
import { Store } from './store.ts';
import { Terminals } from './terminals.ts';
import { watchUpdates } from './update.ts';
import { codeCommit, codeVersion } from './version.ts';
import { locale } from '../shared/texts/index.ts';
import type { Session } from '../shared/types.ts';
import { useOwnLanguage } from './language.ts';

const WEB_ROOT = fileURLToPath(new URL('../../dist', import.meta.url));

export interface Cockpit {
  url: string;
  stop(): Promise<void>;
}

/** Address that opens the cockpit already signed in to it. */
export function cockpitUrl(config = new ConfigFile(defaultPaths().data)): string {
  const { port, token } = config.value;
  return `http://127.0.0.1:${port}/?token=${token}`;
}

export async function startCockpit(): Promise<Cockpit> {
  const paths = defaultPaths();
  const config = new ConfigFile(paths.data);
  useOwnLanguage(config);
  const store = new Store(paths.data);
  const hub = new Hub(store, (session) => {
    if (config.value.notifications) notifyNeed(session);
  });
  const version = codeVersion();
  hub.setMeta({
    version,
    commit: codeCommit(),
    notifications: config.value.notifications,
    sharing: config.value.sharing,
    features: config.value.features,
    locale,
  });

  const claude = new ClaudeSource(paths, store, {
    usage: (usage) => hub.setMeta({ usage }),
    progress: (reading) => hub.setMeta({ reading }),
  });
  const sources: Source[] = [claude, new CodexSource(paths.codex, store)];
  const command = capyCommand(config.value);
  const capy =
    command &&
    new CapySource(
      command,
      // A message that waits for Capy to finish needs to know when it does, page open or not.
      () => hub.watched || [...hub.queues().keys()].some((key) => key.startsWith('capy:')),
      { read: () => store.kept('capy'), write: (value) => store.keep('capy', value) },
      (reachable) => hub.setMeta({ unreachable: reachable ? [] : ['capy'] }),
    );
  if (capy) sources.push(capy);
  const cloud = config.value.cloud
    ? new CloudSource({
        folder: join(paths.data, 'cloud'),
        claude: paths.claude,
        sessions: () => hub.state().sessions,
        isWatched: () => hub.watched,
        onSession: (id) => claude.hide(id),
      })
    : undefined;
  if (cloud) sources.push(cloud);

  const tell = (session: Session, text: string) => {
    if (config.value.notifications) notify(session, text);
  };
  const terminals = new Terminals(
    (terminal) => hub.terminalChanged(terminal),
    (terminal) => {
      hub.terminalClosed(terminal);
      // The window that closes may have been a sign-in.
      void actions.refreshAgents();
    },
  );
  const actions = new Actions({ config, paths, hub, terminals, claude, capy, cloud, sources, tell });

  const app = await createApp({
    port: config.value.port,
    token: config.value.token,
    hub,
    actions,
    terminals,
    sources,
    version,
    webRoot: WEB_ROOT,
    quit: () => process.kill(process.pid, 'SIGTERM'),
  });
  await app.listen({ host: '127.0.0.1', port: config.value.port });

  void actions.refreshAgents();
  void actions.readUserHooks();
  const stopUpdates = config.value.updates ? watchUpdates((update) => hub.setMeta({ update })) : undefined;
  for (const source of sources) {
    source.start(hub).catch((error: unknown) => console.error(`[cockpit] ${source.agent}:`, error));
  }
  return {
    url: cockpitUrl(config),
    stop: async () => {
      stopUpdates?.();
      for (const source of sources) source.stop();
      terminals.closeAll();
      actions.close();
      await app.close();
      store.close();
    },
  };
}
