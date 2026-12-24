import { AlignLeft, Check, FolderPlus, Maximize2, MessagesSquare, Pencil, Pin, Undo2 } from 'lucide-react';
import { memo, useContext, useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import type { Session, Size } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useLeaving } from '../lib/leaving.ts';
import { useLive } from '../lib/live.ts';
import { movingKey, setMoving, type Side } from '../lib/moving.ts';
import { exactTime, foremost, sameCard, type Card } from '../lib/wall.ts';
import { AgentLogo } from './agent-logo.tsx';
import { CardView, useCardRequest } from './card.tsx';
import { Answers, hasAnswers } from './choices.tsx';
import { Composer } from './composer.tsx';
import { Conversation, type Outgoing } from './conversation.tsx';
import { Grip } from './grip.tsx';
import { SessionTitle } from './session-title.tsx';
import { StatusIcon } from './status.tsx';
import { Threads } from './threads.tsx';
import { Columns } from './wall.tsx';

const SCREEN_LINES = 4;
const MAX_THREADS = 4;
/** From these sizes on, a window has room for the discussion as well as the summary: beside it, or under it. */
const BESIDE = { columns: 2, height: 260 };
const UNDER = 460;
/** A window that turns to its discussion keeps at least this height. */
const LIVE_HEIGHT = 240;

interface Props {
  card: Card;
  nameOf: (agent: string) => string;
  /** How long ago something happened there. */
  when: string;
  /** Set for a moment after the user acted on this window, or opened it. */
  fresh: boolean;
  /** Whether the keyboard is on this window. */
  cursor: boolean;
  /** Whether Claude has been asked to write the card of each session. */
  withCard: boolean;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  /** Enlarges a window; given where it is, it grows from there. */
  onExpand: (key: string, from?: DOMRect) => void;
  /** Asks which feature this session belongs to. */
  onFile: (session: Session) => void;
  /** Puts the session with the finished ones, or back with the others. */
  onSettle: (session: Session) => void;
  /** Tells that this window is being dragged, then that it no longer is. */
  onDrag: (session?: Session) => void;
  /** Called with the key of a window dropped on this one, and where. */
  onDropped: (key: string, on: Session, side: Side) => void;
}

