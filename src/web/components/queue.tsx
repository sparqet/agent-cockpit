import { Clock3, LoaderCircle, Pencil, SendHorizontal, TriangleAlert, X } from 'lucide-react';
import type { Queued, Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { t } from '../../shared/texts/index.ts';

interface Props {
  session: Session;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  /** Takes a message back in the box, once it has left the list. */
  onEdit: (text: string) => void;
}

/** The messages prepared for a session, in the order they leave. */
export function Queue({ session, attempt, onEdit }: Props) {
  const { key, queue } = session;
  if (queue.length === 0) return null;
  const drop = ({ id }: Queued) => attempt(() => api.dropQueued(key, id));
  return (
    <ul className="queue" aria-label={t.queue.title}>
      {queue.map((queued) => (
        <li key={queued.id} className={queued.refused ? 'is-refused' : ''}>
          {queued.left ? (
            <LoaderCircle className="spin" size={12} />
          ) : queued.refused ? (
            <TriangleAlert size={12} />
          ) : (
            <Clock3 size={12} />
          )}
          <span title={queued.text}>
            {queued.text}
            {queued.refused && <small>{queued.refused}</small>}
          </span>
          {!queued.left && (
            <>
              <button
                className="icon"
                title={t.queue.edit}
                onClick={() => void drop(queued).then((done) => done && onEdit(queued.text))}
              >
                <Pencil size={12} />
              </button>
              <button
                className="icon"
                title={queued.refused ? t.queue.retry : t.queue.now}
                onClick={() => void attempt(() => api.sendQueued(key, queued.id))}
              >
                <SendHorizontal size={12} />
              </button>
              <button className="icon" title={t.queue.drop} onClick={() => void drop(queued)}>
                <X size={13} />
              </button>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
