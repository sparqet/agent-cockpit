import { LOCALES, speak, spoken, type Locale } from '../../shared/texts/index.ts';

const KEPT = 'cockpit.locale';

function kept(): Locale | undefined {
  try {
    return LOCALES.find((known) => known === localStorage.getItem(KEPT));
  } catch {
    return undefined;
  }
}

/** Speaks from the first drawing on: the language of the last visit, or else the browser's. */
export function speakAtOnce(): void {
  const locale = kept() ?? spoken(navigator.languages);
  speak(locale);
  document.documentElement.lang = locale;
}

/** Takes the language the cockpit was set to. The page starts again, so that everything on it changes at once. */
export function follow(locale: Locale): void {
  if (locale === document.documentElement.lang) return;
  try {
    localStorage.setItem(KEPT, locale);
  } catch {
    // Nothing is kept in this browser: a new start would forget it too, again and again.
  }
  if (kept() === locale) location.reload();
}