/** One small window: who works, on what, how far it got, and a way to answer. */
function TileView(props: Props) {
  const { card, nameOf, when, fresh, withCard, attempt, onExpand, onFile, onSettle, onDrag, onDropped } =
    props;
  const departing = useLeaving(card.session.key);
  const { session, threads, status } = card;
  const pr = session.pullRequests.at(-1);
  const box = useRef<HTMLElement>(null);
  const request = useCardRequest(session, withCard, attempt);
  const [renaming, setRenaming] = useState(false);
  // Agents without a readable history show their screen.
  const screen = session.headline ? undefined : session.terminal?.screen;
  // The summary, or the discussion as it goes: the user answers from here and follows several at once.
  const [live, setLive] = useLive(session.key);
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  /** The height the summary had: the window keeps it when it turns to its discussion, so nothing jumps. */
  const [liveHeight, setLiveHeight] = useState<number>();
  const showLive = (on: boolean) => {
    const body = box.current?.querySelector<HTMLElement>('.tile-body');
    if (on && !live && body) setLiveHeight(Math.max(body.offsetHeight, LIVE_HEIGHT));
    setLive(on);
  };
  // The size being tried while the corner is dragged, then the one the user gave.
  const columns = useContext(Columns);
  const [trying, setTrying] = useState<Size>();
  const size = trying ?? session.size;
  const span = Math.min(size?.columns ?? 1, columns);
  const height = size?.height ?? 0;
  useEffect(() => setTrying(undefined), [session.size?.columns, session.size?.height]);
  const resized = (next: Size | null) => {
    setTrying(next ?? undefined);
    void attempt(() => api.mark(session.key, { size: next }));
  };
  const beside = !screen && span >= BESIDE.columns && height >= BESIDE.height;
  const under = !screen && !beside && height >= UNDER;
  const both = beside || under;
  const talking = both || (live && !screen);
  const sending = (text: string) => {
    setOutgoing((sent) => [...sent, { at: Date.now(), text }]);
    if (!both) showLive(true);
  };
  // Where a window dragged over this one would go.
  const [drop, setDrop] = useState<Side>();
  const sideAt = (event: DragEvent): Side => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const at = (event.clientX - left) / width;
    // A window in a feature is already with others: one dropped on it joins them.
    if (session.feature) return at < 0.5 ? 'before' : 'after';
    return at < 0.3 ? 'before' : at > 0.7 ? 'after' : 'with';
  };
  const dragOver = (event: DragEvent) => {
    const moving = movingKey();
    if (!moving || moving === session.key) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'move';
    setDrop(sideAt(event));
  };
  const unsent = (text: string) => setOutgoing((sent) => sent.filter((one) => one.text !== text));
  const expand = () => onExpand(session.key, box.current?.getBoundingClientRect());
  /** A click on the summary enlarges the window; the end of a text selection there does not. */
  const read = () => {
    const selection = getSelection();
    const selecting = selection && !selection.isCollapsed && box.current?.contains(selection.anchorNode);
    if (!selecting) expand();
  };
  /** Whether the window is the one being dragged: it fades where it is, to show what moves. */
  const [lifted, setLifted] = useState(false);
  useEffect(() => {
    if (fresh) box.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [fresh]);
  return (
    <article
      ref={box}
      data-key={session.key}
      className={[
        `tile is-${status}`,
        fresh ? 'is-fresh' : '',
        props.cursor ? 'is-cursor' : '',
        size?.height ? 'is-sized' : '',
        beside ? 'is-beside' : '',
        under ? 'is-under' : '',
        drop ? `drop-${drop}` : '',
        lifted ? 'is-lifted' : '',
      ].join(' ')}
      style={{ gridColumn: span > 1 ? `span ${span}` : undefined, height: size?.height } as CSSProperties}
      onDragOver={dragOver}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)))
          setDrop(undefined);
      }}
      onDrop={(event) => {
        const moving = movingKey();
        if (!moving || moving === session.key) return;
        event.preventDefault();
        event.stopPropagation();
        setDrop(undefined);
        onDropped(moving, session, sideAt(event));
      }}
    >
      <header
        draggable={!renaming}
        onDragStart={(event) => {
          event.dataTransfer.setData('text/plain', session.key);
          event.dataTransfer.effectAllowed = 'move';
          if (box.current) event.dataTransfer.setDragImage(box.current, 20, 16);
          setMoving(session.key);
          onDrag(session);
          // After the browser took its picture of the window, which must stay plain.
          requestAnimationFrame(() => setLifted(true));
        }}
        onDragEnd={() => {
          setMoving();
          onDrag(undefined);
          setLifted(false);
        }}
      >
        <AgentLogo
          id={session.agent}
          name={nameOf(session.agent)}
          thinking={status === 'working' || departing}
        />
        <SessionTitle
          session={session}
          as="h2"
          renaming={renaming}
          onRename={() => setRenaming(true)}
          onDone={() => setRenaming(false)}
          attempt={attempt}
        />
        <div className="tile-tools">
          {!screen && !both && (
            <button
              className={`icon ${live ? 'on' : ''}`}
              title={live ? 'Revenir au résumé' : 'Suivre la discussion ici'}
              onClick={() => showLive(!live)}
            >
              {live ? <AlignLeft size={13} /> : <MessagesSquare size={13} />}
            </button>
          )}
          <button className="icon" title="Renommer" onClick={() => setRenaming(true)}>
            <Pencil size={13} />
          </button>
          <button className="icon" title="Ranger dans une feature" onClick={() => onFile(session)}>
            <FolderPlus size={13} />
          </button>
          <button
            className={`icon ${session.pinned ? 'on' : ''}`}
            title={session.pinned ? 'Détacher' : 'Épingler'}
            onClick={() => void attempt(() => api.mark(session.key, { pinned: !session.pinned }))}
          >
            <Pin size={13} />
          </button>
          <button
            className="icon"
            title={session.settled ? 'Remettre avec les autres' : 'Terminée : la ranger'}
            onClick={() => onSettle(session)}
          >
            {session.settled ? <Undo2 size={13} /> : <Check size={14} />}
          </button>
          <button className="icon" title="Agrandir" onClick={expand}>
            <Maximize2 size={13} />
          </button>
        </div>
        <StatusIcon status={status} />
      </header>
      <div className="tile-main">
        <div className="tile-body" hidden={talking && !both} onClick={read}>
          <p className="where">
            {session.project} · <time title={`Dernière activité : ${exactTime(session.lastAt)}`}>{when}</time>
            {pr && ` · PR n° ${pr.number}`}
          </p>
          {screen ? (
            <pre className="screen">
              {screen
                .filter((line) => line.trim() !== '')
                .slice(-SCREEN_LINES)
                .join('\n') || 'Démarrage…'}
            </pre>
          ) : (
            <CardView session={session} request={request} attempt={attempt} onSent={sending} />
          )}
        </div>
        {talking && (
          <div className="tile-live" style={{ height: size?.height ? undefined : liveHeight }}>
            {!both && (
              <p className="live-top">
                <span title={session.topic}>
                  {session.topic ? `📍 ${session.topic}` : `${session.project} · ${when}`}
                </span>
                <button
                  className="link"
                  title="Remet le résumé à la place de la discussion"
                  onClick={() => showLive(false)}
                >
                  Résumé
                </button>
              </p>
            )}
            <Conversation
              sessionKey={session.key}
              outgoing={outgoing}
              agent={{ id: session.agent, name: nameOf(session.agent) }}
              working={
                session.status === 'working' ? { doing: session.doing, sent: session.sent } : undefined
              }
              recent={!both}
            />
            {!both && hasAnswers(session) && (
              <div className="todo">
                <Answers session={session} attempt={attempt} onSent={sending} />
              </div>
            )}
          </div>
        )}
      </div>
      <Threads
        threads={foremost(threads, MAX_THREADS)}
        nameOf={nameOf}
        onOpen={onExpand}
        more={foremost(threads, threads.length).length - foremost(threads, MAX_THREADS).length}
        onMore={expand}
      />
      <Composer
        session={session}
        attempt={attempt}
        onExpand={expand}
        bubble={!talking}
        onSending={sending}
        onUnsent={unsent}
      />
      <Grip span={span} columns={columns} onPreview={setTrying} onDone={resized} />
    </article>
  );
}

/** Drawn again only when something it shows changes: the wall holds many windows. */
export const Tile = memo(
  TileView,
  (before, after) =>
    sameCard(before.card, after.card) &&
    before.when === after.when &&
    before.fresh === after.fresh &&
    before.cursor === after.cursor &&
    before.withCard === after.withCard &&
    before.nameOf === after.nameOf,
);
