import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

export interface DarkDropdownOption {
  readonly value: string;
  readonly label: string;
}

interface DarkDropdownProps {
  value: string;
  options: readonly DarkDropdownOption[];
  disabled?: boolean;
  onChange: (value: string) => void;
  className?: string;
}

export function DarkDropdown({
  value,
  options,
  disabled = false,
  onChange,
  className = '',
}: DarkDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent): void => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDoc);
    return () => window.removeEventListener('mousedown', onDoc);
  }, [open]);

  const current = options.find((o) => o.value === value) ?? options[0];

  return (
    <div ref={rootRef} className={`relative ${className}`}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`flex h-9 w-full items-center justify-between gap-2 border border-white/15 bg-[#080A0D] px-2.5 text-left text-xs font-semibold text-[#F4F6F8] focus:outline-none ${
          open ? 'border-[#B8FF2C]' : 'hover:border-white/35'
        } ${disabled ? 'cursor-not-allowed opacity-50' : ''}`}
      >
        <span className="truncate">{current?.label ?? '—'}</span>
        <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-[#98A2B3] transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="opd-scroll absolute right-0 left-0 z-40 mt-1 max-h-56 border border-white/20 bg-[#101419] py-1 shadow-xl">
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
              className={`block w-full truncate px-3 py-1.5 text-left text-xs font-medium ${
                opt.value === value
                  ? 'bg-[#B8FF2C] font-bold text-[#080A0D]'
                  : 'text-[#E1E6EC] hover:bg-[#1C242E]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
