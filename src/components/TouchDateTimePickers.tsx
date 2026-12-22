import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock, Minus, Plus, X } from 'lucide-react';
import { addDaysToIso, minutesToTime, timeToMinutes } from '../utils/scheduling';

const KA_MONTHS_SHORT = [
  'იან',
  'თებ',
  'მარ',
  'აპრ',
  'მაი',
  'ივნ',
  'ივლ',
  'აგვ',
  'სექ',
  'ოქტ',
  'ნოე',
  'დეკ',
];

const KA_MONTHS_FULL = [
  'იანვარი',
  'თებერვალი',
  'მარტი',
  'აპრილი',
  'მაისი',
  'ივნისი',
  'ივლისი',
  'აგვისტო',
  'სექტემბერი',
  'ოქტომბერი',
  'ნოემბერი',
  'დეკემბერი',
];

const KA_WEEKDAYS_SHORT = ['ორშ', 'სამ', 'ოთხ', 'ხუთ', 'პარ', 'შაბ', 'კვი'];

function getTodayIsoLocal(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatGeorgianDateShort(isoDate: string): string {
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return 'აირჩიეთ თარიღი';
  const [y, m, d] = isoDate.split('-').map(Number);
  const monthLabel = KA_MONTHS_SHORT[(m - 1 + 12) % 12] || '';
  return `${d} ${monthLabel}, ${y}`;
}

function parseIsoParts(isoDate: string): { year: number; month: number; day: number } {
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    const [year, month, day] = isoDate.split('-').map(Number);
    return { year, month, day };
  }
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
}

