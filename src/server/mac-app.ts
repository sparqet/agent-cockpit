import { chmod, mkdir, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { run } from './lib/run.ts';
import { t } from '../shared/texts/index.ts';

const LAUNCHER = fileURLToPath(new URL('../../bin/agent-cockpit.ts', import.meta.url));

/** The microphone text matters: macOS asks once, for this app, before Claude Code can listen. */
const info = () => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Agent Cockpit</string>
  <key>CFBundleIdentifier</key><string>local.agent-cockpit</string>
  <key>CFBundleExecutable</key><string>agent-cockpit</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>0.1.0</string>
  <key>LSUIElement</key><true/>
  <key>NSMicrophoneUsageDescription</key>
  <string>${t.voice.permission}</string>
</dict>
</plist>
`;

const quote = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`;

/** Creates a small app that starts this copy of the cockpit, or opens it when it already runs. */
export async function installApp(folder = join(homedir(), 'Applications')): Promise<string> {
  const app = join(folder, 'Agent Cockpit.app');
  const programs = join(app, 'Contents', 'MacOS');
  const executable = join(programs, 'agent-cockpit');
  const command = [process.execPath, '--disable-warning=ExperimentalWarning', LAUNCHER].map(quote).join(' ');
  await mkdir(programs, { recursive: true });
  await writeFile(join(app, 'Contents', 'Info.plist'), info());
  await writeFile(executable, `#!/bin/sh\n${command} start\n`);
  await chmod(executable, 0o755);
  await run('codesign', ['--force', '--sign', '-', app]);
  return app;
}
