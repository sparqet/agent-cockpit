import { Bot } from 'lucide-react';

const FILES = import.meta.glob<string>('../logos/*.svg', { eager: true, query: '?url', import: 'default' });
/** Drawn in black only, so inverted on a dark background. */
const MONOCHROME = new Set(['copilot', 'cursor', 'opencode']);

export function AgentLogo({ id, name, size = 18 }: { id: string; name: string; size?: number }) {
  const file = FILES[`../logos/${id}.svg`];
  if (!file) return <Bot className="logo" size={size} aria-label={name} />;
  return (
    <img
      className={`logo ${MONOCHROME.has(id) ? 'is-monochrome' : ''}`}
      src={file}
      width={size}
      height={size}
      alt={name}
      title={name}
    />
  );
}
