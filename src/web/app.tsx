import { ChevronDown } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '../shared/types.ts';
import { toggled } from './components/checklist.tsx';
import { Focus } from './components/focus.tsx';
import { NewAgent } from './components/new-agent.tsx';
import { Tile } from './components/tile.tsx';
import { TopBar } from './components/top-bar.tsx';
import { api } from './lib/api.ts';
import { useCockpit } from './lib/cockpit.ts';
import { useNow, useStored } from './lib/hooks.ts';
import { inSections, isCurrent, matches, toCards } from './lib/wall.ts';

const ERROR_SHOWN = 7000;
const FRESH_SHOWN = 2500;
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
  const [agents, setAgents] = useStored<string[]>('agents', []);
  const [projects, setProjects] = useStored<string[]>('projects', []);
  const [folded, setFolded] = useStored<string[]>('folded', []);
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
  const names = new Map(state?.agents.map((agent) => [agent.id, agent.name]));
  const nameOf = (agent: string) => names.get(agent) ?? agent.charAt(0).toUpperCase() + agent.slice(1);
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
      {inSections(toCards(shown)).map(({ name, title, cards }) => (
        <section key={name} className={`section is-${name}`}>
          <button
            className="section-title"
            aria-expanded={!folded.includes(name)}
            onClick={() => setFolded(toggled(folded, name))}
          >
            <ChevronDown size={13} />
            {title} <b>{cards.length}</b>
          </button>
          {!folded.includes(name) && (
            <div className="wall">
              {cards.map((card) => (
                <Tile
                  key={card.session.key}
                  card={card}
                  nameOf={nameOf}
                  now={now}
                  fresh={card.session.key === fresh}
                  attempt={attempt}
                  onExpand={setFocused}
                />
              ))}
            </div>
          )}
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
          threads={sessions.filter(({ key }) => focusedSession.leads.some((lead) => lead.key === key))}
          nameOf={nameOf}
          onOpen={setFocused}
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
