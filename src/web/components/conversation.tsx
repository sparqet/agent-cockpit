import { Image } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ChatItem } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { onMessages } from '../lib/cockpit.ts';
import { prefersStill } from '../lib/hooks.ts';

const NEAR_BOTTOM = 120;
/** How long a new answer takes to be written out, whatever its length. */
const WRITING = { perCharacter: 5, least: 400, most: 2400 };
/** A message that left the box counts as the same as one read back within this delay. */
const SAME_MESSAGE = 15_000;

/** A message on its way, shown before the agent's history holds it. */
export interface Outgoing {
  at: number;
  text: string;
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
const COMPONENTS: Components = {
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  ),
  // A remote image would tell its server that the conversation was read.
  img: ({ alt }) => <em>[image{alt ? ` : ${alt}` : ''}]</em>,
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
      <Markdown remarkPlugins={PLUGINS} components={COMPONENTS}>
        {text}
      </Markdown>
      {item.images && (
        <p className="attached">
          <Image size={13} /> {item.images > 1 ? `${item.images} images jointes` : 'Image jointe'}
        </p>
      )}
    </div>
  );
}

/** Whole conversation of a session, followed live. */
export function Conversation({ sessionKey, outgoing }: { sessionKey: string; outgoing: Outgoing[] }) {
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [items, setItems] = useState<ChatItem[]>();
  /** What was there when the window opened: only what comes after is written out. */
  const [first, setFirst] = useState<Set<string>>();
  const [older, setOlder] = useState<ChatItem[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [before, setBefore] = useState<number>();
  const [error, setError] = useState<string>();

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
    return onMessages(sessionKey, () => void load());
  }, [load, sessionKey]);

  useLayoutEffect(() => {
    if (following.current && box.current) box.current.scrollTop = box.current.scrollHeight;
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
  };

  const known = new Set(items?.map((item) => item.id));
  const shown = [...older.filter((item) => !known.has(item.id)), ...(items ?? [])];
  const arrived = (sent: Outgoing) =>
    items?.some(
      ({ role, text, at }) =>
        role === 'user' && text?.trim() === sent.text && (at ?? 0) > sent.at - SAME_MESSAGE,
    );
  const leaving = outgoing.filter((sent) => !arrived(sent));
  return (
    <div className="conversation" ref={box} onScroll={onScroll}>
      <div className="column">
        {before && (
          <button className="soft" disabled={loadingOlder} onClick={() => void loadOlder()}>
            {loadingOlder ? 'Lecture…' : 'Messages précédents'}
          </button>
        )}
        {shown.map((item) => (
          <Item key={item.id} item={item} fresh={first !== undefined && !first.has(item.id)} />
        ))}
        {leaving.map(({ at, text }) => (
          <div key={at} className="message user is-leaving">
            {text}
          </div>
        ))}
        {items?.length === 0 && <p className="empty">Aucun message pour l’instant</p>}
        {!items && !error && <p className="empty">Lecture…</p>}
        {error && <p className="empty">{error}</p>}
      </div>
    </div>
  );
}
