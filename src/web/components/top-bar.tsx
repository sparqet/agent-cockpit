import { ArrowUpCircle, Keyboard, ListChecks, Plus, Search, Settings, X } from 'lucide-react';
import type { RefObject } from 'react';
import type { PlanUsage } from '../../shared/types.ts';
import { AgentLogo } from './agent-logo.tsx';
import { Checklist, toggled } from './checklist.tsx';
import { Menu } from './menu.tsx';

interface Props {
  agents: { id: string; name: string; count: number }[];
  /** Agents whose own service does not answer. */
  unreachable: { id: string; name: string }[];
  /** Agents to show; none means all of them. Same for projects. */
  chosenAgents: string[];
  onAgents: (agents: string[]) => void;
  projects: string[];
  chosenProjects: string[];
  onProjects: (projects: string[]) => void;
  search: string;
  onSearch: (search: string) => void;
  searchBox: RefObject<HTMLInputElement | null>;
  usage?: PlanUsage;
  notifications: boolean;
  onNotifications: () => void;
  sharing: boolean;
  onSharing: () => void;
  suggestions: boolean;
  onSuggestions: () => void;
  standing: boolean;
  onStanding: () => void;
  dark: boolean;
  onTheme: () => void;
  onNew: () => void;
  onShortcuts: () => void;
  /** The commit the cockpit runs. */
  commit?: string;
  /** The newer commit that exists, and what to do to hear how to take it. */
  update?: string;
  onUpdate: () => void;
  /** How many sessions await the user, and the way to go through them. */
  awaiting: number;
  onReview: () => void;
}

/** Shares of a limit from which its meter changes colour. */
const NEAR = 75;
const HIGH = 90;

function Meter({ label, value }: { label: string; value?: number }) {
  if (value === undefined) return null;
  // The limit comes into sight before it is reached.
  const level = value >= HIGH ? 'is-high' : value >= NEAR ? 'is-near' : '';
  return (
    <span
      className={`meter ${level}`}
      title={`${Math.round(value)} % de la limite ${label}, d’après Claude Desktop`}
    >
      {label}
      <i>
        <b style={{ width: `${Math.min(100, value)}%` }} />
      </i>
      {Math.round(value)} %
    </span>
  );
}

export function TopBar(props: Props) {
  const { usage, notifications, dark, awaiting } = props;
  return (
    <header className="top">
      <button
        className={`review ${awaiting > 0 ? 'primary' : 'soft'}`}
        title="Passe une à une les sessions qui t’attendent, avec leur résumé"
        disabled={awaiting === 0}
        onClick={props.onReview}
      >
        <ListChecks size={15} />
        {awaiting > 0 ? 'Faire le point' : 'Rien ne t’attend'}
        {awaiting > 0 && <b>{awaiting}</b>}
      </button>
      <nav className="agents" aria-label="Agents à afficher">
        {props.agents.map(({ id, name, count }) => (
          <button
            key={id}
            className="field"
            aria-pressed={props.chosenAgents.includes(id)}
            onClick={() => props.onAgents(toggled(props.chosenAgents, id))}
          >
            <AgentLogo id={id} name={name} size={16} />
            {name} <b>{count}</b>
          </button>
        ))}
      </nav>
      {props.unreachable.map(({ id, name }) => (
        <span
          key={id}
          className="field is-down"
          title={`Le cockpit réessaie tout seul. Ce qu’il montre de ${name} date de sa dernière réponse.`}
        >
          {name} ne répond pas
        </span>
      ))}
      <Checklist
        label="Projets"
        options={props.projects}
        checked={props.chosenProjects.filter((name) => props.projects.includes(name))}
        onChange={props.onProjects}
      />
      <label className="search field">
        <Search size={14} />
        <input
          ref={props.searchBox}
          value={props.search}
          placeholder="Chercher"
          aria-label="Chercher une session"
          onChange={(event) => props.onSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            if (props.search) props.onSearch('');
            else event.currentTarget.blur();
          }}
        />
        {props.search ? (
          <button
            className="icon"
            title="Effacer (Échap)"
            onClick={() => {
              props.onSearch('');
              props.searchBox.current?.focus();
            }}
          >
            <X size={13} />
          </button>
        ) : (
          <kbd>/</kbd>
        )}
      </label>
      <span className="spacer" />
      {props.update && (
        <button
          className="field is-update"
          title={`Une version plus récente du cockpit existe (${props.update}). Un clic copie la commande qui l’installe.`}
          onClick={props.onUpdate}
        >
          <ArrowUpCircle size={14} /> Mise à jour
        </button>
      )}
      <Meter label="5 h" value={usage?.fiveHour} />
      <Meter label="7 j" value={usage?.sevenDay} />
      <Menu className="icon" title="Réglages" label={<Settings size={16} />}>
        <label>
          <input type="checkbox" checked={dark} onChange={props.onTheme} />
          Thème sombre
        </label>
        <label>
          <input type="checkbox" checked={notifications} onChange={props.onNotifications} />
          Me prévenir quand un agent m’attend
        </label>
        <label title="Utilise Remote Control, qui garde ces conversations sur les serveurs d’Anthropic">
          <input type="checkbox" checked={props.sharing} onChange={props.onSharing} />
          Écrire aussi depuis Claude dans mes sessions d’ici
        </label>
        <label title="Ajoute un hook à tes réglages Claude Code, ou l’enlève. Environ 700 tokens par message">
          <input type="checkbox" checked={props.standing} onChange={props.onStanding} />
          Claude écrit le résumé de chaque tuile
        </label>
        <label title="Ajoute un hook à tes réglages Claude Code, ou l’enlève">
          <input type="checkbox" checked={props.suggestions} onChange={props.onSuggestions} />
          Réponses proposées par Claude Desktop
        </label>
        <button onClick={props.onShortcuts}>
          <Keyboard size={14} /> Raccourcis clavier <kbd>?</kbd>
        </button>
        <p className="menu-foot">Agent Cockpit{props.commit && ` · version ${props.commit}`}</p>
      </Menu>
      <button className="soft" title="Nouvel agent (N)" onClick={props.onNew}>
        <Plus size={15} /> Nouvel agent
      </button>
    </header>
  );
}
