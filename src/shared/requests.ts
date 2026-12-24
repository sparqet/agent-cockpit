/** What the cockpit sends a session to have its summary written again. */
export const ASK_CARD = 'Fais le point sur cette session. Ne lance rien de nouveau.';

/** The same request as earlier versions worded it: conversations still hold it. */
const EARLIER = ['Fais le point sur cette session, avec sa fiche. Ne lance rien de nouveau.'];

/**
 * Claude Code is told how to write a summary by a setting of its own. An agent without such a setting is told
 * in the request itself, once for the whole conversation.
 */
const FORMAT = `Commence ta réponse, et désormais chacune de tes réponses finales dans cette conversation, par ce résumé. Il est lu dans une petite fenêtre, parmi beaucoup d'autres, par quelqu'un qui mène plusieurs projets, a oublié celui-ci et ne lit que ça :
- 📍 <le sujet : à quoi sert ce travail, pour qui, dans quel produit>
- ✅ <où ça en est : le résultat obtenu, et ce qui n'est pas encore fait>
- ⏳ <ce qui est en cours ou attendu, et de qui>
- 👉 <ce que je dois faire maintenant : la décision à prendre, ou le message à envoyer, à qui et pour dire quoi>
Il couvre tout le travail de la conversation, et se comprend sans elle : des phrases simples et complètes, 200 caractères au plus chacune, sans jargon, sans nom de fichier, sans numéro de pull request seul. Pas de ligne ⏳ quand rien n'est attendu. La ligne 👉 ne dit que ce que je peux faire tout de suite et dont le travail a besoin : sinon, pas de ligne. Le reste de ta réponse ne change pas.`;

/** The request for the summary, as an agent needs it. */
export function cardRequest(agent: string): string {
  return agent === 'claude' ? ASK_CARD : `${ASK_CARD}\n\n${FORMAT}`;
}

export function isCardRequest(text: string): boolean {
  const said = text.trim();
  return [ASK_CARD, ...EARLIER].includes(said) || said.startsWith(`${ASK_CARD}\n\nCommence ta réponse`);
}
