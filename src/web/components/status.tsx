import { Check, CircleDashed, Hand, LoaderCircle, Moon, TriangleAlert } from 'lucide-react';
import type { Status } from '../../shared/types.ts';

const LOOK: Record<Status, { label: string; icon: typeof Check }> = {
  working: { label: 'En cours', icon: LoaderCircle },
  attention: { label: 'T’attend', icon: Hand },
  error: { label: 'Bloqué', icon: TriangleAlert },
  done: { label: 'Terminé', icon: Check },
  idle: { label: 'Au repos', icon: Moon },
  unknown: { label: 'Inconnu', icon: CircleDashed },
};

export function StatusIcon({ status }: { status: Status }) {
  const { label, icon: Icon } = LOOK[status];
  return (
    <span className={`status is-${status}`} role="img" aria-label={label} title={label}>
      <Icon size={14} strokeWidth={2.4} />
    </span>
  );
}
