import type { Status } from '../../shared/types.ts';
import { oneLine, plain } from '../lib/redact.ts';

const OPEN_QUESTION =
  /^((les|la|le)?quel(le)?s?|comment|où|quand|pourquoi|combien|qui|que|what|which( one)?|how|where|when|why|who)(?=\s|$)/i;
const CHOICE = /\b(ou|or)\b/i;
const MAX_REPLIES = 4;

/** Question a message ends with, if any. */
export function closingQuestion(markdown: string): string | undefined {
  const question = /[^.!?\n]*\?$/.exec(plain(markdown).trim())?.[0];
  return question ? oneLine(question.replace(/^\s*•\s+/, ''), 240) : undefined;
}

/**
 * Messages the user can send without typing. The agent's own proposals come first; without any, only
 * a few answers that fit whatever the agent is working on. No model is asked.
 */
export function suggestReplies(session: {
  status: Status;
  proposed?: string[];
  question?: string;
  unfinished: boolean;
}): string[] {
  const { status, proposed, question, unfinished } = session;
  if (status === 'working') return [];
  if (proposed?.length) return proposed.slice(0, MAX_REPLIES);
  if (status === 'error') return ['Réessaie'];
  if (question) return OPEN_QUESTION.test(question) || CHOICE.test(question) ? [] : ['Oui, vas-y'];
  if (!unfinished) return [];
  return [status === 'attention' ? 'C’est fait, continue' : 'Continue'];
}
