import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Plus, Search, X } from 'lucide-react';
import { matchGeorgianOrTranslitRank } from '../utils/georgianKeyboard';

export interface ComboboxOption<T = unknown> {
  id: string;
  label: string;
  subtitle?: string;
  badge?: string;
  /** Optional extra searchable text (e.g. phone number, district) */
  keywords?: string;
  /** Optional custom leading element (e.g. ClientAvatar or icon) */
  leading?: React.ReactNode;
  data?: T;
}

export interface SearchableComboboxProps<T = unknown> {
  value: string;
  onChange: (nextValue: string) => void;
  options: ComboboxOption<T>[];
  onSelectOption?: (option: ComboboxOption<T>) => void;
  placeholder?: string;
  emptyText?: string;
  allowCustom?: boolean;
  customActionLabel?: (query: string) => string;
  minCharsToFilter?: number;
  maxResults?: number;
  disabled?: boolean;
  loading?: boolean;
  icon?: React.ReactNode;
  variant?: 'admin' | 'public';
  className?: string;
  inputClassName?: string;
  ariaLabel?: string;
  /** Optional remote suggestions fetched asynchronously */
  remoteOptions?: ComboboxOption<T>[];
}

/**
 * Reusable live typeahead `<SearchableCombobox />`.
 * Matches instantly in BOTH Georgian Unicode and Latin transliteration,
 * supports avatars/subtitles, keyboard navigation, and custom new entries.
 */
