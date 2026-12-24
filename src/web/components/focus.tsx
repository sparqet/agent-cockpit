import { ExternalLink, GitBranch, GitPullRequest, Minimize2, Power } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { Composer } from './composer.tsx';
import { Conversation } from './conversation.tsx';
import { TaskList } from './progress.tsx';
import { StatusBadge } from './status.tsx';
import { Terminal } from './terminal.tsx';

interface Props {
  session: Session;
  agentName: string;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  onClose: () => void;
}

/** A window, enlarged. */
export function Focus({ session, agentName, attempt, onClose }: Props) {
  const { terminal, tasks, subAgents, pullRequests } = session;
  const hasHistory = session.mission !== undefined || session.feed.length > 0;
  const [choice, setChoice] = useState<'conversation' | 'terminal'>();
  // A prompt can only be answered in the terminal, so that is what opens then.
  const [wantsTerminal] = useState(session.status === 'attention' || session.reach === 'terminal');
  const preferred = wantsTerminal ? 'terminal' : 'conversation';
  const view = !terminal ? 'conversation' : !hasHistory ? 'terminal' : (choice ?? preferred);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // In the terminal, Escape belongs to the agent.
      const inTerminal = event.target instanceof Element && event.target.closest('.agent-terminal');
      if (event.key === 'Escape' && !inTerminal) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className={`focus is-${session.status}`} role="dialog" aria-label={session.title}>
        <header>
          <StatusBadge status={session.status} />
          <h1 title={session.title}>{session.title}</h1>
          {terminal && hasHistory && (
            <nav className="switch">
              {(['conversation', 'terminal'] as const).map((name) => (
                <button key={name} className={view === name ? 'on' : ''} onClick={() => setChoice(name)}>
                  {name === 'terminal' ? 'Terminal' : 'Conversation'}
                </button>
              ))}
            </nav>
          )}
          {session.canOpen && (
            <button className="soft" onClick={() => void attempt(() => api.act(session.key, 'open'))}>
              <ExternalLink size={14} /> Ouvrir dans Claude
            </button>
          )}
          {terminal && (
            <button className="soft" onClick={() => void attempt(() => api.act(session.key, 'stop'))}>
              <Power size={14} /> Arrêter
            </button>
          )}
          <button className="icon" title="Réduire (Échap)" onClick={onClose}>
            <Minimize2 size={16} />
          </button>
        </header>
        <div className="focus-body">
          <main>
            {view === 'terminal' && terminal ? (
              <Terminal key={terminal.id} id={terminal.id} />
            ) : (
              <>
                <Conversation key={session.key} sessionKey={session.key} />
                <div className="column">
                  <Composer
                    session={session}
                    attempt={attempt}
                    onExpand={() => setChoice('terminal')}
                    autoFocus
                  />
                </div>
              </>
            )}
          </main>
          <aside>
            {session.reason && (
              <div>
                <h3>État</h3>
                <p>{session.reason}</p>
              </div>
            )}
            {tasks.length > 0 && (
              <div>
                <h3>Étapes</h3>
                <TaskList tasks={tasks} />
              </div>
            )}
            {subAgents.length > 0 && (
              <div>
                <h3>Sous-agents</h3>
                <TaskList
                  tasks={subAgents.slice(-8).map(({ title, status }) => ({
                    title,
                    status: status === 'running' ? 'in_progress' : 'completed',
                  }))}
                />
              </div>
            )}
            {pullRequests.length > 0 && (
              <div>
                <h3>Pull requests</h3>
                {pullRequests.map((pr) => (
                  <a key={pr.url} href={pr.url} target="_blank" rel="noreferrer">
                    <GitPullRequest size={13} /> {pr.repo.split('/').at(-1)} n° {pr.number}
                  </a>
                ))}
              </div>
            )}
            <div>
              <h3>Contexte</h3>
              <p>
                {agentName}
                {session.model && ` · ${session.model}`}
              </p>
              <p>{session.project}</p>
              {session.branch && (
                <p>
                  <GitBranch size={13} /> {session.branch}
                </p>
              )}
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}
