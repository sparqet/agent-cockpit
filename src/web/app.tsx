import {
  Check,
  ChevronDown,
  Clock3,
  Columns2,
  Eye,
  FolderPlus,
  Keyboard,
  ListChecks,
  Moon,
  Pin,
  Plus,
  Rows3,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Later, Session } from '../shared/types.ts';
import { toggled } from './components/checklist.tsx';
import { CardsBanner } from './components/cards-banner.tsx';
import { Desk } from './components/desk.tsx';
import { DropBar } from './components/drop-bar.tsx';
import { FeatureBox } from './components/feature-box.tsx';
import { FeaturePicker } from './components/feature-picker.tsx';
import { Focus } from './components/focus.tsx';
import { Glide } from './components/glide.tsx';
import { GroupMessage } from './components/group-message.tsx';
import { LaterPicker } from './components/later-picker.tsx';
import { NewAgent } from './components/new-agent.tsx';
import { Palette, type Command } from './components/palette.tsx';
import { SessionRow } from './components/session-row.tsx';
import { Shortcuts } from './components/shortcuts.tsx';
import { Tile } from './components/tile.tsx';
import { Toast, type Notice } from './components/toast.tsx';
import { TopBar } from './components/top-bar.tsx';
import { Wall } from './components/wall.tsx';
import awaitingIcon from './icon-awaiting.svg?url';
import restingIcon from './icon.svg?url';
import { api } from './lib/api.ts';
import { useCockpit } from './lib/cockpit.ts';
import { MAX_PANES, withPane } from './lib/desk.ts';
import { letGo, useHeld, useHolding } from './lib/held.ts';
import { isTyping } from './lib/keys.ts';
import { follow } from './lib/language.ts';
import { backWhen } from './lib/later.ts';
import type { Side } from './lib/moving.ts';
import { HELD_FOR, makeOutbox, type Answer } from './lib/outbox.ts';
import { prefersStill, rememberSent, useLasting, useNow, useStored } from './lib/hooks.ts';
import { isNew, useSeen } from './lib/seen.ts';
import {
  ago,
  awaitsUser,
  dropBeside,
  inFeatures,
  inSections,
  isCurrent,
  matches,
  neighbour,
  spotsOf,
  toCards,
  type Card,
  type Placed,
  type Row,
  type Spot,
  type Way,
} from './lib/wall.ts';
import { t } from '../shared/texts/index.ts';

const ERROR_SHOWN = 7000;
const OFFLINE_AFTER = 2000;
const FRESH_SHOWN = 2500;
const NOTICE_SHOWN = 5000;
/** Long enough to read what was done and take it back. */
const UNDO_SHOWN = 8000;
/** A wall that comes at once needs no sign that it is coming. */
const SLOW = 250;
const PLACEHOLDERS = [0, 1, 2, 3, 4, 5];
/** How long the offer to ask for the missing cards stays away once put off. */
const LATER = 12 * 60 * 60_000;
/** Where each key takes the keyboard on the wall. The arrows only once it is on a window: they scroll otherwise. */
const WAYS: Record<string, Way> = {
  j: 'right',
  k: 'left',
  ArrowRight: 'right',
  ArrowLeft: 'left',
  ArrowDown: 'down',
  ArrowUp: 'up',
};
const tileOf = (key: string) => document.querySelector<HTMLElement>(`.tile[data-key="${CSS.escape(key)}"]`);
/** The windows of the wall as they are drawn, in its order. */
function placedTiles(): Placed[] {
  return [...document.querySelectorAll<HTMLElement>('.tile[data-key]')].map((tile) => {
    const { left, top, width, height } = tile.getBoundingClientRect();
    return { key: tile.dataset.key ?? '', left, top: top + window.scrollY, width, height };
  });
}

const messageOf = (failure: unknown) => (failure instanceof Error ? failure.message : String(failure));

/** Whether a value passes a filter. Choices that match nothing present are ignored, as is no choice. */
function isChosen(value: string, chosen: string[], present: string[]): boolean {
  const active = chosen.filter((choice) => present.includes(choice));
  return active.length === 0 || active.includes(value);
}

function countBy(sessions: Session[], by: (session: Session) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const session of sessions) counts.set(by(session), (counts.get(by(session)) ?? 0) + 1);
  return counts;
}

