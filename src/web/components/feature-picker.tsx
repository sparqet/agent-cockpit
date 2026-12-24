import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Feature, Session } from '../../shared/types.ts';

interface Props {
  session: Session;
  features: Feature[];
  /** Null takes the session out of its feature. */
  onChoose: (name: string | null) => void;
  onClose: () => void;
}

/** Asks which feature a session belongs to. */
export function FeaturePicker({ session, features, onChoose, onClose }: Props) {
  const [name, setName] = useState('');
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form
        className="dialog"
        role="dialog"
        aria-label="Ranger dans une feature"
        onSubmit={(event) => {
          event.preventDefault();
          if (name.trim()) onChoose(name);
        }}
      >
        <header>
          <h1>Ranger « {session.title} »</h1>
          <button type="button" className="icon" title="Fermer" onClick={onClose}>
            <X size={16} />
          </button>
        </header>
        {features.length > 0 && (
          <div className="choices">
            {features.map((feature) => (
              <button
                key={feature.name}
                type="button"
                className={feature.name === session.feature ? 'on' : ''}
                onClick={() => onChoose(feature.name)}
              >
                {feature.name}
              </button>
            ))}
          </div>
        )}
        <label>
          Nouvelle feature
          <input
            autoFocus
            value={name}
            maxLength={40}
            placeholder="Par exemple : Wallet"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <footer>
          {session.feature && (
            <button type="button" className="soft" onClick={() => onChoose(null)}>
              Sortir de « {session.feature} »
            </button>
          )}
          <button className="primary" disabled={!name.trim()}>
            Créer
          </button>
        </footer>
      </form>
    </div>
  );
}