function toIsoDate(year: number, month: number, day: number): string {
  const maxDay = new Date(year, month, 0).getDate();
  const safeDay = Math.max(1, Math.min(maxDay, day));
  return `${year}-${String(month).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export interface TouchDatePickerProps {
  value: string;
  onChange: (nextIsoDate: string) => void;
  minDate?: string;
  maxDate?: string;
  disabledDates?: string[];
  showQuickChips?: boolean;
  compact?: boolean;
  variant?: 'admin' | 'public';
  placeholder?: string;
  className?: string;
}

/**
 * Custom touch-friendly Georgian Date Picker.
 * NEVER uses native `<input type="date">` so it works reliably on Tesla in-car browsers,
 * tablets, mobile phones, and desktop browsers alike.
 */
export const TouchDatePicker: React.FC<TouchDatePickerProps> = ({
  value,
  onChange,
  minDate,
  maxDate,
  disabledDates,
  showQuickChips = true,
  compact = false,
  variant = 'admin',
  placeholder = 'აირჩიეთ თარიღი',
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const todayIso = useMemo(() => getTodayIsoLocal(), []);
  const tomorrowIso = useMemo(() => addDaysToIso(todayIso, 1), [todayIso]);
  const dayAfterIso = useMemo(() => addDaysToIso(todayIso, 2), [todayIso]);

  const parsed = useMemo(() => parseIsoParts(value || todayIso), [value, todayIso]);
  const [viewYear, setViewYear] = useState(parsed.year);
  const [viewMonth, setViewMonth] = useState(parsed.month);

  useEffect(() => {
    setViewYear(parsed.year);
    setViewMonth(parsed.month);
  }, [parsed.year, parsed.month]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const disabledSet = useMemo(() => new Set(disabledDates || []), [disabledDates]);

  const isDateBlocked = (iso: string): boolean => {
    if (minDate && iso < minDate) return true;
    if (maxDate && iso > maxDate) return true;
    if (disabledSet.has(iso)) return true;
    return false;
  };

  const calendarCells = useMemo(() => {
    const firstDow = new Date(viewYear, viewMonth - 1, 1).getDay(); // 0=Sun..6=Sat
    const mondayOffset = (firstDow + 6) % 7; // 0=Mon..6=Sun
    const daysInMonth = new Date(viewYear, viewMonth, 0).getDate();
    const cells: Array<{ day: number | null; iso: string }> = [];
    for (let i = 0; i < mondayOffset; i += 1) {
      cells.push({ day: null, iso: `pad-${i}` });
    }
    for (let d = 1; d <= daysInMonth; d += 1) {
      cells.push({ day: d, iso: toIsoDate(viewYear, viewMonth, d) });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const handlePrevMonth = () => {
    if (viewMonth === 1) {
      setViewYear((y) => y - 1);
      setViewMonth(12);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 12) {
      setViewYear((y) => y + 1);
      setViewMonth(1);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const selectDate = (iso: string) => {
    if (isDateBlocked(iso)) return;
    onChange(iso);
    setOpen(false);
  };

  const yearChoices = useMemo(() => {
    const base = new Date().getFullYear();
    return [base - 1, base, base + 1, base + 2];
  }, []);

  const daysInSelectedMonth = new Date(parsed.year, parsed.month, 0).getDate();

  const isPublic = variant === 'public';
  const triggerCls = isPublic
    ? 'bg-[#FCF7F8] dark:bg-[#1B1216] border-[#E8D5DB] dark:border-[#4A2E38] text-[#2A181F] dark:text-[#FAF2F4] hover:border-[#6B1D3A]/60'
    : 'bg-surface-container-low border-outline-variant/80 text-on-surface hover:border-primary/60';
  const popoverCls = isPublic
    ? 'bg-white dark:bg-[#23191D] border-[#E8D5DB] dark:border-[#4A2E38] text-[#2A181F] dark:text-[#FAF2F4]'
    : 'bg-surface-container-lowest border-outline-variant text-on-surface';
  const accentBg = isPublic ? 'bg-[#6B1D3A] text-white' : 'bg-primary text-white';
  const accentSoft = isPublic
    ? 'bg-[#F8EAEF] dark:bg-[#3A202B] text-[#6B1D3A] dark:text-[#F4B6C9] border-[#E3B9C7] dark:border-[#5D3443]'
    : 'bg-primary/12 text-primary border-primary/35';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full flex items-center justify-between gap-2 rounded-xl border transition-colors cursor-pointer text-left ${
          compact ? 'min-h-[38px] px-2.5 py-1.5 text-xs' : 'min-h-[44px] px-3.5 py-2.5 text-sm'
        } font-semibold ${triggerCls}`}
      >
        <span className="inline-flex items-center gap-2 min-w-0 truncate">
          <Calendar className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} shrink-0 opacity-75`} />
          <span className="truncate">{value ? formatGeorgianDateShort(value) : placeholder}</span>
        </span>
        <span className="text-[11px] opacity-60 shrink-0">{open ? '▲' : '▼'}</span>
      </button>

      {showQuickChips && !compact && (
        <div className="flex flex-wrap gap-1.5 mt-1.5">
          {[
            { label: 'დღეს', iso: todayIso },
            { label: 'ხვალ', iso: tomorrowIso },
            { label: 'ზეგ', iso: dayAfterIso },
          ].map((chip) => {
            const active = value === chip.iso;
            const blocked = isDateBlocked(chip.iso);
            return (
              <button
                key={chip.label}
                type="button"
                disabled={blocked}
                onClick={() => selectDate(chip.iso)}
                className={`min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                  active
                    ? `${accentBg} border-transparent shadow-xs`
                    : `${triggerCls}`
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      )}

      {open && (
        <div
          className={`mt-2 w-full min-w-[280px] max-w-[340px] rounded-2xl border shadow-2xl p-3 z-[80] ${
            compact ? 'absolute right-0' : 'relative sm:absolute sm:left-0'
          } ${popoverCls}`}
        >
          {/* Month / Year header */}
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <button
              type="button"
              onClick={handlePrevMonth}
              aria-label="წინა თვე"
              className="w-9 h-9 rounded-xl flex items-center justify-center border border-outline-variant/60 hover:bg-surface-container-high cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="text-sm font-bold text-center">
              {KA_MONTHS_FULL[(viewMonth - 1 + 12) % 12]} {viewYear}
            </div>
            <button
              type="button"
              onClick={handleNextMonth}
              aria-label="შემდეგი თვე"
              className="w-9 h-9 rounded-xl flex items-center justify-center border border-outline-variant/60 hover:bg-surface-container-high cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Weekday headers */}
          <div className="grid grid-cols-7 gap-1 mb-1">
            {KA_WEEKDAYS_SHORT.map((wd) => (
              <div key={wd} className="text-center text-[10px] font-bold opacity-60 py-1">
                {wd}
              </div>
            ))}
          </div>

          {/* Day grid */}
          <div className="grid grid-cols-7 gap-1">
            {calendarCells.map((cell) => {
              if (cell.day === null) {
                return <div key={cell.iso} className="h-9" />;
              }
              const selected = value === cell.iso;
              const isToday = cell.iso === todayIso;
              const blocked = isDateBlocked(cell.iso);
              return (
                <button
                  key={cell.iso}
                  type="button"
                  disabled={blocked}
                  onClick={() => selectDate(cell.iso)}
                  className={`h-9 rounded-xl text-xs font-semibold transition-all cursor-pointer disabled:opacity-25 disabled:cursor-not-allowed ${
                    selected
                      ? `${accentBg} shadow-sm`
                      : isToday
                        ? `${accentSoft} border`
                        : 'hover:bg-surface-container-high'
                  }`}
                >
                  {cell.day}
                </button>
              );
            })}
          </div>

          {/* Manual Day / Month / Year dropdowns as rock-solid backup */}
          <div className="mt-3 pt-2.5 border-t border-outline-variant/40 grid grid-cols-3 gap-1.5">
            <select
              aria-label="დღე"
              value={parsed.day}
              onChange={(e) => {
                const nextIso = toIsoDate(parsed.year, parsed.month, Number(e.target.value));
                if (!isDateBlocked(nextIso)) onChange(nextIso);
              }}
              className={`min-h-[36px] rounded-lg border px-2 text-xs font-semibold ${triggerCls}`}
            >
              {Array.from({ length: daysInSelectedMonth }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              aria-label="თვე"
              value={parsed.month}
              onChange={(e) => {
                const nextM = Number(e.target.value);
                const nextIso = toIsoDate(parsed.year, nextM, parsed.day);
                setViewMonth(nextM);
                if (!isDateBlocked(nextIso)) onChange(nextIso);
              }}
              className={`min-h-[36px] rounded-lg border px-1.5 text-xs font-semibold ${triggerCls}`}
            >
              {KA_MONTHS_SHORT.map((label, idx) => (
                <option key={label} value={idx + 1}>
                  {label}
                </option>
              ))}
            </select>
            <select
              aria-label="წელი"
              value={parsed.year}
              onChange={(e) => {
                const nextY = Number(e.target.value);
                const nextIso = toIsoDate(nextY, parsed.month, parsed.day);
                setViewYear(nextY);
                if (!isDateBlocked(nextIso)) onChange(nextIso);
              }}
              className={`min-h-[36px] rounded-lg border px-1.5 text-xs font-semibold ${triggerCls}`}
            >
              {yearChoices.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
    </div>
  );
};

export interface TouchTimePickerProps {
  value: string; // HH:MM or ''
  onChange: (nextTime: string) => void;
  /**
   * When true (e.g. "დრო ჯერ უცნობია"), the trigger stays 100% clickable and
   * picking any hour/minute immediately calls `onClearUnknown` + `onChange`.
   */
  isUnknown?: boolean;
  onClearUnknown?: () => void;
  minHour?: number;
  maxHour?: number;
  compact?: boolean;
  variant?: 'admin' | 'public';
  placeholder?: string;
  className?: string;
}

const MINUTE_PRESETS = [0, 15, 30, 45];

/**
 * Custom touch-friendly Georgian Time Picker.
 * NEVER uses native `<input type="time">` and stays ALWAYS clickable even when `isUnknown` is active.
 */
export const TouchTimePicker: React.FC<TouchTimePickerProps> = ({
  value,
  onChange,
  isUnknown = false,
  onClearUnknown,
  minHour = 8,
  maxHour = 23,
  compact = false,
  variant = 'admin',
  placeholder = 'აირჩიეთ დრო',
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [manualText, setManualText] = useState(value || '');
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setManualText(value || '');
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const currentMinutes = useMemo(() => {
    if (value && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
      return timeToMinutes(value);
    }
    return 11 * 60; // 11:00 default
  }, [value]);

  const currentHour = Math.floor(currentMinutes / 60);
  const currentMinute = currentMinutes % 60;

  const hours = useMemo(() => {
    const arr: number[] = [];
    for (let h = minHour; h <= maxHour; h += 1) {
      arr.push(h);
    }
    return arr;
  }, [minHour, maxHour]);

  const applyMinutes = (totalMins: number) => {
    const clamped = Math.max(0, Math.min(23 * 60 + 55, totalMins));
    if (isUnknown && onClearUnknown) {
      onClearUnknown();
    }
    const formatted = minutesToTime(clamped);
    setManualText(formatted);
    onChange(formatted);
  };

  const handleSelectHour = (h: number) => {
    const m = isUnknown ? 0 : currentMinute;
    applyMinutes(h * 60 + m);
  };

  const handleSelectMinute = (m: number) => {
    const h = isUnknown ? Math.max(minHour, Math.min(maxHour, currentHour)) : currentHour;
    applyMinutes(h * 60 + m);
  };

  const handleStep = (delta: number) => {
    applyMinutes(currentMinutes + delta);
  };

  const handleManualChange = (raw: string) => {
    const cleaned = raw.replace(/[^\d:]/g, '').slice(0, 5);
    setManualText(cleaned);
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(cleaned)) {
      if (isUnknown && onClearUnknown) onClearUnknown();
      onChange(cleaned);
    }
  };

  const isPublic = variant === 'public';
  const triggerCls = isPublic
    ? 'bg-[#FCF7F8] dark:bg-[#1B1216] border-[#E8D5DB] dark:border-[#4A2E38] text-[#2A181F] dark:text-[#FAF2F4] hover:border-[#6B1D3A]/60'
    : 'bg-surface-container-low border-outline-variant/80 text-on-surface hover:border-primary/60';
  const popoverCls = isPublic
    ? 'bg-white dark:bg-[#23191D] border-[#E8D5DB] dark:border-[#4A2E38] text-[#2A181F] dark:text-[#FAF2F4]'
    : 'bg-surface-container-lowest border-outline-variant text-on-surface';
  const accentBg = isPublic ? 'bg-[#6B1D3A] text-white' : 'bg-primary text-white';

  const displayLabel = isUnknown
    ? 'დრო უცნობია (შეარჩიეთ)'
    : value && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
      ? value
      : placeholder;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className={`w-full flex items-center justify-between gap-2 rounded-xl border transition-colors cursor-pointer text-left ${
          compact ? 'min-h-[38px] px-2.5 py-1.5 text-xs' : 'min-h-[44px] px-3.5 py-2.5 text-sm'
        } font-semibold ${triggerCls} ${isUnknown ? 'border-amber-500/60' : ''}`}
      >
        <span className="inline-flex items-center gap-2 min-w-0 truncate">
          <Clock className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} shrink-0 opacity-75`} />
          <span className={`truncate ${isUnknown ? 'text-amber-600 dark:text-amber-400' : ''}`}>
            {displayLabel}
          </span>
        </span>
        <span className="text-[11px] opacity-60 shrink-0">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div
          className={`mt-2 w-full min-w-[270px] max-w-[340px] rounded-2xl border shadow-2xl p-3 z-[80] ${
            compact ? 'absolute right-0' : 'relative sm:absolute sm:left-0'
          } ${popoverCls}`}
        >
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold opacity-80">აირჩიეთ საათი და წუთი</span>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-surface-container-high cursor-pointer"
              aria-label="დახურვა"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Hour grid (08 - 23) */}
          <div className="text-[11px] font-semibold opacity-65 mb-1">საათი</div>
          <div className="grid grid-cols-4 gap-1.5 mb-3">
            {hours.map((h) => {
              const selected = !isUnknown && currentHour === h;
              return (
                <button
                  key={h}
                  type="button"
                  onClick={() => handleSelectHour(h)}
                  className={`min-h-[38px] rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    selected
                      ? `${accentBg} border-transparent shadow-xs`
                      : 'border-outline-variant/60 hover:bg-surface-container-high'
                  }`}
                >
                  {String(h).padStart(2, '0')}:00
                </button>
              );
            })}
          </div>

          {/* Minute presets */}
          <div className="text-[11px] font-semibold opacity-65 mb-1">წუთი</div>
          <div className="grid grid-cols-4 gap-1.5 mb-3">
            {MINUTE_PRESETS.map((m) => {
              const selected = !isUnknown && currentMinute === m;
              return (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleSelectMinute(m)}
                  className={`min-h-[38px] rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    selected
                      ? `${accentBg} border-transparent shadow-xs`
                      : 'border-outline-variant/60 hover:bg-surface-container-high'
                  }`}
                >
                  :{String(m).padStart(2, '0')}
                </button>
              );
            })}
          </div>

          {/* Fine steppers (-5 / +5) + direct HH:MM input */}
          <div className="flex items-center gap-1.5 pt-2.5 border-t border-outline-variant/40">
            <button
              type="button"
              onClick={() => handleStep(-5)}
              className="min-h-[38px] px-2.5 rounded-xl border border-outline-variant/70 hover:bg-surface-container-high text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />5
            </button>
            <input
              type="text"
              data-no-ka="true"
              inputMode="numeric"
              value={manualText}
              onChange={(e) => handleManualChange(e.target.value)}
              placeholder="14:30"
              aria-label="ზუსტი დრო (HH:MM)"
              className={`flex-1 min-w-0 min-h-[38px] px-2.5 rounded-xl border text-center text-sm font-bold tracking-wider ${triggerCls}`}
            />
            <button
              type="button"
              onClick={() => handleStep(5)}
              className="min-h-[38px] px-2.5 rounded-xl border border-outline-variant/70 hover:bg-surface-container-high text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />5
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className={`min-h-[38px] px-3 rounded-xl text-xs font-bold cursor-pointer ${accentBg}`}
            >
              მზადაა
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
