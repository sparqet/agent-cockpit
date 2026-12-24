import { useMemo, useState } from 'react';
import type { Agent, Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { useStored } from '../lib/hooks.ts';
import { AgentLogo } from './agent-logo.tsx';
import { Dialog } from './dialog.tsx';
import { Dictated } from './dictated.tsx';
import { t } from '../../shared/texts/index.ts';

interface Props {
  agents: Agent[];
  sessions: Session[];
  /** The feature the agent joins, when it is started from there. */
  feature?: string;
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

export function NewAgent({ agents, sessions, feature, attempt, onClose }: Props) {
  const all = useFolders(sessions);
  // An agent joins the others where they work.
  const own = useFolders(sessions.filter((session) => feature !== undefined && session.feature === feature));
  const folders = [...new Set([...own, ...all])];
  const voiceKey = sessions.find(({ agent, cwd }) => agent === 'claude' && cwd)?.key;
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
    void run(() => api.start(agentId, where, prompt, feature));
  };

  return (
    <Dialog
      title={feature ? t.start.inFeature(feature) : t.common.newAgent}
      onClose={onClose}
      onSubmit={start}
    >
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
          <p>{t.start.notInstalled(agent.name)}</p>
          {agent.install && <code>{agent.install}</code>}
          <button type="button" className="soft" disabled={busy} onClick={() => void api.refreshAgents()}>
            {t.start.checkAgain}
          </button>
        </div>
      ) : agent && !agent.signedIn ? (
        <div className="hint">
          <p>{agent.note ?? t.start.connectOnce(agent.name)}</p>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => void run(() => api.signIn(agentId))}
          >
            {t.start.connect(agent.name)}
          </button>
        </div>
      ) : (
        <>
          {places ? (
            <label>
              {t.start.project}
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
              {t.start.folder}
              <input
                list="folders"
                value={cwd}
                onChange={(event) => setCwd(event.target.value)}
                placeholder={t.start.folderExample}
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
              {t.start.request}
              <Dictated
                rows={5}
                autoFocus
                voiceKey={voiceKey}
                owner="new-agent"
                value={prompt}
                onText={setPrompt}
                attempt={attempt}
                required={places !== undefined}
                placeholder={places ? t.start.whatToDo(agent.name) : t.start.optional}
              />
            </label>
          ) : (
            <p className="hint">{t.start.inTerminal}</p>
          )}
          {places && <p className="hint">{t.start.remote(agent?.name ?? '')}</p>}
          <button className="primary" disabled={busy || !ready} title={t.start.key}>
            {busy ? t.start.starting : t.start.start(agent?.name ?? '')}
          </button>
        </>
      )}
    </Dialog>
  );
}
