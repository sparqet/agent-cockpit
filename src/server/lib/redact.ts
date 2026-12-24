/** Secrets that show up in transcripts must never reach the interface or the search index. */
const PATTERNS: [RegExp, string][] = [
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)/g, '[private key]'],
  [/\b(sk|pk|rk)[-_](ant|proj|live|test|or)[-_][\w-]{12,}/g, '[api key]'],
  [/\bsk-[A-Za-z0-9]{24,}/g, '[api key]'],
  [/\bcapy_[\w-]{20,}/g, '[api key]'],
  [/\b(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|glpat-[\w-]{16,})/g, '[git token]'],
  [/\bxox[abposr]-[\w-]{10,}/g, '[slack token]'],
  [/\b(AKIA|ASIA)[A-Z0-9]{16}\b/g, '[aws key]'],
  [/\bAIza[\w-]{30,}/g, '[google key]'],
  [/\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/g, '[jwt]'],
  [/(\bBearer\s+)[\w.~+/-]{20,}=*/gi, '$1[token]'],
  [/(\b[a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]+(@)/gi, '$1[password]$2'],
  [
    /(\b[\w-]*(?:password|passwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|auth[_-]?token)["']?\s*[=:]\s*["']?)(?!\[)[^\s"',;]{8,}/gi,
    '$1[secret]',
  ],
];

export function redact(text: string): string {
  return PATTERNS.reduce((result, [pattern, replacement]) => result.replace(pattern, replacement), text);
}

export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** One redacted line, for cards and lists. */
export function oneLine(text: string, max = 200): string {
  return clip(redact(text).replace(/\s+/g, ' ').trim(), max);
}

/** Text of a Markdown passage without its marks, for places too small to format it. */
export function plain(markdown: string): string {
  return markdown
    .replace(/```\w*\n?/g, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|>)\s+/gm, '')
    .replace(/^\s*[-*]\s+/gm, '• ')
    .replace(/(\*\*|__|`)/g, '');
}

const OPENING = 380;

/** Start of a message, where agents say what matters: as many whole sentences as a window holds. */
export function headline(markdown: string): string {
  const text = plain(markdown)
    .replace(/\s*:?\s*https?:\/\/\S+/g, '')
    .replace(/^\s*(•\s+)?/, '')
    // Addresses of pull requests and commits, made for machines.
    .replace(/\b[\w.-]+\/[\w.-]+#(\d+)/g, 'PR $1')
    .replace(/\b([0-9a-f]{7})[0-9a-f]{33}\b/g, '$1')
    .replace(/([^\s.!?…:;,])\s*\n\s*\n/g, '$1. ');
  const line = oneLine(text, Infinity);
  if (line.length <= OPENING) return line;
  const sentences = /^[\s\S]{60,}[.!?…](?=\s)/.exec(line.slice(0, OPENING))?.[0];
  return sentences ?? clip(line, OPENING);
}

/** Question a message ends with, if any. */
export function closingQuestion(markdown: string): string | undefined {
  const question = /[^.!?\n]*\?$/.exec(plain(markdown).trim())?.[0];
  return question ? oneLine(question.replace(/^\s*•\s+/, ''), 240) : undefined;
}
