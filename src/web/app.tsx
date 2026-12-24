import { ChevronDown } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '../shared/types.ts';
import { toggled } from './components/checklist.tsx';
import { CardsBanner } from './components/cards-banner.tsx';
import { DropBar } from './components/drop-bar.tsx';
import { FeatureBox } from './components/feature-box.tsx';
import { FeaturePicker } from './components/feature-picker.tsx';
import { Focus } from './components/focus.tsx';
import { Glide } from './components/glide.tsx';
import { NewAgent } from './components/new-agent.tsx';
import { Tile } from './components/tile.tsx';
import { TopBar } from './components/top-bar.tsx';
import { Wall } from './components/wall.tsx';
import { api } from './lib/api.ts';
import { useCockpit } from './lib/cockpit.ts';
import { letGo, useHeld, useHolding } from './lib/held.ts';
import type { Side } from './lib/moving.ts';
import { useLasting, useNow, useStored } from './lib/hooks.ts';
import {
  ago,
  awaitsUser,
  dropBeside,
  inFeatures,
  inSections,
  isCurrent,
  matches,
  spotsOf,
  toCards,
  type Card,
  type Row,
  type Spot,
} from './lib/wall.ts';

const ERROR_SHOWN = 7000;
const OFFLINE_AFTER = 2000;
const FRESH_SHOWN = 2500;
const NOTICE_SHOWN = 5000;
/** How long the offer to ask for the missing cards stays away once put off. */
const LATER = 12 * 60 * 60_000;
const isTyping = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input, textarea, select, .agent-terminal') !== null;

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
  const [dark, setDark] = useStored('dark', matchMedia('(prefers-color-scheme: dark)').matches);
  const [declined, setDeclined] = useStored('suggestions-declined', false);
  const [silent, setSilent] = useStored('standing-declined', false);
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(false);
  const [focused, setFocused] = useState<string>();
  const [creating, setCreating] = useState(false);
  /** The sessions being put under a feature: one, or two dropped on each other. */
  const [filing, setFiling] = useState<Session[]>();
  const [dragged, setDragged] = useState<Session>();
  const [error, setError] = useState<string>();
  const [fresh, setFresh] = useState<string>();
  const [notice, setNotice] = useState<string>();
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

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(undefined), NOTICE_SHOWN);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    if (!error) return;
    const timer = setTimeout(() => setError(undefined), ERROR_SHOWN);
    return () => clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // From one enlarged session to its neighbour on the wall, without going back to the wall.
      const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
      if (focused && event.altKey && step !== 0) {
        const keys = [...document.querySelectorAll<HTMLElement>('.tile[data-key]')].map(
          (tile) => tile.dataset.key,
        );
        const target = keys[keys.indexOf(focused) + step];
        event.preventDefault();
        if (target) switchTo(target);
        return;
      }
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || focused || creating || filing) return;
      if (event.key === 'n') setCreating(true);
      else if (event.key === '/') searchBox.current?.focus();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focused, creating, filing, switchTo]);

  /** Runs an action, follows it to the window where it takes place, and shows why it failed. */
  const attempt = useCallback(async (action: () => Promise<{ key: string } | undefined>) => {
    try {
      const target = await action();
      setFresh(target?.key);
      // The answer may come in another window: an enlarged one must not stay on the old conversation.
      if (target) setFocused((current) => current && target.key);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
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
  const stopFiling = useCallback(() => setFiling(undefined), []);
  const stopCreating = useCallback(() => setCreating(false), []);

  const known = state?.agents;
  const nameOf = useCallback(
    (id: string) => known?.find((agent) => agent.id === id)?.name ?? id.charAt(0).toUpperCase() + id.slice(1),
    [known],
  );
  const sessions = useMemo(() => state?.sessions ?? [], [state]);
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
  const { groups, others } = inFeatures(toCards(shown), state?.features ?? []);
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
      if (marks) void attempt(() => api.mark(key, marks));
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
  useEffect(() => {
    document.title = awaited > 0 ? `(${awaited}) Agent Cockpit` : 'Agent Cockpit';
  }, [awaited]);
  const left = awaiting.filter((key) => key !== focused && !seen?.includes(key));
  /** Shows the next session that awaits the user; after the last one, goes back to the wall. */
  const next = () => {
    const [target] = left;
    setOrigin(undefined);
    setInstant(false);
    setSeen(focused ? [...(seen ?? []), focused] : []);
    setFocused(target);
    if (target) return;
    setSeen(undefined);
    if (seen) setNotice('Tu as fait le tour des sessions qui t’attendaient.');
  };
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
    for (const key of keys) void attempt(() => api.mark(key, { feature }));
  };
  const fileOne = useCallback((session: Session) => setFiling([session]), []);
  const tile = (card: Card) => (
    <Tile
      key={card.session.key}
      card={card}
      nameOf={nameOf}
      when={ago(card.session.lastAt, now)}
      fresh={card.session.key === fresh}
      withCard={withCard}
      attempt={attempt}
      onExpand={expand}
      onFile={fileOne}
      onDrag={setDragged}
      onDropped={dropped}
    />
  );
  const passOnSuggestions = (enabled: boolean) => attempt(() => api.suggestions(enabled));
  const askStanding = (enabled: boolean) => attempt(() => api.standing(enabled));
  const focusedSession = sessions.find((session) => session.key === focused);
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
        usage={state?.usage}
        notifications={state?.notifications ?? false}
        sharing={state?.sharing ?? false}
        suggestions={state?.suggestions ?? false}
        onSuggestions={() => void passOnSuggestions(!state?.suggestions)}
        standing={state?.standing ?? false}
        onStanding={() => void askStanding(!state?.standing)}
        dark={dark}
        onTheme={() => setDark(!dark)}
        onNew={() => setCreating(true)}
        awaiting={awaited}
        onReview={next}
      />
      {claude?.installed && !claude.signedIn && (
        <div className="banner">
          <span>
            {claude.note ?? 'Connecte Claude à ton abonnement pour écrire et parler à tes sessions d’ici.'}
          </span>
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
            Connecter Claude
          </button>
        </div>
      )}
      {claude?.installed && state && !state.standing && !silent && (
        <div className="banner">
          <span>
            Demander à Claude d’écrire un résumé au début de chaque réponse : le sujet, où il en est, ce qu’il
            attend, ce que tu dois faire ? C’est lui que la tuile affichera. Cela ajoute un hook à tes
            réglages Claude Code, et environ 700 tokens par message sur ton abonnement.
          </span>
          <button className="primary" onClick={() => void askStanding(true)}>
            Activer
          </button>
          <button className="soft" onClick={() => setSilent(true)}>
            Non merci
          </button>
        </div>
      )}
      {claude?.signedIn && state && (state.standing || silent) && !state.suggestions && !declined && (
        <div className="banner">
          <span>
            Afficher ici les réponses que Claude te propose dans Claude Desktop ? Cela ajoute un hook à tes
            réglages Claude Code, sans consommer de tokens.
          </span>
          <button className="primary" onClick={() => void passOnSuggestions(true)}>
            Activer
          </button>
          <button className="soft" onClick={() => setDeclined(true)}>
            Non merci
          </button>
        </div>
      )}
      {cardless.length > 1 && now - cardsLater > LATER && (
        <CardsBanner sessions={cardless} attempt={attempt} onLater={() => setCardsLater(now)} />
      )}
      {offline && (
        <div className="banner">
          <span>Le cockpit ne répond pas. Relance-le dans son terminal :</span>
          <code>npm start</code>
        </div>
      )}
      {state?.reading && (
        <div className="banner">
          Première lecture de tes conversations : {state.reading.done} sur {state.reading.total}
        </div>
      )}
      <Glide order={`${order} ${folded.join()}`}>
        {groups.length > 0 && (
          <div className="features">
            {groups.map(({ feature, cards }) => (
              <FeatureBox
                key={feature.name}
                feature={feature}
                cards={cards}
                folded={folded.includes(`feature:${feature.name}`)}
                onFold={() => setFolded(toggled(folded, `feature:${feature.name}`))}
                onRename={(name) => void attempt(() => api.renameFeature(feature.name, name))}
                onDrop={(key) => file([key], feature.name)}
              >
                {cards.map(tile)}
              </FeatureBox>
            ))}
          </div>
        )}
        {sections.map(({ name, title, cards }) => (
          <section key={name} className={`section is-${name}`}>
            <button
              className="section-title"
              aria-expanded={!folded.includes(name)}
              onClick={() => setFolded(toggled(folded, name))}
            >
              <ChevronDown size={13} />
              {title} <b>{cards.length}</b>
            </button>
            {!folded.includes(name) && <Wall>{cards.map(tile)}</Wall>}
          </section>
        ))}
      </Glide>
      {state && shown.length === 0 && <p className="empty">Aucune fenêtre ici.</p>}
      {(all || older > 0) && search === '' && (
        <button className="soft more" onClick={() => setAll(!all)}>
          {all ? 'Revenir aux sessions du moment' : `Sessions plus anciennes (${older})`}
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
          onNext={next}
          onOpen={expand}
          attempt={attempt}
          onClose={close}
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
        <NewAgent agents={state.agents} sessions={sessions} attempt={attempt} onClose={stopCreating} />
      )}
      {notice && !error && (
        <div className="toast is-good" role="status">
          {notice}
        </div>
      )}
      {error && (
        <div className="toast" role="alert">
          {error}
        </div>
      )}
    </>
  );
}
