#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
import { run } from '../src/server/lib/run.ts';
import { installApp } from '../src/server/mac-app.ts';
import { cockpitUrl, startCockpit } from '../src/server/main.ts';
import { stopRunning, whatRuns } from '../src/server/running.ts';

const HELP = `Usage : agent-cockpit [commande]

  start         Démarre le cockpit et l'ouvre (par défaut)
  serve         Le démarre sans ouvrir de page
  open          Ouvre le cockpit qui tourne déjà
  stop          L'arrête, sauf si un agent y travaille
  install-app   Ajoute « Agent Cockpit » à ~/Applications
`;

async function open(url: string): Promise<void> {
  await run(process.platform === 'darwin' ? 'open' : 'xdg-open', [url]);
}

/** Makes room for this version. Returns false when the cockpit that runs has to stay. */
async function takeOver(): Promise<boolean> {
  const running = await whatRuns();
  if (running === 'none') return true;
  if (running === 'current') {
    console.log('Le cockpit tourne déjà, dans sa dernière version.');
    return false;
  }
  if (running === 'unknown') {
    console.log('Une première version du cockpit, ou un autre programme, occupe déjà cette adresse.');
    console.log('Arrête-la avec Ctrl+C dans son terminal, puis relance cette commande.');
    process.exitCode = 1;
    return false;
  }
  console.log('Une ancienne version tourne : je la remplace…');
  const refusal = await stopRunning();
  if (refusal) {
    console.log(`${refusal} L’ancienne version reste ouverte ; relance cette commande plus tard.`);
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
  console.log(`Le cockpit tourne sur ${new URL(cockpit.url).origin}. Ctrl+C pour l’arrêter.`);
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
  if ((await whatRuns()) === 'none') console.log('Aucun cockpit ne tourne.');
  else console.log((await stopRunning()) ?? 'Cockpit arrêté.');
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
    console.log(`Installée : ${await installApp()}`);
    break;
  default:
    console.log(HELP);
}