export function App() {
  const { state, connected } = useCockpit();
  const now = useNow();
  const offline = useLasting(!connected, OFFLINE_AFTER);
  const [agents, setAgents] = useStored<string[]>('agents', []);
  const [projects, setProjects] = useStored<string[]>('projects', []);
  const [folded, setFolded] = useStored<string[]>('folded-groups', ['settled']);
  /** One line per session, for a wall that holds many. What rests is folded there until the user unfolds it. */
  const [compact, setCompact] = useStored('compact', false);
  const [foldedRows, setFoldedRows] = useStored<string[]>('folded-rows', ['ready', 'settled']);
  const [dark, setDark] = useStored('dark', matchMedia('(prefers-color-scheme: dark)').matches);
  const [declined, setDeclined] = useStored('suggestions-declined', false);
  const [silent, setSilent] = useStored('standing-declined', false);
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(false);
  const [focused, setFocused] = useState<string>();
  const [creating, setCreating] = useState(false);
  /** The sessions being put under a feature: one, or two dropped on each other. */
  const [filing, setFiling] = useState<Session[]>();
  /** The feature shown alone, the one written to, and the one an agent is being started in. */
  const [alone, setAlone] = useState<string>();
  const [writing, setWriting] = useState<string>();
  const [joining, setJoining] = useState<string>();
  /** The session being put off. */
  const [delaying, setDelaying] = useState<Session>();
  const [dragged, setDragged] = useState<Session>();
  const [error, setError] = useState<string>();
  const [fresh, setFresh] = useState<string>();
  const [notice, setNotice] = useState<Notice>();
  const [helping, setHelping] = useState(false);
  /** The bar that goes anywhere and does anything. */
  const [commanding, setCommanding] = useState(false);
  /** The sessions side by side, kept for the next time, whether they are on screen, and the one in use. */
  const [panes, setPanes] = useStored<string[]>('side-by-side', []);
  const [desk, setDesk] = useState(false);
  const [pane, setPane] = useState<string>();
  /** The window the keyboard is on, when the user goes through the wall with it. */
  const [cursor, setCursor] = useState<string>();
  /** Where the enlarged window comes from, when it comes from the wall. */
  const [origin, setOrigin] = useState<DOMRect>();
  const [instant, setInstant] = useState(false);
  /** From one enlarged session to another, in place. */
  const switchTo = useCallback((key: string) => {
    setOrigin(undefined);
    setInstant(true);
    setSeen(undefined);
    setFocused(key);
  }, []);
  /** Taking stock: the sessions that await the user, one after the other. Holds the ones already seen. */
  const [seen, setSeen] = useState<string[]>();
  const [cardsLater, setCardsLater] = useStored('cards-later', 0);
  const searchBox = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  }, [dark]);

  useEffect(() => {
    if (!fresh) return;
    const timer = setTimeout(() => setFresh(undefined), FRESH_SHOWN);
    return () => clearTimeout(timer);
  }, [fresh]);

  // Said once the cockpit is back, since its silence was said too.
  const wasOffline = useRef(false);
  useEffect(() => {
    if (wasOffline.current && !offline) setNotice({ text: t.page.answersAgain });
    wasOffline.current = offline;
  }, [offline]);

  // A session that went away while it was enlarged leaves the wall in front.
  const enlarged = desk || (state?.sessions.some(({ key }) => key === focused) ?? false);
  const asking =
    creating ||
    commanding ||
    filing !== undefined ||
    helping ||
    writing !== undefined ||
    delaying !== undefined;
  const create = useCallback((feature?: string) => {
    setJoining(feature);
    setCreating(true);
  }, []);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey && !event.altKey && !event.shiftKey && event.key === 'k') {
        event.preventDefault();
        if (!asking) setCommanding(true);
        return;
      }
      if (event.metaKey && event.key === 'z' && !isTyping(event.target) && takeBack.current()) {
        event.preventDefault();
        return;
      }
      // From one enlarged session to its neighbour on the wall, without going back to the wall.
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      if (focused && event.altKey && step !== 0 && !asking) {
        event.preventDefault();
        // While taking stock, down goes to the next session that awaits the user.
        if (step === 1 && seen) return goNext.current();
        const keys = [...document.querySelectorAll<HTMLElement>('.tile[data-key]')].map(
          (tile) => tile.dataset.key,
        );
        const target = keys[keys.indexOf(focused) + step];
        if (target) switchTo(target);
        return;
      }
      const busy = enlarged || asking;
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || busy) return;
      if (event.key === 'n') create(alone);
      else if (event.key === '/') searchBox.current?.focus();
      else if (event.key === '?') setHelping(true);
      else if (event.key === 'c') setCompact(!compact);
      else if (event.key === 'b' && cursor === undefined) openDesk();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  /** Runs an action, marks the window where it takes place, and shows why it failed. */
  const attempt = useCallback(async (action: () => Promise<{ key: string } | undefined>) => {
    try {
      const target = await action();
      setFresh(target?.key);
      return true;
    } catch (failure) {
      setError(messageOf(failure));
      return false;
    }
  }, []);
  const close = useCallback(() => {
    setFocused(undefined);
    setSeen(undefined);
  }, []);
  const expand = useCallback((key: string, from?: DOMRect) => {
    setOrigin(from);
    setInstant(false);
    setSeen(undefined);
    setFocused(key);
  }, []);
  /** Shows sessions side by side: those given, or the last ones that were. */
  const openDesk = (keys = panes, inUse = keys[0]) => {
    setPanes(keys);
    setPane(inUse);
    setDesk(true);
    setFocused(undefined);
    setSeen(undefined);
  };
  /** Side by side with others: the ones it was with, or the ones the user chooses next. */
  const beside = (key: string) =>
    openDesk(desk ? withPane(panes, key, pane) : panes.includes(key) ? panes : [key], key);
  const besideNow = useRef(beside);
  useEffect(() => {
    besideNow.current = beside;
  });
  const openBeside = useCallback((key: string) => besideNow.current(key), []);
  const closeDesk = useCallback(() => setDesk(false), []);
  const stopCommanding = useCallback(() => setCommanding(false), []);
  const stopFiling = useCallback(() => setFiling(undefined), []);
  const stopCreating = useCallback(() => setCreating(false), []);
  const stopWriting = useCallback(() => setWriting(undefined), []);
  const stopDelaying = useCallback(() => setDelaying(undefined), []);
  const stopHelping = useCallback(() => setHelping(false), []);
  const closeNotice = useCallback(() => setNotice(undefined), []);
  const closeError = useCallback(() => setError(undefined), []);
  /** Puts a session with the finished ones, with a way back: its window leaves the wall at once. */
  const settle = useCallback(
    ({ key, title, status, settled }: Session) => {
      // News from a session brings it back on the wall: one at work would not leave it.
      if (!settled && status === 'working')
        return setNotice({
          text: t.page.stillWorking(title),
          aside: true,
        });
      const put = (to: boolean) => attempt(() => api.mark(key, { settled: to }));
      void put(!settled).then((done) => {
        if (done && !settled) setNotice({ text: t.page.putAway(title), undo: () => void put(false) });
      });
    },
    [attempt],
  );

  /** Asks when to come back to a session. One that is put off comes back at once instead. */
  const delay = useCallback(
    (session: Session) => {
      if (session.later) void attempt(() => api.mark(session.key, { later: null }));
      else setDelaying(session);
    },
    [attempt],
  );

  const known = state?.agents;
  const nameOf = useCallback(
    (id: string) => known?.find((agent) => agent.id === id)?.name ?? id.charAt(0).toUpperCase() + id.slice(1),
    [known],
  );
  const sessions = useMemo(() => state?.sessions ?? [], [state]);
  const language = state?.locale;
  useEffect(() => {
    if (language) follow(language);
  }, [language]);

  // The wall by keyboard: from a window to the next, then what the pointer would do there.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const busy = enlarged || asking;
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || event.altKey || busy) return;
      const go = (way: Way, from = cursor) => {
        const next = neighbour(placedTiles(), from, way);
        setCursor(next);
        const behavior = prefersStill() ? 'auto' : 'smooth';
        if (next) tileOf(next)?.scrollIntoView({ block: 'nearest', behavior });
        return next;
      };
      const way = WAYS[event.key];
      const session = sessions.find(({ key }) => key === cursor);
      const tile = cursor === undefined ? null : tileOf(cursor);
      if (way && (cursor !== undefined || event.key.length === 1)) go(way);
      else if (event.key === 'Escape' && cursor === undefined && alone !== undefined) setAlone(undefined);
      else if (!session || !tile) return;
      else if (event.key === 'Escape') setCursor(undefined);
      else if (event.key === 'Enter') {
        // On a button, Enter presses it.
        if (event.target instanceof Element && event.target.closest('button, a, summary')) return;
        expand(session.key, tile.getBoundingClientRect());
      } else if (event.key === 'r') {
        const box = tile.querySelector('textarea');
        if (box) box.focus();
        else expand(session.key, tile.getBoundingClientRect());
      } else if (event.key === 'p') {
        void attempt(() => api.mark(session.key, { pinned: !session.pinned }));
      } else if (event.key === 't') {
        // The keyboard goes on to its neighbour: the window is about to leave.
        if (session.status !== 'working' && go('right') === cursor) go('left');
        settle(session);
      } else if (event.key === 'l') {
        delay(session);
      } else if (event.key === 'b') {
        openBeside(session.key);
      } else return;
      event.preventDefault();
    };
    // A click says where the user is: the keyboard's mark would say otherwise.
    const onPointer = () => setCursor(undefined);
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointer);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointer);
    };
  }, [alone, asking, attempt, cursor, delay, enlarged, expand, openBeside, sessions, settle]);
  const current = sessions.filter((session) => all || search !== '' || isCurrent(session, now));
  const older = sessions.length - current.length;
  const agentCounts = countBy(current, (session) => session.agent);
  const projectNames = [...countBy(current, (session) => session.project).keys()];
  const shown = current.filter(
    (session) =>
      isChosen(session.agent, agents, [...agentCounts.keys()]) &&
      isChosen(session.project, projects, projectNames) &&
      (search === '' || matches(session, search)),
  );
  const split = inFeatures(toCards(shown), state?.features ?? []);
  // A feature that emptied, or that the filters hide, gives the wall back.
  const only = split.groups.filter(({ feature }) => feature.name === alone);
  const isAlone = only.length > 0;
  const groups = isAlone ? only : split.groups;
  const others = isAlone ? [] : split.others;
  const outOfSight = isAlone
    ? [
        ...split.groups.filter((group) => group !== only[0]).flatMap(({ cards }) => cards),
        ...split.others,
      ].filter((card) => awaitsUser(card) && !card.session.settled).length
    : 0;
  useSeen();
  const held = useHeld();
  const sections = inSections(others, held);
  // The wall as it is shown, for the windows held where they are and the ones dropped beside another.
  const spots = useRef<ReadonlyMap<string, Spot>>(new Map());
  const rows = useRef<Row[]>([]);
  useEffect(() => {
    spots.current = spotsOf(sections);
    rows.current = [
      ...groups.map(({ feature, cards }) => ({ feature: feature.name, cards })),
      ...sections.map(({ name, cards }) => ({ section: name, cards })),
    ];
  });
  useHolding(spots);
  const dropped = useCallback(
    (key: string, on: Session, side: Side) => {
      const moved = rows.current.flatMap(({ cards }) => cards).find(({ session }) => session.key === key);
      const row = rows.current.find(({ cards }) => cards.some(({ session }) => session.key === on.key));
      if (!moved || !row) return;
      letGo(key, on.key);
      if (side === 'with') return setFiling([on, moved.session]);
      const marks = dropBeside(row, key, on.key, side);
      // Moved among the others by hand, a session that was put off is back.
      const back = moved.session.later && row.section !== 'later' ? { later: null } : {};
      if (marks) void attempt(() => api.mark(key, { ...marks, ...back }));
    },
    [attempt],
  );
  const order = [...groups, ...sections]
    .map(({ cards }) => cards.map(({ session }) => `${session.key}/${session.size?.columns ?? 1}`).join())
    .join('|');
  // In the order of the wall, so that the next one is the one the eye expects.
  const awaiting = [...groups, ...sections.filter(({ name }) => name !== 'settled')]
    .flatMap(({ cards }) => cards)
    .filter(awaitsUser)
    .map(({ session }) => session.key);
  const awaited = awaiting.length;
  const rail = [
    ...groups.map(({ feature, cards }) => ({ title: feature.name, cards })),
    ...sections.map(({ title, cards }) => ({ title, cards })),
  ];
  // The tab says that someone waits, for when the page is behind others.
  useEffect(() => {
    document.title = awaited > 0 ? `(${awaited}) Agent Cockpit` : 'Agent Cockpit';
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (icon) icon.href = awaited > 0 ? awaitingIcon : restingIcon;
  }, [awaited]);
  const focusedSession = sessions.find((session) => session.key === focused);
  const left = awaiting.filter((key) => key !== focused && !seen?.includes(key));
  /** Shows the next session that awaits the user; after the last one, goes back to the wall. Says what was done. */
  const next = (done?: Notice) => {
    const [target] = left;
    setOrigin(undefined);
    setInstant(false);
    setSeen(focused ? [...(seen ?? []), focused] : []);
    setDesk(false);
    setFocused(target);
    if (!target) setSeen(undefined);
    if (done) setNotice(done);
    else if (!target && seen) setNotice({ text: t.page.reviewed });
  };
  const deliver = async ({ key, message }: Answer) => {
    setNotice((shown) => (shown?.answers === key ? undefined : shown));
    rememberSent(key, message);
    try {
      setFresh((await api.send(key, message)).key);
    } catch (failure) {
      setError(t.page.notSent(titleOf(key), messageOf(failure)));
      // It awaits the user again.
      setSeen((before) => before?.filter((one) => one !== key));
    }
  };
  const delivering = useRef(deliver);
  const [outbox] = useState(() => makeOutbox((answer) => void delivering.current(answer)));
  /** Goes back to the session whose answer has not left yet. Tells whether there was one. */
  const undoAnswer = () => {
    const answer = outbox.takeBack();
    if (!answer) return false;
    setNotice(undefined);
    setOrigin(undefined);
    setInstant(true);
    setSeen((before) => before?.filter((key) => key !== answer.key) ?? []);
    setFocused(answer.key);
    return true;
  };
  /** Gives the enlarged session its answer and goes on: it leaves in a moment, unless the user takes it back. */
  const answerAndGo = (message: string) => {
    if (!focusedSession) return;
    const { key, title, choices } = focusedSession;
    const label = choices.find((choice) => choice.message === message)?.label ?? message;
    outbox.hold({ key, message });
    next({ text: t.page.answering(label, title), answers: key, undo: () => void undoAnswer() });
  };
  const onScreen = useRef(focused);
  const goNext = useRef(next);
  const takeBack = useRef(undoAnswer);
  useEffect(() => {
    delivering.current = deliver;
    onScreen.current = focused;
    goNext.current = next;
    takeBack.current = undoAnswer;
  });
  useEffect(() => {
    window.addEventListener('pagehide', outbox.flush);
    return () => window.removeEventListener('pagehide', outbox.flush);
  }, [outbox]);
  const withCard = state?.standing ?? false;
  const cardless = shown.filter(
    ({ agent, topic, settled, status, reach, choices }) =>
      withCard &&
      agent === 'claude' &&
      !topic &&
      !settled &&
      (status === 'done' || status === 'idle') &&
      (reach === 'desktop' || reach === 'direct') &&
      choices.length === 0,
  );
  const file = (keys: string[], feature: string | null) => {
    setFiling(undefined);
    for (const key of keys)
      void attempt(() => api.mark(key, feature === null ? { feature } : { feature, later: null }));
  };
  const titleOf = (key: string) => sessions.find((session) => session.key === key)?.title ?? '…';
  const putOff = ({ key, title }: Session, later: Later) => {
    setDelaying(undefined);
    void attempt(() => api.mark(key, { later })).then((done) => {
      if (!done) return;
      setNotice({
        text: t.later.done(title),
        undo: () => void attempt(() => api.mark(key, { later: null })),
      });
      // Put off while enlarged: the user is done with it for now.
      if (focused !== key) return;
      if (seen) next();
      else close();
    });
  };
  /** Takes a feature made by mistake away: its sessions stay on the wall. */
  const undoFeature = (name: string) =>
    void attempt(async () => {
      const { keys } = await api.undoFeature(name);
      if (alone === name) setAlone(undefined);
      setNotice({ text: t.feature.undone(name), undo: () => file(keys, name) });
      return undefined;
    });
  const written = split.groups.find(({ feature }) => feature.name === writing);
  const fileOne = useCallback((session: Session) => setFiling([session]), []);
  const tile = (card: Card) => {
    const { key, lastAt, later } = card.session;
    const shared = {
      card,
      nameOf,
      when: ago(lastAt, now),
      fresh: key === fresh,
      cursor: key === cursor,
      comesBack: later && backWhen(later, now, titleOf),
      attempt,
      onExpand: expand,
      onBeside: openBeside,
      onFile: fileOne,
      onSettle: settle,
      onLater: delay,
      onDrag: setDragged,
      onDropped: dropped,
    };
    return compact ? (
      <SessionRow key={key} {...shared} />
    ) : (
      <Tile key={key} {...shared} withCard={withCard} />
    );
  };
  const isFolded = (name: string) => (compact ? foldedRows : folded).includes(name);
  const fold = (name: string) =>
    compact ? setFoldedRows(toggled(foldedRows, name)) : setFolded(toggled(folded, name));
  /** The cockpit cannot replace itself while it runs: the user gets the command, and where to type it. */
  const takeUpdate = () => {
    const command = state?.update?.command;
    if (!command) return;
    void navigator.clipboard.writeText(command).then(
      () => setNotice({ text: t.page.commandCopied, aside: true }),
      () => setNotice({ text: t.page.typeCommand(command), aside: true }),
    );
  };
  /** A setting changed from the page: its failure is said, like any other. */
  const set = (change: () => Promise<unknown>) => void attempt(async () => void (await change()));
  const loading = useLasting(!state, SLOW);
  const narrowed =
    search !== '' ||
    agents.some((id) => agentCounts.has(id)) ||
    projects.some((name) => projectNames.includes(name));
  const showAll = () => {
    setSearch('');
    setAgents([]);
    setProjects([]);
  };
  const passOnSuggestions = (enabled: boolean) => attempt(() => api.suggestions(enabled));
  const askStanding = (enabled: boolean) => attempt(() => api.standing(enabled));
  /** Same as attempt, for the enlarged session, which the user may have left when the action ends. */
  const attemptHere = (action: () => Promise<{ key: string } | undefined>) =>
    attempt(async () => {
      try {
        const target = await action();
        // The answer may come in another window, which then takes its place.
        if (target) setFocused((current) => (current === focused ? target.key : current));
        return target;
      } catch (failure) {
        if (focused === undefined || onScreen.current === focused) throw failure;
        // It awaits the user again, and the message must say which session it is about.
        setSeen((before) => before?.filter((key) => key !== focused));
        throw new Error(t.page.notSent(titleOf(focused), messageOf(failure)), { cause: failure });
      }
    });
  const onDesk = panes.flatMap((key) => sessions.find((session) => session.key === key) ?? []);
  const leaveDesk = (key: string) => {
    const others = panes.filter((one) => one !== key);
    setPanes(others);
    if (pane === key) setPane(others[0]);
    if (others.length === 0) setDesk(false);
  };
  const attemptIn = (key: string) => (action: () => Promise<{ key: string } | undefined>) =>
    attempt(async () => {
      const target = await action();
      if (target && target.key !== key) setPanes(panes.map((one) => (one === key ? target.key : one)));
      return target;
    });
  const inOrder = rail.flatMap(({ cards }) => cards.map(({ session }) => session));
  const icon = 14;
  const commands: Command[] = [
    ...(awaited > 0 ? [{ name: t.bar.review, icon: <ListChecks size={icon} />, run: () => next() }] : []),
    { name: t.common.newAgent, icon: <Plus size={icon} />, shortcut: 'N', run: () => create(alone) },
    {
      name: compact ? t.bar.tiles : t.bar.compact,
      icon: <Rows3 size={icon} />,
      shortcut: 'C',
      run: () => setCompact(!compact),
    },
    { name: t.desk.title, icon: <Columns2 size={icon} />, shortcut: 'B', run: () => openDesk() },
    ...split.groups.map(({ feature }) => ({
      name: t.palette.onlyFeature(feature.name),
      icon: <Eye size={icon} />,
      run: () => setAlone(feature.name),
    })),
    ...(isAlone ? [{ name: t.feature.all, icon: <Eye size={icon} />, run: () => setAlone(undefined) }] : []),
    { name: t.bar.dark, icon: <Moon size={icon} />, run: () => setDark(!dark) },
    { name: t.bar.shortcuts, icon: <Keyboard size={icon} />, shortcut: '?', run: () => setHelping(true) },
  ];
  const actionsOf = (session: Session): Command[] => [
    {
      name: t.keys.beside,
      icon: <Columns2 size={icon} />,
      shortcut: 'B',
      run: () => openBeside(session.key),
    },
    {
      name: session.settled ? t.tile.putBack : t.tile.putAway,
      icon: session.settled ? <Undo2 size={icon} /> : <Check size={icon} />,
      shortcut: 'T',
      run: () => settle(session),
    },
    {
      name: session.later ? t.later.takeBack : t.palette.later,
      icon: <Clock3 size={icon} />,
      shortcut: 'L',
      run: () => delay(session),
    },
    {
      name: session.pinned ? t.tile.unpin : t.tile.pin,
      icon: <Pin size={icon} />,
      shortcut: 'P',
      run: () => void attempt(() => api.mark(session.key, { pinned: !session.pinned })),
    },
    { name: t.tile.putInFeature, icon: <FolderPlus size={icon} />, run: () => fileOne(session) },
  ];
  const claude = state?.agents.find((agent) => agent.id === 'claude');

  return (
    <>
      <TopBar
        agents={[...agentCounts]
          .map(([id, count]) => ({ id, name: nameOf(id), count }))
          .sort((a, b) => a.name.localeCompare(b.name))}
        chosenAgents={agents}
        onAgents={setAgents}
        projects={projectNames.sort((a, b) => a.localeCompare(b))}
        chosenProjects={projects}
        onProjects={setProjects}
        search={search}
        onSearch={setSearch}
        searchBox={searchBox}
        unreachable={(state?.unreachable ?? []).map((id) => ({ id, name: nameOf(id) }))}
        usage={state?.usage}
        notifications={state?.notifications ?? false}
        onNotifications={() => set(() => api.notifications(!state?.notifications))}
        sharing={state?.sharing ?? false}
        onSharing={() => set(() => api.sharing(!state?.sharing))}
        onShortcuts={() => setHelping(true)}
        commit={state?.commit}
        update={state?.update?.commit}
        onUpdate={takeUpdate}
        suggestions={state?.suggestions ?? false}
        onSuggestions={() => void passOnSuggestions(!state?.suggestions)}
        standing={state?.standing ?? false}
        onStanding={() => void askStanding(!state?.standing)}
        onLanguage={(language) => set(() => api.language(language))}
        dark={dark}
        onTheme={() => setDark(!dark)}
        onNew={() => create(isAlone ? alone : undefined)}
        awaiting={awaited}
        onReview={() => next()}
        compact={compact}
        onCompact={() => setCompact(!compact)}
        onDesk={() => openDesk()}
        onCommand={() => setCommanding(true)}
      />
      {claude?.installed && !claude.signedIn && (
        <div className="banner">
          <span>{claude.note ?? t.page.connectClaudeWhy}</span>
          <button
            className="soft"
            onClick={() =>
              void attempt(async () => {
                const target = await api.signIn('claude');
                setFocused(target.key);
                return target;
              })
            }
          >
            {t.page.connectClaude}
          </button>
        </div>
      )}
      {claude?.installed && state && !state.standing && !silent && (
        <div className="banner">
          <span>{t.page.offerSummaries}</span>
          <button className="primary" onClick={() => void askStanding(true)}>
            {t.common.turnOn}
          </button>
          <button className="soft" onClick={() => setSilent(true)}>
            {t.common.noThanks}
          </button>
        </div>
      )}
      {claude?.signedIn && state && (state.standing || silent) && !state.suggestions && !declined && (
        <div className="banner">
          <span>{t.page.offerSuggestions}</span>
          <button className="primary" onClick={() => void passOnSuggestions(true)}>
            {t.common.turnOn}
          </button>
          <button className="soft" onClick={() => setDeclined(true)}>
            {t.common.noThanks}
          </button>
        </div>
      )}
      {cardless.length > 1 && now - cardsLater > LATER && (
        <CardsBanner sessions={cardless} attempt={attempt} onLater={() => setCardsLater(now)} />
      )}
      {offline && (
        <div className="banner">
          <span>{t.page.offline}</span>
          <code>npm start</code>
        </div>
      )}
      {state?.reading && (
        <div className="banner">{t.page.firstRead(t.common.of(state.reading.done, state.reading.total))}</div>
      )}
      <div className={compact ? 'is-compact' : undefined}>
        <Glide order={`${order} ${folded.join()} ${compact ? foldedRows.join() : ''}`}>
          {groups.length > 0 && (
            <div className="features">
              {groups.map(({ feature, cards }) => (
                <FeatureBox
                  key={feature.name}
                  feature={feature}
                  cards={cards}
                  folded={isFolded(`feature:${feature.name}`)}
                  onFold={() => fold(`feature:${feature.name}`)}
                  onRename={(name) => {
                    void attempt(() => api.renameFeature(feature.name, name));
                    if (alone === feature.name) setAlone(name.trim());
                  }}
                  alone={isAlone}
                  elsewhere={outOfSight}
                  onAlone={() => setAlone(isAlone ? undefined : feature.name)}
                  onAdd={() => create(feature.name)}
                  onWrite={() => setWriting(feature.name)}
                  onBeside={() => openDesk(cards.slice(0, MAX_PANES).map(({ session }) => session.key))}
                  onUndo={() => undoFeature(feature.name)}
                  onDrop={(key) => file([key], feature.name)}
                >
                  {cards.map(tile)}
                </FeatureBox>
              ))}
            </div>
          )}
          {sections.map(({ name, title, cards }) => (
            <section key={name} className={`section is-${name}`}>
              <button className="section-title" aria-expanded={!isFolded(name)} onClick={() => fold(name)}>
                <ChevronDown size={13} />
                {title} <b>{cards.length}</b>
                {isFolded(name) && cards.some(({ session }) => isNew(session)) && (
                  <i className="new-dot" title={t.news.mark} />
                )}
              </button>
              {!isFolded(name) && <Wall>{cards.map(tile)}</Wall>}
            </section>
          ))}
        </Glide>
      </div>
      {loading && !offline && (
        <section className="section" aria-busy aria-label={t.page.loading}>
          <div className="wall">
            {PLACEHOLDERS.map((index) => (
              <div key={index} className="tile is-skeleton">
                <i />
                <i />
                <i />
                <i />
              </div>
            ))}
          </div>
        </section>
      )}
      {state && shown.length === 0 && (
        <div className="empty-wall">
          <h2>{narrowed ? t.page.noMatch : t.page.noSession}</h2>
          <p>
            {search !== ''
              ? t.page.nothingContains(search)
              : narrowed
                ? t.page.nothingChosen
                : t.page.howToBegin}
          </p>
          {narrowed ? (
            <button className="soft" onClick={showAll}>
              {t.common.showAll}
            </button>
          ) : (
            <button className="primary" onClick={() => create()}>
              <Plus size={15} /> {t.common.newAgent}
            </button>
          )}
        </div>
      )}
      {(all || older > 0) && search === '' && !isAlone && (
        <button className="soft more" onClick={() => setAll(!all)}>
          {all ? t.page.backToCurrent : t.page.older(older)}
        </button>
      )}
      {focusedSession && (
        <Focus
          key={focusedSession.key}
          session={focusedSession}
          threads={sessions.filter(({ key }) => focusedSession.leads.some((lead) => lead.key === key))}
          opener={sessions.find(
            ({ agent, leads }) =>
              agent === focusedSession.agent && leads.some((lead) => lead.key === focusedSession.key),
          )}
          nameOf={nameOf}
          withCard={withCard}
          origin={origin}
          instant={instant}
          rail={rail}
          onSwitch={switchTo}
          review={seen && { rank: seen.length + 1, total: seen.length + left.length + 1 }}
          others={left.length}
          onNext={() => next()}
          onAnswer={answerAndGo}
          onBeside={(key) => (key ? openDesk([focusedSession.key, key], key) : beside(focusedSession.key))}
          covered={asking}
          onOpen={expand}
          attempt={attemptHere}
          onSettle={settle}
          onLater={delay}
          onClose={close}
        />
      )}
      {desk && !focusedSession && (
        <Desk
          sessions={onDesk}
          rail={rail}
          inUse={pane}
          onUse={setPane}
          onAdd={(key) => {
            setPanes(
              withPane(
                onDesk.map((session) => session.key),
                key,
                pane,
              ),
            );
            setPane(key);
          }}
          onRemove={leaveDesk}
          onEnlarge={(key) => {
            setDesk(false);
            switchTo(key);
          }}
          nameOf={nameOf}
          attemptIn={attemptIn}
          onSettle={(session) => {
            settle(session);
            if (!session.settled && session.status !== 'working') leaveDesk(session.key);
          }}
          onLater={delay}
          covered={asking}
          onClose={closeDesk}
        />
      )}
      {dragged && (
        <DropBar
          session={dragged}
          onNew={() => setFiling([dragged])}
          onOut={() => file([dragged.key], null)}
        />
      )}
      {filing && (
        <FeaturePicker
          sessions={filing}
          features={state?.features ?? []}
          onChoose={(name) =>
            file(
              filing.map(({ key }) => key),
              name,
            )
          }
          onClose={stopFiling}
        />
      )}
      {creating && state && (
        <NewAgent
          agents={state.agents}
          sessions={sessions}
          feature={joining}
          attempt={attemptHere}
          onClose={stopCreating}
        />
      )}
      {written && (
        <GroupMessage
          feature={written.feature.name}
          cards={written.cards}
          nameOf={nameOf}
          attempt={attempt}
          onClose={stopWriting}
        />
      )}
      {delaying && (
        <LaterPicker
          session={delaying}
          working={sessions.filter(({ status }) => status === 'working')}
          now={now}
          nameOf={nameOf}
          onChoose={(later) => putOff(delaying, later)}
          onClose={stopDelaying}
        />
      )}
      {commanding && (
        <Palette
          sessions={[...inOrder, ...sessions.filter((session) => !inOrder.includes(session))]}
          commands={commands}
          actionsOf={actionsOf}
          nameOf={nameOf}
          attempt={attempt}
          onOpen={(key) => {
            setDesk(false);
            expand(key, tileOf(key)?.getBoundingClientRect());
          }}
          onSent={({ title }) => setNotice({ text: t.page.sentTo(title) })}
          onQueued={({ title }) => setNotice({ text: t.page.keptFor(title) })}
          onClose={stopCommanding}
        />
      )}
      {helping && <Shortcuts onClose={stopHelping} />}
      {notice && !error && (
        <Toast
          kind="good"
          notice={notice}
          lasts={notice.answers ? HELD_FOR : notice.undo ? UNDO_SHOWN : NOTICE_SHOWN}
          onClose={closeNotice}
        />
      )}
      {error && <Toast kind="error" notice={{ text: error }} lasts={ERROR_SHOWN} onClose={closeError} />}
    </>
  );
}
