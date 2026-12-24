import { ArrowDown, Check, ChevronRight, Copy, Image, LoaderCircle } from 'lucide-react';
import {
  Fragment,
  isValidElement,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import Markdown, { type Components } from 'react-markdown';
import rehypeHighlight from 'rehype-highlight';
import remarkGfm from 'remark-gfm';
import type { ChatItem } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { onMessages } from '../lib/cockpit.ts';
import { prefersStill, useNow } from '../lib/hooks.ts';
import { rehypeAiry, rehypeLines } from '../lib/reading.ts';
import { countCalls, foldCalls, hourOf, lastExchange, openedDays } from '../lib/wall.ts';
import { AgentLogo } from './agent-logo.tsx';
import { t } from '../../shared/texts/index.ts';

const NEAR_BOTTOM = 120;
/** How often a copy on screen is asked for again. */
const COPY_CHECK = 20_000;
const DAY_CHECK = 10 * 60_000;
/** How long a new answer takes to be written out, whatever its length. */
const WRITING = { perCharacter: 5, least: 400, most: 2400 };
/** A message that left the box counts as the same as one read back within this delay. */
const SAME_MESSAGE = 15_000;

/** A message on its way, shown before the agent's history holds it. */
export interface Outgoing {
  at: number;
  text: string;
}

/** The agent at work: what it is doing, and when a message left for it that it has not taken up yet. */
interface Working {
  doing?: string;
  sent?: number;
}

/** How long a copy stays marked as done. */
const COPIED = 1500;

function CopyButton({ text }: { text: () => string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () =>
    void navigator.clipboard.writeText(text()).then(
      () => setCopied(true),
      () => undefined,
    );
  return (
    <button className="icon copy" title={copied ? t.chat.copied : t.chat.copy} onClick={copy}>
      {copied ? <Check size={13} /> : <Copy size={13} />}
    </button>
  );
}

function CodeBlock({ children }: { children?: ReactNode }) {
  const block = useRef<HTMLPreElement>(null);
  // The language its author named, which is also what it is coloured as.
  const named = isValidElement<{ className?: string }>(children) ? children.props.className : undefined;
  const language = /language-(\S+)/.exec(named ?? '')?.[1];
  return (
    <div className="code">
      {language && <small className="language">{language}</small>}
      <CopyButton text={() => block.current?.textContent ?? ''} />
      <pre ref={block}>{children}</pre>
    </div>
  );
}

/** « 45 s », then « 2 min 05 »: the same in every language of the cockpit. */
function lasted(milliseconds: number): string {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')}`;
}

/** The agent's own mark, moving, the way its application shows that it is at work. */
function ThinkingLine({ agent, label, since }: { agent: Props['agent']; label: string; since?: number }) {
  const now = useNow(1000);
  return (
    <p className="thinking" role="status">
      <AgentLogo id={agent.id} name={agent.name} size={18} thinking />
      <span>{label}</span>
      {since !== undefined && <small>{lasted(now - since)}</small>}
    </p>
  );
}

/** Gives a text a few words at a time, the way its author wrote it. */
function useWriting(text: string, on: boolean): string {
  const [length, setLength] = useState(() => (on && !prefersStill() ? 0 : Infinity));
  const writes = length < text.length;
  useEffect(() => {
    if (!writes) return;
    const lasts = Math.min(WRITING.most, Math.max(WRITING.least, text.length * WRITING.perCharacter));
    const from = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const reached = Math.ceil((text.length * (now - from)) / lasts);
      // Whole words: half a word reads as a mistake.
      const end = reached >= text.length ? -1 : text.indexOf(' ', reached);
      setLength(end === -1 ? Infinity : end);
      if (end !== -1) frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [text, writes]);
  return writes ? text.slice(0, length) : text;
}

const PLUGINS = [remarkGfm];
/** Colours the code that names its language. Guessing one would colour plain output as code. */
const AGENT = [rehypeLines, rehypeAiry];
const AGENT_WHOLE = [...AGENT, rehypeHighlight];
const USER = [rehypeLines];
const COMPONENTS: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  // A remote image would tell its server that the conversation was read.
  img: ({ alt }) => <em>{t.chat.image(alt ?? '')}</em>,
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
};

/** Formatting is the slow part of a long conversation: only what changed is done again. */
const Item = memo(ItemView, (a, b) => {
  const sameTool = a.item.tool?.done === b.item.tool?.done && a.item.tool?.output === b.item.tool?.output;
  return a.item.id === b.item.id && a.item.text === b.item.text && sameTool;
});

function ItemView({ item, fresh }: { item: ChatItem; fresh: boolean }) {
  const text = useWriting(item.text ?? '', fresh && item.role === 'agent');
  if (item.tool) {
    const { name, summary, input, output, failed, done } = item.tool;
    return (
      <details className={`call ${failed ? 'failed' : ''} ${done ? '' : 'running'}`}>
        <summary>
          <span>{summary}</span>
          <small>{name}</small>
        </summary>
        {input && <pre>{input}</pre>}
        {output && <pre>{output}</pre>}
      </details>
    );
  }
  return (
    <div className={`message ${item.role}`}>
      {item.role === 'agent' && <CopyButton text={() => item.text ?? ''} />}
      {/* Once the answer is whole: colouring half a block at each word would slow its writing. */}
      <Markdown
        remarkPlugins={PLUGINS}
        rehypePlugins={item.role !== 'agent' ? USER : text === item.text ? AGENT_WHOLE : AGENT}
        components={COMPONENTS}
      >
        {text}
      </Markdown>
      {item.images && (
        <p className="attached">
          <Image size={13} /> {t.chat.images(item.images)}
        </p>
      )}
      {item.at !== undefined && <time className="at">{hourOf(item.at)}</time>}
    </div>
  );
}

/** Whole conversation of a session, followed live. */
interface Props {
  sessionKey: string;
  outgoing: Outgoing[];
  agent: { id: string; name: string };
  working?: Working;
  /** Until when the user had seen it before this visit, when something came since. */
  visited?: number;
  /** Read from a copy, which a fresher one replaces as long as someone asks for it. */
  copied?: boolean;
  /** In a small window: only the last request and what the agent answered since. */
  recent?: boolean;
}

export function Conversation({ sessionKey, outgoing, agent, working, visited, recent, copied }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastEnd = useRef<string>(undefined);
  const [items, setItems] = useState<ChatItem[]>();
  /** What was there when the window opened: only what comes after is written out. */
  const [first, setFirst] = useState<Set<string>>();
  const [older, setOlder] = useState<ChatItem[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [before, setBefore] = useState<number>();
  const [error, setError] = useState<string>();
  /** Whether something arrived below while the user was reading further up. */
  const [below, setBelow] = useState(false);
  // Days are named from today, which changes while the page stays open.
  const now = useNow(DAY_CHECK);

  const load = useCallback(async () => {
    try {
      const page = await api.messages(sessionKey);
      setItems(page.items);
      setFirst((current) => current ?? new Set(page.items.map((item) => item.id)));
      setBefore((current) => current ?? page.before);
      setError(undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }, [sessionKey]);

  useEffect(() => {
    void load();
    const again = copied ? setInterval(() => void load(), COPY_CHECK) : undefined;
    const stop = onMessages(sessionKey, () => void load());
    return () => {
      clearInterval(again);
      stop();
    };
  }, [copied, load, sessionKey]);

  useLayoutEffect(() => {
    // The conversation is read again at each change: only a longer one has something new at its end.
    const end = `${items?.length ?? 0} ${items?.at(-1)?.id ?? ''} ${outgoing.length}`;
    const grew = lastEnd.current !== undefined && lastEnd.current !== end;
    lastEnd.current = items ? end : undefined;
    if (following.current && box.current) box.current.scrollTop = box.current.scrollHeight;
    else if (grew) setBelow(true);
  }, [items, outgoing]);

  // An answer being written out grows without a new message.
  useEffect(() => {
    const column = box.current?.firstElementChild;
    if (!column) return;
    const observer = new ResizeObserver(() => {
      if (following.current && box.current) box.current.scrollTop = box.current.scrollHeight;
    });
    observer.observe(column);
    return () => observer.disconnect();
  }, []);

  const loadOlder = async () => {
    setLoadingOlder(true);
    try {
      const page = await api.messages(sessionKey, before);
      setOlder((current) => [...page.items, ...current]);
      setBefore(page.before);
    } finally {
      setLoadingOlder(false);
    }
  };
  const onScroll = () => {
    if (!box.current) return;
    const { scrollHeight, scrollTop, clientHeight } = box.current;
    following.current = scrollHeight - scrollTop - clientHeight < NEAR_BOTTOM;
    if (following.current) setBelow(false);
  };
  const toBottom = () => {
    following.current = true;
    setBelow(false);
    box.current?.scrollTo({ top: box.current.scrollHeight, behavior: prefersStill() ? 'auto' : 'smooth' });
  };

  const known = new Set(items?.map((item) => item.id));
  const all = [...older.filter((item) => !known.has(item.id)), ...(items ?? [])];
  const arrived = (sent: Outgoing) =>
    items?.some(
      ({ role, text, at }) =>
        role === 'user' && text?.trim() === sent.text && (at ?? 0) > sent.at - SAME_MESSAGE,
    );
  const leaving = outgoing.filter((sent) => !arrived(sent));
  // A message on its way opens a new exchange: the one before leaves the small window.
  const shown = !recent ? all : leaving.length > 0 ? [] : lastExchange(all);
  // Counted from the request, as long as the agent has said nothing since.
  const last = items?.findLast(({ role }) => role === 'user' || role === 'agent');
  const asked = last?.role === 'user' ? last.at : undefined;
  const since = working?.sent ?? leaving.at(-1)?.at ?? asked;
  // The action under way is already the last line of the conversation.
  const doing = working?.doing === shown.at(-1)?.tool?.summary ? undefined : working?.doing;
  const thinking = !working
    ? leaving.length > 0 && t.chat.sendingTo(agent.name)
    : working.sent === undefined
      ? (doing ?? (shown.at(-1)?.tool ? t.chat.works : t.chat.thinks)(agent.name))
      : t.chat.starts(agent.name);
  const lines = foldCalls(shown);
  // A small window shows one exchange: it has no room, and no need, for the day.
  const days = recent
    ? []
    : openedDays(
        lines.map((entry) => ('calls' in entry ? entry.calls[0]?.at : entry.at)),
        now,
      );
  // What the agent said since the last visit starts here, unless that is everything.
  const newFrom =
    visited === undefined || recent
      ? -1
      : lines.findIndex((entry) => {
          const item = 'calls' in entry ? entry.calls[0] : entry;
          return item !== undefined && item.role !== 'user' && (item.at ?? 0) > visited;
        });
  return (
    <div className={`conversation ${recent ? 'is-recent' : ''}`} ref={box} onScroll={onScroll}>
      <div className="column">
        {before && !recent && (
          <button className="soft" disabled={loadingOlder} onClick={() => void loadOlder()}>
            {loadingOlder ? t.chat.reading : t.chat.previous}
          </button>
        )}
        {lines.map((entry, index) => (
          <Fragment key={entry.id}>
            {days[index] && <p className="day">{days[index]}</p>}
            {index > 0 && index === newFrom && <p className="new-from">{t.news.below}</p>}
            {'calls' in entry ? (
              <details className="calls">
                <summary>
                  <ChevronRight size={12} /> {countCalls(entry.calls)}
                </summary>
                {entry.calls.map((item) => (
                  <Item key={item.id} item={item} fresh={false} />
                ))}
              </details>
            ) : (
              <Item item={entry} fresh={first !== undefined && !first.has(entry.id)} />
            )}
          </Fragment>
        ))}
        {leaving.map(({ at, text }) => (
          <div key={at} className="message user is-leaving">
            {text}
          </div>
        ))}
        {thinking && items && <ThinkingLine agent={agent} label={thinking} since={since} />}
        {shown.length === 0 && items && !thinking && leaving.length === 0 && (
          <p className="empty">{t.chat.empty}</p>
        )}
        {!items && !error && (
          <p className="empty">
            <LoaderCircle className="spin" size={15} /> {t.chat.reading}
          </p>
        )}
        {error && (
          <p className="empty">
            {error}
            <button className="link" onClick={() => void load()}>
              {t.chat.retry}
            </button>
          </p>
        )}
      </div>
      {below && (
        <button className="soft to-bottom" onClick={toBottom}>
          <ArrowDown size={13} /> {t.chat.below}
        </button>
      )}
    </div>
  );
}
