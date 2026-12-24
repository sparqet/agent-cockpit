import { FolderMinus, FolderPlus } from 'lucide-react';
import type { Session } from '../../shared/types.ts';
import { useDrop } from './feature-box.tsx';

interface Props {
  session: Session;
  onNew: () => void;
  onOut: () => void;
}

/** Where to drop a window that goes to no existing feature. Shown while one is dragged. */
export function DropBar({ session, onNew, onOut }: Props) {
  const create = useDrop(onNew);
  const leave = useDrop(onOut);
  return (
    <div className="drop-bar">
      <div className={create.over ? 'is-over' : ''} {...create.handlers}>
        <FolderPlus size={16} /> Nouvelle feature
      </div>
      {session.feature && (
        <div className={leave.over ? 'is-over' : ''} {...leave.handlers}>
          <FolderMinus size={16} /> Sortir de « {session.feature} »
        </div>
      )}
    </div>
  );
}