export function SearchableCombobox<T = unknown>({
  value,
  onChange,
  options,
  onSelectOption,
  placeholder = 'ძებნა...',
  emptyText = 'შესატყვისი ვერ მოიძებნა',
  allowCustom = true,
  customActionLabel,
  minCharsToFilter = 1,
  maxResults = 12,
  disabled = false,
  loading = false,
  icon,
  variant = 'admin',
  className = '',
  inputClassName = '',
  ariaLabel,
  remoteOptions = [],
}: SearchableComboboxProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  const filteredOptions = useMemo(() => {
    const q = value.trim();
    const combined: ComboboxOption<T>[] = [];
    const seen = new Set<string>();

    const pushUnique = (opt: ComboboxOption<T>) => {
      const key = `${opt.id}::${opt.label.toLowerCase()}`;
      if (seen.has(key)) return;
      seen.add(key);
      combined.push(opt);
    };

    if (!q || q.length < minCharsToFilter) {
      for (const opt of options.slice(0, maxResults)) pushUnique(opt);
      for (const opt of remoteOptions.slice(0, 5)) pushUnique(opt);
      return combined.slice(0, maxResults);
    }

    const ranked = options
      .map((opt) => {
        const labelRank = matchGeorgianOrTranslitRank(opt.label, q);
        const subRank = opt.subtitle ? matchGeorgianOrTranslitRank(opt.subtitle, q) : 0;
        const kwRank = opt.keywords ? matchGeorgianOrTranslitRank(opt.keywords, q) : 0;
        const bestRank = Math.max(labelRank * 2, subRank, kwRank);
        return { opt, rank: bestRank };
      })
      .filter((item) => item.rank > 0)
      .sort((a, b) => b.rank - a.rank);

    for (const item of ranked) pushUnique(item.opt);
    for (const opt of remoteOptions) pushUnique(opt);
    return combined.slice(0, maxResults);
  }, [value, options, remoteOptions, minCharsToFilter, maxResults]);

  useEffect(() => {
    setHighlightIndex(0);
  }, [filteredOptions.length, value]);

  const exactMatchExists = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return true;
    return filteredOptions.some((o) => o.label.trim().toLowerCase() === q);
  }, [filteredOptions, value]);

  const handlePick = (opt: ComboboxOption<T>) => {
    onChange(opt.label);
    if (onSelectOption) onSelectOption(opt);
    setOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (!open) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightIndex((i) => Math.min(filteredOptions.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && filteredOptions[highlightIndex]) {
      e.preventDefault();
      handlePick(filteredOptions[highlightIndex]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  };

  const isPublic = variant === 'public';
  const inputTheme = isPublic
    ? 'bg-[#FCF7F8] dark:bg-[#1B1216] border-[#E8D5DB] dark:border-[#4A2E38] text-[#2A181F] dark:text-[#FAF2F4] focus:border-[#6B1D3A]'
    : 'bg-surface-container-low border-outline-variant/80 text-on-surface focus:border-primary';
  const menuTheme = isPublic
    ? 'bg-white dark:bg-[#23191D] border-[#E8D5DB] dark:border-[#4A2E38] text-[#2A181F] dark:text-[#FAF2F4]'
    : 'bg-surface-container-lowest border-outline-variant text-on-surface';
  const activeRowTheme = isPublic
    ? 'bg-[#F8EAEF] dark:bg-[#3A202B]'
    : 'bg-primary/10';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        <div className="pointer-events-none absolute left-3 text-on-surface-variant/70">
          {icon ?? <Search className="w-4 h-4" />}
        </div>
        <input
          type="text"
          value={value}
          disabled={disabled}
          aria-label={ariaLabel || placeholder}
          placeholder={placeholder}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          className={`w-full min-h-[44px] pl-9 pr-14 py-2.5 rounded-xl border text-sm font-medium outline-none transition-colors ${inputTheme} ${inputClassName}`}
        />
        <div className="absolute right-2 flex items-center gap-1">
          {loading && <Loader2 className="w-4 h-4 animate-spin opacity-60" />}
          {value && !disabled && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onChange('');
                setOpen(true);
              }}
              aria-label="გასუფთავება"
              className="w-7 h-7 rounded-lg flex items-center justify-center opacity-60 hover:opacity-100 hover:bg-surface-container-high cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpen((prev) => !prev)}
            aria-label="სიის გახსნა"
            className="w-7 h-7 rounded-lg flex items-center justify-center opacity-60 hover:opacity-100 cursor-pointer"
          >
            <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
          </button>
        </div>
      </div>

      {open && !disabled && (
        <div
          className={`absolute left-0 right-0 mt-1.5 max-h-64 overflow-y-auto rounded-2xl border shadow-2xl z-[75] py-1.5 ${menuTheme}`}
        >
          {filteredOptions.length === 0 ? (
            <div className="px-3.5 py-3 text-xs opacity-70">{emptyText}</div>
          ) : (
            filteredOptions.map((opt, idx) => {
              const isSelected = opt.label.trim().toLowerCase() === value.trim().toLowerCase();
              const isHighlighted = idx === highlightIndex;
              return (
                <button
                  key={`${opt.id}-${idx}`}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHighlightIndex(idx)}
                  onClick={() => handlePick(opt)}
                  className={`w-full px-3 py-2.5 text-left flex items-center gap-2.5 transition-colors cursor-pointer ${
                    isHighlighted ? activeRowTheme : 'hover:bg-surface-container-high/70'
                  }`}
                >
                  {opt.leading && <div className="shrink-0">{opt.leading}</div>}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold truncate">{opt.label}</div>
                    {opt.subtitle && (
                      <div className="text-[11px] opacity-70 truncate">{opt.subtitle}</div>
                    )}
                  </div>
                  {opt.badge && (
                    <span className="shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full bg-surface-container-high opacity-85">
                      {opt.badge}
                    </span>
                  )}
                  {isSelected && <Check className="w-4 h-4 shrink-0 text-primary" />}
                </button>
              );
            })
          )}

          {allowCustom && value.trim().length >= 2 && !exactMatchExists && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setOpen(false)}
              className="w-full mt-1 pt-2 px-3 py-2 border-t border-outline-variant/40 text-left flex items-center gap-2 text-xs font-bold text-primary hover:bg-primary/10 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {customActionLabel
                  ? customActionLabel(value.trim())
                  : `გამოყენება: „${value.trim()}“`}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
