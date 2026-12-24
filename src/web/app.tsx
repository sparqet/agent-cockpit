import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Focus } from './components/focus.tsx';
import { NewAgent } from './components/new-agent.tsx';
import { Tile } from './components/tile.tsx';
import { TopBar } from './components/top-bar.tsx';
import { api } from './lib/api.ts';
import { useCockpit } from './lib/cockpit.ts';
import { useNow, useStored } from './lib/hooks.ts';
import { arrange, FILTERS, inSections, isCurrent, matches, type Filter } from './lib/wall.ts';

const ERROR_SHOWN = 7000;
const FRESH_SHOWN = 2500;
const isTyping = (target: EventTarget | null) =>
  target instanceof Element && target.closest('input, textarea, select, .agent-terminal') !== null;

export function App() {
  const { state, connected } = useCockpit();
  const now = useNow();
  const [filter, setFilter] = useStored<Filter>('filter', 'all');
  const [project, setProject] = useStored('project', '');
  const [dark, setDark] = useStored('dark', matchMedia('(prefers-color-scheme: dark)').matches);
  const [search, setSearch] = useState('');
  const [all, setAll] = useState(false);
  const [focused, setFocused] = useState<string>();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();
  const [fresh, setFresh] = useState<string>();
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
    if (!error) return;
    const timer = setTimeout(() => setError(undefined), ERROR_SHOWN);
    return () => clearTimeout(timer);
  }, [error]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.metaKey || event.ctrlKey || focused || creating) return;
      if (event.key === 'n') setCreating(true);
      else if (event.key === '/') searchBox.current?.focus();
      else return;
      event.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focused, creating]);

  /** Runs an action, points to the window where it takes place, and shows why it failed. */
  const attempt = useCallback(async (action: () => Promise<{ key: string } | undefined>) => {
    try {
      const target = await action();
      setFresh(target?.key);
      return true;
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
      return false;
    }
  }, []);
  const close = useCallback(() => setFocused(undefined), []);
  const stopCreating = useCallback(() => setCreating(false), []);

  const sessions = useMemo(() => state?.sessions ?? [], [state]);
  const projects = useMemo(
    () => [...new Set(sessions.map((session) => session.project))].sort((a, b) => a.localeCompare(b)),
    [sessions],
  );
  // A project can leave the list; its filter must not leave the wall empty for no visible reason.
  const activeProject = projects.includes(project) ? project : '';
  const inProject = sessions.filter((session) => !activeProject || session.project === activeProject);
  const wall = inProject.filter((session) => all || search !== '' || isCurrent(session, now));
  const older = inProject.length - wall.length;
  const count = (name: Exclude<Filter, 'all'>) =>
    wall.filter((session) => FILTERS[name].includes(session.status)).length;
  const counts = {
    all: wall.length,
    attention: count('attention'),
    working: count('working'),
    done: count('done'),
  };
  const shown = arrange(
    wall.filter(
      (session) =>
        (filter === 'all' || FILTERS[filter].includes(session.status)) &&
        (search === '' || matches(session, search)),
    ),
  );
  const names = new Map(state?.agents.map((agent) => [agent.id, agent.name]));
  const nameOf = (agent: string) => names.get(agent) ?? agent.charAt(0).toUpperCase() + agent.slice(1);
  const focusedSession = sessions.find((session) => session.key === focused);
  const claude = state?.agents.find((agent) => agent.id === 'claude');

  return (
    <>
      <TopBar
        counts={counts}
        filter={filter}
        onFilter={setFilter}
        projects={projects}
        project={activeProject}
        onProject={setProject}
        search={search}
        onSearch={setSearch}
        searchBox={searchBox}
        usage={state?.usage}
        notifications={state?.notifications ?? false}
        dark={dark}
        onTheme={() => setDark(!dark)}
        onNew={() => setCreating(true)}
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
      {state && !connected && (
        <div className="banner">Le cockpit ne répond plus. Relance-le pour continuer.</div>
      )}
      {state?.reading && (
        <div className="banner">
          Première lecture de tes conversations : {state.reading.done} sur {state.reading.total}
        </div>
      )}
      {inSections(shown).map(({ name, title, sessions: group }) => (
        <section key={name} className={`section is-${name}`}>
          <h1>
            {title} <b>{group.length}</b>
          </h1>
          <div className="wall">
            {group.map((session) => (
              <Tile
                key={session.key}
                session={session}
                agentName={nameOf(session.agent)}
                now={now}
                fresh={session.key === fresh}
                attempt={attempt}
                onExpand={() => setFocused(session.key)}
              />
            ))}
          </div>
        </section>
      ))}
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
          agentName={nameOf(focusedSession.agent)}
          attempt={attempt}
          onClose={close}
        />
      )}
      {creating && state && (
        <NewAgent agents={state.agents} sessions={sessions} attempt={attempt} onClose={stopCreating} />
      )}
      {error && (
        <div className="toast" role="alert">
          {error}
        </div>
      )}
    </>
  );
}
