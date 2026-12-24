import type { Later } from '../../shared/types.ts';
import { t } from '../../shared/texts/index.ts';
import { dayOf, hourOf } from './wall.ts';

const HOUR = 60 * 60_000;
const EVENING = 19;
const MORNING = 9;

/** When a session can come back: soon, this evening if there is still some of the day before it, tomorrow. */
export function laterTimes(now: number): { name: 'hour' | 'evening' | 'tomorrow'; until: number }[] {
  const at = (hour: number, days = 0) => {
    const date = new Date(now);
    date.setDate(date.getDate() + days);
    return date.setHours(hour, 0, 0, 0);
  };
  const evening = at(EVENING);
  return [
    { name: 'hour', until: now + HOUR },
    ...(evening - now > HOUR ? [{ name: 'evening' as const, until: evening }] : []),
    { name: 'tomorrow', until: at(MORNING, 1) },
  ];
}

/** « Back at 3:00 PM », « Back tomorrow at 9:00 AM », « Back when “Cart” stops » */
export function backWhen({ until, after }: Later, now: number, titleOf: (key: string) => string): string {
  if (until === undefined) return t.later.after(titleOf(after ?? ''));
  const midnight = new Date(now).setHours(24, 0, 0, 0);
  if (until < midnight) return t.later.today(hourOf(until));
  if (until < new Date(midnight).setHours(24, 0, 0, 0)) return t.later.tomorrowAt(hourOf(until));
  return t.later.on(dayOf(until, now), hourOf(until));
}
