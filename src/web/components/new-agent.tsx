import { useMemo, useState } from 'react';
import type { Agent, Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useStored } from '../lib/hooks.ts';
import { AgentLogo } from './agent-logo.tsx';
import { Dialog } from './dialog.tsx';

interface Props {
  agents: Agent[];
  sessions: Session[];
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
  onClose: () => void;
}

const TEMPORARY = /\/\.claude\/worktrees\/|\/scratch-workspaces\/|^\/(private\/)?tmp\//;

/** Folders already used, most recent first, without the temporary ones. */
function useFolders(sessions: Session[]): string[] {
  return useMemo(() => {
    const recent = sessions.toSorted((a, b) => b.lastAt - a.lastAt).flatMap(({ cwd }) => (cwd ? [cwd] : []));
    return [...new Set(recent)].filter((cwd) => !TEMPORARY.test(cwd));
  }, [sessions]);
}

export function NewAgent({ agents, sessions, attempt, onClose }: Props) {
  const folders = useFolders(sessions);
  // The agent started last time is the one most likely wanted again.
  const [last, setLast] = useStored('last-agent', '');
  const installed = agents.filter((agent) => agent.installed);
  const [agentId, setAgentId] = useState(
    (installed.find(({ id }) => id === last) ?? installed[0])?.id ?? 'claude',
  );
  const [cwd, setCwd] = useState(folders[0] ?? '');
  const [prompt, setPrompt] = useState('');
  const [busy, setBusy] = useState(false);
  const agent = agents.find((candidate) => candidate.id === agentId);
  const places = agent?.places;
  const [place, setPlace] = useState('');
  const where = places ? place || (places[0]?.id ?? '') : cwd.trim();
  const ready = where !== '' && (!places || prompt.trim() !== '');

  const run = async (action: () => Promise<{ key: string } | undefined>) => {
    setBusy(true);
    if (await attempt(action)) onClose();
    setBusy(false);
  };

  const start = () => {
    if (!ready || busy || !agent?.installed || !agent.signedIn) return;
    setLast(agentId);
    void run(() => api.start(agentId, where, prompt));
  };

  return (
    <Dialog title="Nouvel agent" onClose={onClose} onSubmit={start}>
      <div className="choices">
        {agents.map(({ id, name, installed }) => (
          <button
            key={id}
            type="button"
            className={`${id === agentId ? 'on' : ''} ${installed ? '' : 'missing'}`}
            onClick={() => setAgentId(id)}
          >
            <AgentLogo id={id} name={name} size={16} />
            {name}
          </button>
        ))}
      </div>
      {agent && !agent.installed ? (
        <div className="hint">
          <p>{agent.name} n’est pas installé sur ce Mac.</p>
          {agent.install && <code>{agent.install}</code>}
          <button type="button" className="soft" disabled={busy} onClick={() => void api.refreshAgents()}>
            Vérifier à nouveau
          </button>
        </div>
      ) : agent && !agent.signedIn ? (
        <div className="hint">
          <p>{agent.note ?? `Connecte ${agent.name} une fois avec ton abonnement.`}</p>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void run(() => api.signIn(agentId))}
          >
            Connecter {agent.name}
          </button>
        </div>
      ) : (
        <>
          {places ? (
            <label>
              Projet
              <select value={where} onChange={(event) => setPlace(event.target.value)} required>
                {places.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label>
              Dossier
              <input
                list="folders"
                value={cwd}
                onChange={(event) => setCwd(event.target.value)}
                placeholder="/chemin/du/projet"
                required
              />
              <datalist id="folders">
                {folders.map((folder) => (
                  <option key={folder} value={folder} />
                ))}
              </datalist>
            </label>
          )}
          {agent?.takesPrompt ? (
            <label>
              Demande
              <textarea
                rows={5}
                value={prompt}
                autoFocus
                onChange={(event) => setPrompt(event.target.value)}
                required={places !== undefined}
                placeholder={
                  places
                    ? `Ce que ${agent.name} doit faire`
                    : 'Facultatif : tu peux aussi lui parler une fois la fenêtre ouverte'
                }
              />
            </label>
          ) : (
            <p className="hint">Tu lui parleras dans son terminal, une fois la fenêtre ouverte.</p>
          )}
          {places && (
            <p className="hint">
              {agent?.name} ouvre un nouveau fil dans ce projet et travaille sur son propre service, avec ses
              crédits.
            </p>
          )}
          <button className="primary" disabled={busy || !ready} title="Cmd+Entrée">
            {busy ? 'Lancement…' : `Lancer ${agent?.name}`}
          </button>
        </>
      )}
    </Dialog>
  );
}
