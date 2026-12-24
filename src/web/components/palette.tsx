import { ArrowLeft, ChevronRight, Maximize2, Pencil, Search } from 'lucide-react';
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Session } from '../../shared/types.ts';
import { useFocusBack } from '../lib/hooks.ts';
import { aboutSession, found } from '../lib/palette.ts';
import { gistOf } from '../lib/wall.ts';
import { AgentLogo } from './agent-logo.tsx';
import { Composer } from './composer.tsx';
import { StatusIcon } from './status.tsx';
import { t } from '../../shared/texts/index.ts';

const MAX_SESSIONS = 40;

/** Something the bar can do. */
export interface Command {
  name: string;
  icon: ReactNode;
  /** The key that does the same on the page. */
  shortcut?: string;
  /** Whether the bar stays open for it. */
  stays?: boolean;
  run: () => void;
}

interface Props {
  /** All sessions, those of the wall first and in its order. */
  sessions: Session[];
  commands: Command[];
  /** What can be done with a session, opening it and writing to it aside. */
  actionsOf: (session: Session) => Command[];
  nameOf: (agent: string) => string;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  onOpen: (key: string) => void;
  /** Called once a message written here has arrived, or was prepared for later. */
  onSent: (session: Session) => void;
  onQueued: (session: Session) => void;
  onClose: () => void;
}

interface Line {
  id: string;
  /** Title above it, on the first line of a group. */
  group?: string;
  content: ReactNode;
  run: () => void;
  /** Shows what else can be done with it. */
  more?: () => void;
}

/** One box to go anywhere and do anything, by keyboard: a few letters, then Enter. */
export function Palette(props: Props) {
  const { sessions, commands, actionsOf, nameOf, attempt, onOpen, onSent, onQueued, onClose } = props;
  useFocusBack();
  const [search, setSearch] = useState('');
  const [at, setAt] = useState(0);
  /** The session whose actions are shown, and whether it is being written to. */
  const [chosen, setChosen] = useState<string>();
  const [writing, setWriting] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const session = sessions.find(({ key }) => key === chosen);

  const show = (key?: string) => {
    setChosen(key);
    setWriting(false);
    setSearch('');
    setAt(0);
  };
  const lineOf = (command: Command, group?: string): Line => ({
    id: command.name,
    group,
    content: (
      <>
        <span className="palette-icon">{command.icon}</span>
        <span className="palette-name">{command.name}</span>
        {command.shortcut && <kbd>{command.shortcut}</kbd>}
      </>
    ),
    run: () => {
      if (!command.stays) onClose();
      command.run();
    },
  });
  const sessionLine = (one: Session, group?: string): Line => ({
    id: one.key,
    group,
    content: (
      <>
        <StatusIcon status={one.status} cloud={one.reach === 'cloud'} />
        <AgentLogo id={one.agent} name={nameOf(one.agent)} size={15} />
        <span className="palette-name">{one.title}</span>
        <small>{one.feature ?? one.project}</small>
        <ChevronRight size={14} />
      </>
    ),
    run: () => {
      onClose();
      onOpen(one.key);
    },
    more: () => show(one.key),
  });

  const own: Line[] = session
    ? found(
        [
          { name: t.palette.openIt, icon: <Maximize2 size={14} />, run: () => onOpen(session.key) },
          // Writing stays in the bar.
          { name: t.palette.write, icon: <Pencil size={14} />, stays: true, run: () => setWriting(true) },
          ...actionsOf(session),
        ],
        search,
        ({ name }) => [name],
      ).map((action) => lineOf(action))
    : [];
  const sessionLines = found(sessions, search, (one) => [one.title, aboutSession(one)])
    .slice(0, MAX_SESSIONS)
    .map((one, index) => sessionLine(one, index === 0 ? t.focus.sessions : undefined));
  const commandLines = found(commands, search, ({ name }) => [name]).map((command, index) =>
    lineOf(command, index === 0 ? t.palette.actions : undefined),
  );
  const lines = session ? own : [...sessionLines, ...commandLines];
  const current = lines[Math.min(at, lines.length - 1)];

  useEffect(() => {
    list.current?.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
  }, [at, search]);

  const back = () => {
    if (writing) setWriting(false);
    else if (chosen) show();
    else onClose();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // What is open under the bar must not hear its keys.
    event.stopPropagation();
    if (event.key === 'Escape') return back();
    if (writing) return;
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step !== 0 && lines.length > 0)
      setAt((Math.min(at, lines.length - 1) + step + lines.length) % lines.length);
    else if (event.key === 'Enter' && !event.nativeEvent.isComposing) current?.run();
    else if (event.key === 'Tab') current?.more?.();
    else if (event.key === 'Backspace' && search === '' && chosen) show();
    else return;
    event.preventDefault();
  };
  const gist = session && gistOf({ session, threads: [], status: session.status });

  return (
    <div
      className="backdrop is-palette"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
      onKeyDown={onKeyDown}
    >
      <div className="palette" role="dialog" aria-modal aria-label={t.palette.title}>
        {session && gist && (
          <div className="palette-session">
            <button className="icon" title={t.palette.back} onClick={back}>
              <ArrowLeft size={14} />
            </button>
            <div>
              <h1>{session.title}</h1>
              <p>
                {gist.mark} {gist.text}
              </p>
            </div>
          </div>
        )}
        {session && writing ? (
          <Composer
            session={session}
            attempt={attempt}
            onExpand={() => {
              onClose();
              onOpen(session.key);
            }}
            onSending={onClose}
            onSent={() => onSent(session)}
            onQueued={() => {
              onClose();
              onQueued(session);
            }}
            autoFocus
          />
        ) : (
          <>
            <label className="palette-search">
              <Search size={15} />
              <input
                key={chosen}
                autoFocus
                value={search}
                placeholder={session ? t.palette.whatToDo : t.palette.placeholder}
                role="combobox"
                aria-expanded
                aria-controls="palette-lines"
                aria-activedescendant={current && `palette-${lines.indexOf(current)}`}
                aria-label={t.palette.title}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setAt(0);
                }}
              />
            </label>
            <div className="palette-lines" id="palette-lines" role="listbox" ref={list}>
              {lines.map((line, index) => (
                <div key={line.id}>
                  {line.group && <h2>{line.group}</h2>}
                  <div
                    id={`palette-${index}`}
                    role="option"
                    aria-selected={line === current}
                    className={`palette-line ${line === current ? 'on' : ''}`}
                    onPointerMove={() => index !== at && setAt(index)}
                    onClick={(event) => {
                      const arrow =
                        event.target instanceof Element && event.target.closest('.lucide-chevron-right');
                      if (arrow && line.more) line.more();
                      else line.run();
                    }}
                  >
                    {line.content}
                  </div>
                </div>
              ))}
              {lines.length === 0 && <p className="palette-none">{t.page.nothingContains(search)}</p>}
            </div>
            <footer>
              <span>
                <kbd>{t.keys.enter}</kbd> {session ? t.palette.run : t.palette.open}
              </span>
              {!session && (
                <span>
                  <kbd>Tab</kbd> {t.palette.more}
                </span>
              )}
              <span>
                <kbd>{t.keys.escape}</kbd> {session ? t.palette.back : t.dialog.close}
              </span>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
