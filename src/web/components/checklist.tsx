import { ChevronDown } from 'lucide-react';
import { Menu } from './menu.tsx';
import { t } from '../../shared/texts/index.ts';

interface Props {
  /** Shown while nothing is checked, which means everything. */
  label: string;
  options: string[];
  checked: string[];
  onChange: (checked: string[]) => void;
}

/** A small menu to pick several values. */
export function Checklist({ label, options, checked, onChange }: Props) {
  const [first, ...others] = checked;
  const chosen = others.length > 0 ? `${first} +${others.length}` : first;
  return (
    <Menu
      className={`field ${first ? 'on' : ''}`}
      label={
        <>
          {chosen ?? label}
          <ChevronDown size={13} />
        </>
      }
    >
      {options.map((option) => (
        <label key={option}>
          <input
            type="checkbox"
            checked={checked.includes(option)}
            onChange={() => onChange(toggled(checked, option))}
          />
          {option}
        </label>
      ))}
      {first && <button onClick={() => onChange([])}>{t.common.showAll}</button>}
    </Menu>
  );
}

export function toggled(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter((other) => other !== value) : [...values, value];
}
