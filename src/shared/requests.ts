/** What the cockpit sends a session to have its summary written again. */
export const ASK_CARD = 'Fais le point sur cette session. Ne lance rien de nouveau.';

/** The same request as earlier versions worded it: conversations still hold it. */
const EARLIER = ['Fais le point sur cette session, avec sa fiche. Ne lance rien de nouveau.'];

export function isCardRequest(text: string): boolean {
  return [ASK_CARD, ...EARLIER].includes(text.trim());
}
