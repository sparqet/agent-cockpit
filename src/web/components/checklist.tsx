import { ChevronDown } from 'lucide-react';
import { useEffect, useRef } from 'react';

interface Props {
  /** Shown while nothing is checked, which means everything. */
  label: string;
  options: string[];
  checked: string[];
  onChange: (checked: string[]) => void;
}

/** A small menu to pick several values. */
export function Checklist({ label, options, checked, onChange }: Props) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (event: Event) => {
      const inside = event.target instanceof Node && box.current?.contains(event.target);
      const escaped = event instanceof KeyboardEvent && event.key === 'Escape';
      if (box.current && (escaped || (event.type === 'pointerdown' && !inside))) box.current.open = false;
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', close);
    };
  }, []);
  const [first] = checked;
  return (
    <details className="checklist" ref={box}>
      <summary className={checked.length > 0 ? 'on' : ''}>
        {first ? `${first}${checked.length > 1 ? ` +${checked.length - 1}` : ''}` : label}
        <ChevronDown size={13} />
      </summary>
      <div>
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
        {first && <button onClick={() => onChange([])}>Tout afficher</button>}
      </div>
    </details>
  );
}

export function toggled(values: string[], value: string): string[] {
  return values.includes(value) ? values.filter((other) => other !== value) : [...values, value];
}
