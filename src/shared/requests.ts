import { locale, type Locale } from './texts/index.ts';

interface Request {
  /** What the cockpit sends a session to have its summary written again. */
  ask: string;
  /**
   * How to write it. Claude Code is told by a setting of its own; an agent without such a setting is told in the
   * request itself, once for the whole conversation.
   */
  format: string;
}

const REQUESTS: Record<Locale, Request> = {
  en: {
    ask: 'Sum up where this session stands. Start nothing new.',
    format: `Begin your answer, and from now on each of your final answers in this conversation, with this summary. It is read in a small window, among many others, by someone who runs several projects, has forgotten this one and reads only that:
- 📍 <the subject: what this work is for, for whom, in which product>
- ✅ <where it stands: the result so far, and what is not done yet>
- ⏳ <what is under way or awaited, and from whom>
- 👉 <what I must do now: the decision to take, or the message to send, to whom and to say what>
Write it in the language of our conversation. It covers the whole work of the conversation, and is understood without it: plain full sentences, 200 characters at most for each, no jargon, no file names, no bare pull request numbers. No ⏳ line when nothing is awaited. The 👉 line only says what I can do right now and that the work needs: otherwise, no line. The rest of your answer does not change.`,
  },
  fr: {
    ask: 'Fais le point sur cette session. Ne lance rien de nouveau.',
    format: `Commence ta réponse, et désormais chacune de tes réponses finales dans cette conversation, par ce résumé. Il est lu dans une petite fenêtre, parmi beaucoup d'autres, par quelqu'un qui mène plusieurs projets, a oublié celui-ci et ne lit que ça :
- 📍 <le sujet : à quoi sert ce travail, pour qui, dans quel produit>
- ✅ <où ça en est : le résultat obtenu, et ce qui n'est pas encore fait>
- ⏳ <ce qui est en cours ou attendu, et de qui>
- 👉 <ce que je dois faire maintenant : la décision à prendre, ou le message à envoyer, à qui et pour dire quoi>
Il couvre tout le travail de la conversation, et se comprend sans elle : des phrases simples et complètes, 200 caractères au plus chacune, sans jargon, sans nom de fichier, sans numéro de pull request seul. Pas de ligne ⏳ quand rien n'est attendu. La ligne 👉 ne dit que ce que je peux faire tout de suite et dont le travail a besoin : sinon, pas de ligne. Le reste de ta réponse ne change pas.`,
  },
};

/** The same request as earlier versions worded it: conversations still hold it. */
const EARLIER = ['Fais le point sur cette session, avec sa fiche. Ne lance rien de nouveau.'];
/** Enough of the explanation to know it, even as an earlier version worded the rest. */
const OPENING = 18;

/** The request for the summary, as an agent needs it. */
export function cardRequest(agent: string): string {
  const { ask, format } = REQUESTS[locale];
  return agent === 'claude' ? ask : `${ask}\n\n${format}`;
}

/** Whether a message is this request, in any language: the conversation may date from before a change. */
export function isCardRequest(text: string): boolean {
  const said = text.trim();
  return (
    EARLIER.includes(said) ||
    Object.values(REQUESTS).some(
      ({ ask, format }) => said === ask || said.startsWith(`${ask}\n\n${format.slice(0, OPENING)}`),
    )
  );
}
