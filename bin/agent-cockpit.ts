#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { run } from '../src/server/lib/run.ts';
import { installApp } from '../src/server/mac-app.ts';
import { useOwnLanguage } from '../src/server/language.ts';
import { cockpitUrl, startCockpit } from '../src/server/main.ts';
import { stopRunning, whatRuns } from '../src/server/running.ts';
import { t } from '../src/shared/texts/index.ts';

useOwnLanguage();

async function open(url: string): Promise<void> {
  await run(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
}

/** Makes room for this version. Returns false when the cockpit that runs has to stay. */
async function takeOver(): Promise<boolean> {
  const running = await whatRuns();
  if (running === 'none') return true;
  if (running === 'current') {
    console.log(t.command.alreadyRuns);
    return false;
  }
  if (running === 'unknown') {
    console.log(t.command.addressTaken);
    console.log(t.command.stopIt);
    process.exitCode = 1;
    return false;
  }
  console.log(t.command.replacing);
  const refusal = await stopRunning();
  if (refusal) {
    console.log(t.command.oldStays(refusal));
    process.exitCode = 1;
  }
  return !refusal;
}

async function start(show: boolean): Promise<void> {
  if (!(await takeOver())) {
    if (show) await open(cockpitUrl());
    return;
  }
  const cockpit = await startCockpit();
  console.log(t.command.runsAt(new URL(cockpit.url).origin));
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

async function stop(): Promise<void> {
  if ((await whatRuns()) === 'none') console.log(t.command.noneRuns);
  else console.log((await stopRunning()) ?? t.command.stopped);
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
  case 'stop':
    await stop();
    break;
  case 'install-app':
    console.log(t.command.installed(await installApp()));
    break;
  default:
    console.log(t.command.help);
}
