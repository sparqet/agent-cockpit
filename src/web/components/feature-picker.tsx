import { useState } from 'react';
import type { Feature, Session } from '../../shared/types.ts';
import { Dialog } from './dialog.tsx';
import { t } from '../../shared/texts/index.ts';

interface Props {
  /** The sessions to put together; the first one is the one already in a feature, if any. */
  sessions: Session[];
  features: Feature[];
  /** Null takes the session out of its feature. */
  onChoose: (name: string | null) => void;
  onClose: () => void;
}

/** Asks which feature a session belongs to. */
export function FeaturePicker({ sessions, features, onChoose, onClose }: Props) {
  const [session] = sessions;
  const [name, setName] = useState('');
  return (
    <Dialog
      title={sessions.length > 1 ? t.feature.group(sessions.length) : t.feature.file(session?.title ?? '')}
      onClose={onClose}
      onSubmit={() => name.trim() && onChoose(name)}
    >
      {features.length > 0 && (
        <div className="choices">
          {features.map((feature) => (
            <button
              key={feature.name}
              type="button"
              className={feature.name === session?.feature ? 'on' : ''}
              onClick={() => onChoose(feature.name)}
            >
              {feature.name}
            </button>
          ))}
        </div>
      )}
      <label>
        {t.common.newFeature}
        <input
          autoFocus
          value={name}
          maxLength={40}
          placeholder={t.feature.example}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <footer>
        {session?.feature && sessions.length === 1 && (
          <button type="button" className="soft" onClick={() => onChoose(null)}>
            {t.common.leaveFeature(session.feature)}
          </button>
        )}
        <button className="primary" disabled={!name.trim()}>
          {t.feature.create}
        </button>
      </footer>
    </Dialog>
  );
}
