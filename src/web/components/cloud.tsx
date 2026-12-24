import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import type { Session } from '../../shared/types.ts';
import { api } from '../lib/api.ts';
import { t } from '../../shared/texts/index.ts';

interface Props {
  session: Session;
  attempt: (action: () => Promise<{ key: string } | undefined>) => Promise<boolean>;
}

/** Stands where the discussion of a cloud session would be: Claude lets nothing of it be read from here. */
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
        <ExternalLink size={13} /> {session.cloudId ? t.cloud.open : t.cloud.openList}
      </button>
    </div>
  );
}

/** Asks once for the id of a cloud session: the list Claude gives has none, and a message needs it. */
export function CloudLink({ session, attempt }: Props) {
  const [address, setAddress] = useState('');
  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        void attempt(async () => void (await api.linkCloud(session.key, address)));
      }}
    >
      <input
        value={address}
        placeholder={t.cloud.paste}
        title={t.cloud.where}
        aria-label={t.cloud.paste}
        onChange={(event) => setAddress(event.target.value)}
        onKeyDown={(event) => event.key === 'Escape' && event.currentTarget.blur()}
      />
      {address.trim() && <button className="soft">{t.cloud.link}</button>}
    </form>
  );
}
