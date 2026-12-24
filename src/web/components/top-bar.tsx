import {
  ArrowUpCircle,
  Columns2,
  Keyboard,
  Languages,
  ListChecks,
  Plus,
  Rows3,
  Search,
  Settings,
  X,
} from 'lucide-react';
import type { RefObject } from 'react';
import type { PlanUsage } from '../../shared/types.ts';
import { AgentLogo } from './agent-logo.tsx';
import { Checklist, toggled } from './checklist.tsx';
import { Menu } from './menu.tsx';
import { LANGUAGES, LOCALES, locale, t, type Locale } from '../../shared/texts/index.ts';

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
  onLanguage: (language: Locale) => void;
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
  /** Whether each session takes one line only. */
  compact: boolean;
  onCompact: () => void;
  /** Opens the sessions side by side, and the bar that goes anywhere. */
  onDesk: () => void;
  onCommand: () => void;
}

/** Shares of a limit from which its meter changes colour. */
const NEAR = 75;
const HIGH = 90;

function Meter({ label, value }: { label: string; value?: number }) {
  if (value === undefined) return null;
  // The limit comes into sight before it is reached.
  const level = value >= HIGH ? 'is-high' : value >= NEAR ? 'is-near' : '';
  return (
    <span className={`meter ${level}`} title={t.bar.limit(Math.round(value), label)}>
      {label}
      <i>
        <b style={{ width: `${Math.min(100, value)}%` }} />
      </i>
      {t.bar.percent(Math.round(value))}
    </span>
  );
}

export function TopBar(props: Props) {
  const { usage, notifications, dark, awaiting } = props;
  return (
    <header className="top">
      <button
        className={`review ${awaiting > 0 ? 'primary' : 'soft'}`}
        title={t.bar.reviewWhy}
        disabled={awaiting === 0}
        onClick={props.onReview}
      >
        <ListChecks size={15} />
        {awaiting > 0 ? t.bar.review : t.bar.nothingAwaits}
        {awaiting > 0 && <b>{awaiting}</b>}
      </button>
      <nav className="agents" aria-label={t.bar.agentsShown}>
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
        <span key={id} className="field is-down" title={t.bar.silentWhy(name)}>
          {t.bar.silent(name)}
        </span>
      ))}
      <Checklist
        label={t.bar.projects}
        options={props.projects}
        checked={props.chosenProjects.filter((name) => props.projects.includes(name))}
        onChange={props.onProjects}
      />
      <label className="search field">
        <Search size={14} />
        <input
          ref={props.searchBox}
          value={props.search}
          placeholder={t.bar.search}
          aria-label={t.bar.searchLabel}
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
            title={t.bar.clear}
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
      <button className="field" title={t.bar.commandWhy} onClick={props.onCommand}>
        <kbd>⌘K</kbd>
      </button>
      <span className="spacer" />
      {props.update && (
        <button className="field is-update" title={t.bar.updateWhy(props.update)} onClick={props.onUpdate}>
          <ArrowUpCircle size={14} /> {t.bar.update}
        </button>
      )}
      <button
        className={`icon ${props.compact ? 'on' : ''}`}
        title={props.compact ? t.bar.tilesWhy : t.bar.compactWhy}
        aria-pressed={props.compact}
        onClick={props.onCompact}
      >
        <Rows3 size={16} />
      </button>
      <button className="icon" title={t.desk.openWhy} onClick={props.onDesk}>
        <Columns2 size={16} />
      </button>
      <Meter label={t.bar.fiveHours} value={usage?.fiveHour} />
      <Meter label={t.bar.sevenDays} value={usage?.sevenDay} />
      <Menu className="icon" title={t.bar.settings} label={<Settings size={16} />}>
        <label>
          <input type="checkbox" checked={dark} onChange={props.onTheme} />
          {t.bar.dark}
        </label>
        <label>
          <input type="checkbox" checked={notifications} onChange={props.onNotifications} />
          {t.bar.notifications}
        </label>
        <label title={t.bar.sharingWhy}>
          <input type="checkbox" checked={props.sharing} onChange={props.onSharing} />
          {t.bar.sharing}
        </label>
        <label title={t.bar.standingWhy}>
          <input type="checkbox" checked={props.standing} onChange={props.onStanding} />
          {t.bar.standing}
        </label>
        <label title={t.bar.suggestionsWhy}>
          <input type="checkbox" checked={props.suggestions} onChange={props.onSuggestions} />
          {t.bar.suggestions}
        </label>
        <label>
          <Languages size={14} /> {t.bar.language}
          <select value={locale} onChange={(event) => props.onLanguage(event.target.value as Locale)}>
            {LOCALES.map((language) => (
              <option key={language} value={language}>
                {LANGUAGES[language]}
              </option>
            ))}
          </select>
        </label>
        <button onClick={props.onShortcuts}>
          <Keyboard size={14} /> {t.bar.shortcuts} <kbd>?</kbd>
        </button>
        <p className="menu-foot">Agent Cockpit{props.commit && t.bar.version(props.commit)}</p>
      </Menu>
      <button className="soft" title={t.bar.newAgentKey} onClick={props.onNew}>
        <Plus size={15} /> {t.common.newAgent}
      </button>
    </header>
  );
}
