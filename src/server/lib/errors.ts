/** A refusal the user can act on: its message is shown as is. */
export class Refusal extends Error {}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
