import { execFile } from 'node:child_process';
import { agentEnv } from './env.ts';

export interface RunResult {
  ok: boolean;
  stdout: string;
  stderr: string;
}

interface RunOptions {
  cwd?: string;
  input?: string;
  timeout?: number;
  /** Variables added to the ones every agent process gets. */
  env?: Record<string, string>;
}

/** Runs a command without a shell. A failure is a value, not an exception. */
export function run(command: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve) => {
    const child = execFile(
      command,
      args,
      {
        cwd: options.cwd,
        env: { ...agentEnv(), ...options.env },
        timeout: options.timeout ?? 20_000,
        maxBuffer: 32 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        resolve({ ok: !error, stdout, stderr: stderr || (error?.message ?? '') });
      },
    );
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(options.input ?? '');
  });
}
