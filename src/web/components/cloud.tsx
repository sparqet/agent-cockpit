import { ExternalLink } from 'lucide-react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { t } from '../../shared/texts/index.ts';

interface Props {
  session: Session;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
}

/** Stands in a small window until the discussion of a cloud session has been read. */
export function CloudNote({ session, attempt }: Props) {
  return (
    <div className="cloud-note">
      <p>{t.cloud.unread}</p>
      <button
        className="soft"
        onClick={(event) => {
          event.stopPropagation();
          void attempt(() => api.act(session.key, 'open'));
        }}
      >
        <ExternalLink size={13} /> {t.cloud.open}
      </button>
    </div>
  );
}
