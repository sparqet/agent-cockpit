import { Image } from 'lucide-react';
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { ChatItem } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { onMessages } from '../lib/cockpit.ts';

const NEAR_BOTTOM = 120;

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

function ItemView({ item }: { item: ChatItem }) {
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
        {item.text ?? ''}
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
export function Conversation({ sessionKey }: { sessionKey: string }) {
  const box = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [items, setItems] = useState<ChatItem[]>();
  const [older, setOlder] = useState<ChatItem[]>([]);
  const [before, setBefore] = useState<number>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    try {
      const page = await api.messages(sessionKey);
      setItems(page.items);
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
  }, [items]);

  const loadOlder = async () => {
    const page = await api.messages(sessionKey, before);
    setOlder((current) => [...page.items, ...current]);
    setBefore(page.before);
  };
  const onScroll = () => {
    if (!box.current) return;
    const { scrollHeight, scrollTop, clientHeight } = box.current;
    following.current = scrollHeight - scrollTop - clientHeight < NEAR_BOTTOM;
  };

  const known = new Set(items?.map((item) => item.id));
  const shown = [...older.filter((item) => !known.has(item.id)), ...(items ?? [])];
  return (
    <div className="conversation" ref={box} onScroll={onScroll}>
      <div className="column">
        {before && (
          <button className="soft" onClick={() => void loadOlder()}>
            Messages précédents
          </button>
        )}
        {shown.map((item) => (
          <Item key={item.id} item={item} />
        ))}
        {items?.length === 0 && <p className="empty">Aucun message pour l’instant</p>}
        {!items && !error && <p className="empty">Lecture…</p>}
        {error && <p className="empty">{error}</p>}
      </div>
    </div>
  );
}
