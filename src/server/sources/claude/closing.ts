import type { Choice } from '../../../shared/types.ts';
import { oneLine } from '../../lib/redact.ts';
import { asArray, asObject, asString, type Json } from '../../lib/values.ts';

/** How a turn ends in Claude Desktop: a summary, a question, and buttons that answer it. */
export interface Closing {
  recap?: string;
  ask?: string;
  choices: Choice[];
}

/** Reads it from the call that declares it, or from the app's own record: both have the same shape. */
export function parseClosing(data: Json): Closing {
  const line = (value: unknown, length: number) => oneLine(asString(value) ?? '', length) || undefined;
  return {
    recap: line(data.recap, 300),
    ask: line(data.ask, 240),
    choices: asArray(data.actions).flatMap((item) => {
      const action = asObject(item);
      const label = line(action?.label, 80);
      // As in the app, a button sends its own words unless it carries a longer message.
      return label ? [{ label, message: asString(action?.message) ?? label }] : [];
    }),
  };
}
