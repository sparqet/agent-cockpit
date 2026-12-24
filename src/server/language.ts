import { execFileSync } from 'node:child_process';
import { speak, spoken, type Locale } from '../shared/texts/index.ts';
import { ConfigFile, defaultPaths, type Config } from './config.ts';

/** The languages of this computer, the preferred one first. */
export function systemLanguages(): string[] {
  const own = Intl.DateTimeFormat().resolvedOptions().locale;
  if (process.platform !== 'darwin') return [own];
  try {
    // A program started outside a terminal is told no language: macOS keeps the user's own list.
    const list = execFileSync('defaults', ['read', '-g', 'AppleLanguages'], {
      encoding: 'utf8',
      stdio: 'pipe',
    });
    return [...list.matchAll(/[a-zA-Z]{2,3}(?:-\w+)*/g)].map(([language]) => language);
  } catch {
    return [own];
  }
}

/** The language of the cockpit: the one chosen in its settings, or else the computer's. */
function localeOf(config: Config): Locale {
  return config.locale ?? spoken(systemLanguages());
}

/** Makes a program of the cockpit speak the user's language. */
export function useOwnLanguage(config = new ConfigFile(defaultPaths().data)): void {
  speak(localeOf(config.value));
}
