import { CircleDashed, Cloud, Hand, LoaderCircle, MessageSquare, Moon, TriangleAlert } from 'lucide-react';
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

interface Props {
  status: Status;
  /** Set for a session in the cloud, whose state nobody can tell from here. */
  cloud?: boolean;
}

export function StatusIcon({ status, cloud }: Props) {
  const Icon = cloud ? Cloud : ICONS[status];
  const label = cloud ? t.cloud.mark : t.status[status];
  return (
    <span className={`status is-${status}`} role="img" aria-label={label} title={label}>
      <Icon size={14} strokeWidth={2.4} />
    </span>
  );
}
