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
  /** Set for a session in the cloud, whose state is told once its discussion was read. */
  cloud?: boolean;
}

export function StatusIcon({ status, cloud }: Props) {
  const isUnread = cloud === true && status === 'unknown';
  const Icon = isUnread ? Cloud : ICONS[status];
  const label = isUnread ? t.cloud.mark : t.status[status];
  return (
    <span className={`status is-${status}`} role="img" aria-label={label} title={label}>
      <Icon size={14} strokeWidth={2.4} />
    </span>
  );
}
