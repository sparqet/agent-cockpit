import { Bell, BellOff, Moon, Plus, Search, Sun } from 'lucide-react';
import type { RefObject } from 'react';
import type { PlanUsage } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import type { Filter } from '../lib/wall.ts';

interface Props {
  counts: Record<Filter, number>;
  filter: Filter;
  onFilter: (filter: Filter) => void;
  projects: string[];
  project: string;
  onProject: (project: string) => void;
  search: string;
  onSearch: (search: string) => void;
  searchBox: RefObject<HTMLInputElement | null>;
  usage?: PlanUsage;
  notifications: boolean;
  dark: boolean;
  onTheme: () => void;
  onNew: () => void;
}

const LABELS: Record<Filter, string> = {
  all: 'Tout',
  attention: 'T’attendent',
  working: 'En cours',
  done: 'Terminés',
};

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
  const { counts, filter, usage, notifications, dark } = props;
  return (
    <header className="top">
      <nav className="filters" aria-label="Filtrer par état">
        {(Object.keys(LABELS) as Filter[]).map((name) => (
          <button
            key={name}
            className={`filter-${name} ${filter === name ? 'on' : ''}`}
            onClick={() => props.onFilter(name)}
          >
            {LABELS[name]} <b>{counts[name]}</b>
          </button>
        ))}
      </nav>
      <select
        value={props.project}
        aria-label="Projet"
        onChange={(event) => props.onProject(event.target.value)}
      >
        <option value="">Tous les projets</option>
        {props.projects.map((name) => (
          <option key={name}>{name}</option>
        ))}
      </select>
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
