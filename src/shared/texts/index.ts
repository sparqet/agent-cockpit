import { en, type Texts } from './en.ts';
import { fr } from './fr.ts';

const TEXTS = { en, fr };
export type Locale = keyof typeof TEXTS;

export const LOCALES = ['en', 'fr'] as const satisfies Locale[];

/** The languages of the cockpit, each by the name it gives itself. */
export const LANGUAGES: Record<Locale, string> = { en: 'English', fr: 'Français' };

/** What the cockpit says, in the language it speaks now. Read when shown, never kept: the language can change. */
export let t: Texts = en;
export let locale: Locale = 'en';

export function speak(language: Locale): void {
  locale = language;
  t = TEXTS[language];
}

/** The first of these languages, such as "fr-CA", that the cockpit speaks. */
export function spoken(languages: readonly string[]): Locale {
  const known = languages.map((language) => language.toLowerCase().split(/[-_]/)[0] ?? '');
  return known.find((language): language is Locale => language in TEXTS) ?? 'en';
}
