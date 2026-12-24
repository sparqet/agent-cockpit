#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { run } from '../src/server/lib/run.ts';
import { cockpitUrl, startCockpit } from '../src/server/main.ts';
import { installApp } from '../src/server/mac-app.ts';

const HELP = `Usage: agent-cockpit [command]

  start         Start the cockpit and open it (default)
  serve         Start it without opening a page
  open          Open the cockpit that is already running
  install-app   Add "Agent Cockpit" to ~/Applications
`;

async function open(url: string): Promise<void> {
  await run(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
}

async function isRunning(): Promise<boolean> {
  return fetch(new URL('/', cockpitUrl()), { redirect: 'manual' }).then(
    () => true,
    () => false,
  );
}

async function start(show: boolean): Promise<void> {
  if (await isRunning()) {
    if (show) await open(cockpitUrl());
    else console.log('Agent Cockpit is already running.');
    return;
  }
  const cockpit = await startCockpit();
  console.log(`Agent Cockpit is running on ${new URL(cockpit.url).origin}`);
  if (show) await open(cockpit.url);
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    void cockpit.stop().finally(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('SIGHUP', stop);
}

switch (process.argv[2] ?? 'start') {
  case 'start':
    await start(true);
    break;
  case 'serve':
    await start(false);
    break;
  case 'open':
    await open(cockpitUrl());
    break;
  case 'install-app':
    console.log(`Installed ${await installApp()}`);
    break;
  default:
    console.log(HELP);
}
