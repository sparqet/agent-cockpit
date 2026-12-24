import { Bell, BellOff, Moon, Plus, Search, Sun } from 'lucide-react';
import type { RefObject } from 'react';
import type { PlanUsage } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { AgentLogo } from './agent-logo.tsx';
import { Checklist, toggled } from './checklist.tsx';

interface Props {
  agents: { id: string; name: string; count: number }[];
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
  dark: boolean;
  onTheme: () => void;
  onNew: () => void;
}

function Meter({ label, value }: { label: string; value?: number }) {
  if (value === undefined) return null;
  return (
    <span className="meter" title={`${Math.round(value)} % de la limite ${label}, d’après Claude Desktop`}>
      {label}
      <i>
        <b style={{ width: `${Math.min(100, value)}%` }} />
      </i>
      {Math.round(value)} %
    </span>
  );
}

export function TopBar(props: Props) {
  const { usage, notifications, dark } = props;
  return (
    <header className="top">
      <nav className="agents" aria-label="Agents à afficher">
        {props.agents.map(({ id, name, count }) => (
          <button
            key={id}
            aria-pressed={props.chosenAgents.includes(id)}
            onClick={() => props.onAgents(toggled(props.chosenAgents, id))}
          >
            <AgentLogo id={id} name={name} size={16} />
            {name} <b>{count}</b>
          </button>
        ))}
      </nav>
      <Checklist
        label="Projets"
        options={props.projects}
        checked={props.chosenProjects.filter((name) => props.projects.includes(name))}
        onChange={props.onProjects}
      />
      <label className="search">
        <Search size={14} />
        <input
          ref={props.searchBox}
          value={props.search}
          placeholder="Chercher"
          onChange={(event) => props.onSearch(event.target.value)}
        />
        <kbd>/</kbd>
      </label>
      <span className="spacer" />
      <Meter label="5 h" value={usage?.fiveHour} />
      <Meter label="7 j" value={usage?.sevenDay} />
      <button
        className="icon"
        title={notifications ? 'Couper les notifications' : 'Me prévenir quand un agent m’attend'}
        onClick={() => void api.notifications(!notifications)}
      >
        {notifications ? <Bell size={16} /> : <BellOff size={16} />}
      </button>
      <button className="icon" title={dark ? 'Thème clair' : 'Thème sombre'} onClick={props.onTheme}>
        {dark ? <Sun size={16} /> : <Moon size={16} />}
      </button>
      <button className="primary" title="Nouvel agent (N)" onClick={props.onNew}>
        <Plus size={15} /> Nouvel agent
      </button>
    </header>
  );
}
