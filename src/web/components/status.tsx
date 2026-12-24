import { CircleDashed, Hand, LoaderCircle, MessageSquare, Moon, TriangleAlert } from 'lucide-react';
import { t } from '../../shared/texts/index.ts';
import type { Status } from '../../shared/types.ts';

const ICONS: Record<Status, typeof Hand> = {
  working: LoaderCircle,
  attention: Hand,
  error: TriangleAlert,
  done: MessageSquare,
  idle: Moon,
  unknown: CircleDashed,
};

export function StatusIcon({ status }: { status: Status }) {
  const Icon = ICONS[status];
  const label = t.status[status];
  return (
    <span className={`status is-${status}`} role="img" aria-label={label} title={label}>
      <Icon size={14} strokeWidth={2.4} />
    </span>
  );
}
