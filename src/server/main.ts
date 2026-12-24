import { fileURLToPath } from 'node:url';
import { Actions } from './actions.ts';
import { capyCommand } from './agents.ts';
import { createApp } from './app.ts';
import { ConfigFile, defaultPaths } from './config.ts';
import { Hub } from './hub.ts';
import { notify } from './notifications.ts';
import { CapySource } from './sources/capy/source.ts';
import { ClaudeSource } from './sources/claude/source.ts';
import { CodexSource } from './sources/codex/source.ts';
import type { Source } from './sources/source.ts';
import { Store } from './store.ts';
import { Terminals } from './terminals.ts';
import { watchUpdates } from './update.ts';
import { codeCommit, codeVersion } from './version.ts';
import { locale } from '../shared/texts/index.ts';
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
    if (config.value.notifications) notify(session);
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
      () => hub.watched,
      { read: () => store.kept('capy'), write: (value) => store.keep('capy', value) },
      (reachable) => hub.setMeta({ unreachable: reachable ? [] : ['capy'] }),
    );
  if (capy) sources.push(capy);

  const terminals = new Terminals(
    (terminal) => hub.terminalChanged(terminal),
    (terminal) => {
      hub.terminalClosed(terminal);
      // The window that closes may have been a sign-in.
      void actions.refreshAgents();
    },
  );
  const actions = new Actions({ config, paths, hub, terminals, claude, capy, sources });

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
      actions.stopScribe();
      await app.close();
      store.close();
    },
  };
}
