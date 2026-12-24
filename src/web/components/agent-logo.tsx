import { Bot } from 'lucide-react';

const FILES = import.meta.glob<string>('../logos/*.svg', { eager: true, query: '?url', import: 'default' });
/** Drawn in black only, so inverted on a dark background. */
const MONOCHROME = new Set(['copilot', 'cursor', 'opencode']);

interface Props {
  id: string;
  name: string;
  size?: number;
  /** Moves, the way the agent's own application shows that it is at work. */
  thinking?: boolean;
}

export function AgentLogo({ id, name, size = 18, thinking }: Props) {
  const file = FILES[`../logos/${id}.svg`];
  const moving = thinking ? `is-thinking is-${id}` : '';
  if (!file) return <Bot className={`logo ${moving}`} size={size} aria-label={name} />;
  return (
    <img
      className={`logo ${MONOCHROME.has(id) ? 'is-monochrome' : ''} ${moving}`}
      src={file}
      width={size}
      height={size}
      alt={name}
      title={name}
    />
  );
}
