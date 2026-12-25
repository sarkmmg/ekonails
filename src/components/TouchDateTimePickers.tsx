import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, Clock, Minus, Plus, X } from 'lucide-react';
import { addDaysToIso, minutesToTime, timeToMinutes } from '../utils/scheduling';
import { CustomSelect } from './CustomSelect';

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

interface PopoverRect {
  top: number;
  left: number;
  width: number;
}

function computeFixedPopoverRect(
  triggerEl: HTMLElement,
  minWidth: number,
  maxWidth: number,
  estimatedHeight: number
): PopoverRect {
  const rect = triggerEl.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 8;
  const gap = 8;
  const width = Math.min(Math.max(rect.width, minWidth), Math.min(maxWidth, vw - margin * 2));

  let left = rect.left;
  if (left + width > vw - margin) {
    left = Math.max(margin, vw - margin - width);
  }
  if (left < margin) left = margin;

  const spaceBelow = vh - rect.bottom - margin - gap;
  const spaceAbove = rect.top - margin - gap;
  let top = rect.bottom + gap;
  if (spaceBelow < estimatedHeight && spaceAbove > spaceBelow) {
    top = Math.max(margin, rect.top - gap - Math.min(estimatedHeight, spaceAbove));
  }
  if (top + estimatedHeight > vh - margin) {
    top = Math.max(margin, vh - margin - estimatedHeight);
  }
  return { top, left, width };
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
 * NEVER uses native `<input type="date">` or native `<select>` so it works reliably on Tesla
 * in-car browsers, tablets, mobile phones, and desktop browsers alike.
 * Renders via Portal with 100% solid opaque background and `z-[9999]`.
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
  const [popoverRect, setPopoverRect] = useState<PopoverRect | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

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

  const reposition = useCallback(() => {
    if (!triggerRef.current) return;
    setPopoverRect(computeFixedPopoverRect(triggerRef.current, 290, 340, 390));
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    reposition();
  }, [open, reposition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (containerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      if (target.closest?.('[data-eko-portal-menu="true"]')) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('touchstart', onPointerDown, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('touchstart', onPointerDown, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, reposition]);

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

  const daySelectOptions = useMemo(
    () =>
      Array.from({ length: daysInSelectedMonth }, (_, i) => ({
        value: String(i + 1),
        label: String(i + 1),
      })),
    [daysInSelectedMonth]
  );

  const monthSelectOptions = useMemo(
    () =>
      KA_MONTHS_SHORT.map((label, idx) => ({
        value: String(idx + 1),
        label,
      })),
    []
  );

  const yearSelectOptions = useMemo(
    () => yearChoices.map((y) => ({ value: String(y), label: String(y) })),
    [yearChoices]
  );

  const isPublic = variant === 'public';
  const triggerCls = isPublic
    ? 'bg-[#FCF7F8] dark:bg-[#1B1216] border-[#E8D5DB] dark:border-[#4A2E38] text-[#2A181F] dark:text-[#FAF2F4] hover:border-[#6B1D3A]/60'
    : 'bg-surface-card border-outline text-on-surface hover:border-primary/70';
  const accentBg = isPublic ? 'bg-[#6B1D3A] text-white' : 'bg-primary-deep text-white';
  const accentSoft = isPublic
    ? 'bg-[#F8EAEF] dark:bg-[#3A202B] text-[#6B1D3A] dark:text-[#F4B6C9] border-[#E3B9C7] dark:border-[#5D3443]'
    : 'bg-[#F4E6E1] dark:bg-[#302622] text-[#7D3A2D] dark:text-[#F2B5A7] border-[#D9B6AB] dark:border-[#5A3F36]';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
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
                  active ? `${accentBg} border-transparent shadow-xs` : `${triggerCls}`
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>
      )}

      {open &&
        popoverRect &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            data-eko-portal-menu="true"
            style={{
              position: 'fixed',
              top: `${popoverRect.top}px`,
              left: `${popoverRect.left}px`,
              width: `${popoverRect.width}px`,
            }}
            className="z-[9999] max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#DCD2CA] dark:border-[#3D3430] bg-[#FFFFFF] dark:bg-[#1E1A18] text-[#261D19] dark:text-[#F5EFEA] shadow-2xl p-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            {/* Month / Year header */}
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="წინა თვე"
                className="w-9 h-9 rounded-xl flex items-center justify-center border border-[#DCD2CA] dark:border-[#3D3430] hover:bg-[#F5EFEA] dark:hover:bg-[#2A2421] cursor-pointer"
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
                className="w-9 h-9 rounded-xl flex items-center justify-center border border-[#DCD2CA] dark:border-[#3D3430] hover:bg-[#F5EFEA] dark:hover:bg-[#2A2421] cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {/* Weekday headers */}
            <div className="grid grid-cols-7 gap-1 mb-1">
              {KA_WEEKDAYS_SHORT.map((wd) => (
                <div
                  key={wd}
                  className="text-center text-[10px] font-bold text-[#7D6E67] dark:text-[#B3A49C] py-1"
                >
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
                          : 'hover:bg-[#F5EFEA] dark:hover:bg-[#2A2421]'
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* Manual Day / Month / Year CustomSelect dropdowns (Tesla-safe, zero native <select>) */}
            <div className="mt-3 pt-2.5 border-t border-[#E6DCD4] dark:border-[#342C28] grid grid-cols-3 gap-1.5">
              <CustomSelect
                ariaLabel="დღე"
                variant={variant}
                size="xs"
                value={String(parsed.day)}
                options={daySelectOptions}
                onChange={(val) => {
                  const nextIso = toIsoDate(parsed.year, parsed.month, Number(val));
                  if (!isDateBlocked(nextIso)) onChange(nextIso);
                }}
              />
              <CustomSelect
                ariaLabel="თვე"
                variant={variant}
                size="xs"
                value={String(parsed.month)}
                options={monthSelectOptions}
                onChange={(val) => {
                  const nextM = Number(val);
                  const nextIso = toIsoDate(parsed.year, nextM, parsed.day);
                  setViewMonth(nextM);
                  if (!isDateBlocked(nextIso)) onChange(nextIso);
                }}
              />
              <CustomSelect
                ariaLabel="წელი"
                variant={variant}
                size="xs"
                value={String(parsed.year)}
                options={yearSelectOptions}
                onChange={(val) => {
                  const nextY = Number(val);
                  const nextIso = toIsoDate(nextY, parsed.month, parsed.day);
                  setViewYear(nextY);
                  if (!isDateBlocked(nextIso)) onChange(nextIso);
                }}
              />
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

export interface TouchTimePickerProps {
  value: string; // HH:MM or ''
  onChange: (nextTime: string) => void;
  /**
   * ISO date (`YYYY-MM-DD`) paired with this time picker.
   * When it matches local today, past hours and minutes (<= current local time) are disabled.
   * On future dates, all hours and minutes stay enabled.
   */
  selectedDate?: string;
  /**
   * Admin-only override toggle ("გასული დროებიც"). Ignored when `variant === 'public'`.
   * Defaults to true for `variant === 'admin'` when `selectedDate` is provided.
   */
  allowPastToggle?: boolean;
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
 * Renders via Portal with 100% solid opaque background and `z-[9999]`.
 */
export const TouchTimePicker: React.FC<TouchTimePickerProps> = ({
  value,
  onChange,
  selectedDate,
  allowPastToggle,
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
  const [includePastTimes, setIncludePastTimes] = useState(false);
  const [nowClock, setNowClock] = useState<Date>(() => new Date());
  const [manualText, setManualText] = useState(value || '');
  const [popoverRect, setPopoverRect] = useState<PopoverRect | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setManualText(value || '');
  }, [value]);

  // Refresh local wall-clock whenever popover opens or stays open across minutes
  useEffect(() => {
    if (!open) return;
    setNowClock(new Date());
    const timer = window.setInterval(() => {
      setNowClock(new Date());
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [open]);

  // Public site must never allow unlocking past times
  useEffect(() => {
    if (variant === 'public' && includePastTimes) {
      setIncludePastTimes(false);
    }
  }, [variant, includePastTimes]);

  const reposition = useCallback(() => {
    if (!triggerRef.current) return;
    setPopoverRect(computeFixedPopoverRect(triggerRef.current, 280, 340, 410));
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    reposition();
  }, [open, reposition]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (containerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown, true);
    document.addEventListener('touchstart', onPointerDown, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', reposition, true);
    window.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('mousedown', onPointerDown, true);
      document.removeEventListener('touchstart', onPointerDown, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', reposition, true);
      window.removeEventListener('resize', reposition);
    };
  }, [open, reposition]);

  const isPublic = variant === 'public';
  const todayIso = useMemo(() => {
    const y = nowClock.getFullYear();
    const m = String(nowClock.getMonth() + 1).padStart(2, '0');
    const d = String(nowClock.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }, [nowClock]);

  const nowHour = nowClock.getHours();
  const nowMinute = nowClock.getMinutes();
  const nowTotalMinutes = nowHour * 60 + nowMinute;

  const hasValidSelectedDate = Boolean(selectedDate && /^\d{4}-\d{2}-\d{2}$/.test(selectedDate));
  const isSelectedToday = hasValidSelectedDate && selectedDate === todayIso;
  const isSelectedPastDay = hasValidSelectedDate && (selectedDate as string) < todayIso;

  const showPastToggle = !isPublic && allowPastToggle !== false && hasValidSelectedDate;
  const enforcePastBlock = hasValidSelectedDate && (isPublic || !includePastTimes);
  const blockPastToday = enforcePastBlock && isSelectedToday;
  const blockPastDay = enforcePastBlock && isSelectedPastDay;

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

  const isHourDisabled = useCallback(
    (h: number): boolean => {
      if (blockPastDay) return true;
      if (!blockPastToday) return false;
      if (h < nowHour) return true;
      if (h === nowHour && !MINUTE_PRESETS.some((m) => m > nowMinute)) return true;
      return false;
    },
    [blockPastDay, blockPastToday, nowHour, nowMinute]
  );

  const isMinuteDisabled = useCallback(
    (m: number): boolean => {
      if (blockPastDay) return true;
      if (!blockPastToday) return false;
      if (currentHour < nowHour) return true;
      if (currentHour === nowHour) return m <= nowMinute;
      return false;
    },
    [blockPastDay, blockPastToday, currentHour, nowHour, nowMinute]
  );

  const isTimeTotalBlocked = useCallback(
    (totalMins: number): boolean => {
      if (blockPastDay) return true;
      if (blockPastToday && totalMins <= nowTotalMinutes) return true;
      return false;
    },
    [blockPastDay, blockPastToday, nowTotalMinutes]
  );

  const applyMinutes = (totalMins: number) => {
    const clamped = Math.max(0, Math.min(23 * 60 + 55, totalMins));
    if (isTimeTotalBlocked(clamped)) return;
    if (isUnknown && onClearUnknown) {
      onClearUnknown();
    }
    const formatted = minutesToTime(clamped);
    setManualText(formatted);
    onChange(formatted);
  };

  const handleSelectHour = (h: number) => {
    if (isHourDisabled(h)) return;
    let m = isUnknown ? 0 : currentMinute;
    if (blockPastToday && h === nowHour && m <= nowMinute) {
      const nextPreset = MINUTE_PRESETS.find((preset) => preset > nowMinute);
      if (nextPreset === undefined) return;
      m = nextPreset;
    }
    applyMinutes(h * 60 + m);
  };

  const handleSelectMinute = (m: number) => {
    if (isMinuteDisabled(m)) return;
    const h = isUnknown ? Math.max(minHour, Math.min(maxHour, currentHour)) : currentHour;
    if (isHourDisabled(h)) return;
    applyMinutes(h * 60 + m);
  };

  const handleStep = (delta: number) => {
    const candidate = currentMinutes + delta;
    if (delta > 0 && blockPastToday && candidate <= nowTotalMinutes) {
      const nextFutureSlot = Math.ceil((nowTotalMinutes + 1) / 5) * 5;
      if (nextFutureSlot <= 23 * 60 + 55) {
        applyMinutes(nextFutureSlot);
      }
      return;
    }
    applyMinutes(candidate);
  };

  const handleManualChange = (raw: string) => {
    const cleaned = raw.replace(/[^\d:]/g, '').slice(0, 5);
    setManualText(cleaned);
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(cleaned)) {
      const parsedMins = timeToMinutes(cleaned);
      if (isTimeTotalBlocked(parsedMins)) return;
      if (isUnknown && onClearUnknown) onClearUnknown();
      onChange(cleaned);
    }
  };

  const isMinusDisabled = isTimeTotalBlocked(Math.max(0, currentMinutes - 5));
  const isPlusDisabled = blockPastDay || currentMinutes >= 23 * 60 + 55;

  const triggerCls = isPublic
    ? 'bg-[#FCF7F8] dark:bg-[#1B1216] border-[#E8D5DB] dark:border-[#4A2E38] text-[#2A181F] dark:text-[#FAF2F4] hover:border-[#6B1D3A]/60'
    : 'bg-surface-card border-outline text-on-surface hover:border-primary/70';
  const accentBg = isPublic ? 'bg-[#6B1D3A] text-white' : 'bg-primary-deep text-white';
  const disabledSlotCls =
    'disabled:opacity-40 disabled:bg-[#F3EEEB] dark:disabled:bg-[#241F1C] disabled:text-[#9E9089] dark:disabled:text-[#6F625B] disabled:border-[#E6DDD7] dark:disabled:border-[#2E2723] disabled:cursor-not-allowed disabled:hover:bg-[#F3EEEB] dark:disabled:hover:bg-[#241F1C]';

  const displayLabel = isUnknown
    ? 'დრო უცნობია (შეარჩიეთ)'
    : value && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
      ? value
      : placeholder;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        ref={triggerRef}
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

      {open &&
        popoverRect &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            data-eko-portal-menu="true"
            style={{
              position: 'fixed',
              top: `${popoverRect.top}px`,
              left: `${popoverRect.left}px`,
              width: `${popoverRect.width}px`,
            }}
            className="z-[9999] max-h-[90dvh] overflow-y-auto rounded-2xl border border-[#DCD2CA] dark:border-[#3D3430] bg-[#FFFFFF] dark:bg-[#1E1A18] text-[#261D19] dark:text-[#F5EFEA] shadow-2xl p-3 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold opacity-85 truncate">აირჩიეთ საათი და წუთი</span>
              <div className="flex items-center gap-1.5 shrink-0">
                {showPastToggle && (
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includePastTimes}
                    data-testid="time-picker-allow-past-toggle"
                    onClick={() => setIncludePastTimes((prev) => !prev)}
                    className={`inline-flex items-center gap-1.5 h-7 px-2 rounded-lg border text-[10.5px] font-bold transition-colors cursor-pointer whitespace-nowrap ${
                      includePastTimes
                        ? 'bg-[#9E5242] text-white border-[#9E5242]'
                        : 'bg-[#F5EFEA] dark:bg-[#2A2421] text-[#6E5F58] dark:text-[#C4B6AF] border-[#DCD2CA] dark:border-[#3D3430] hover:border-[#9E5242]/50'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full transition-colors ${
                        includePastTimes ? 'bg-white' : 'bg-[#B4A59D] dark:bg-[#6E6059]'
                      }`}
                    />
                    <span>გასული დროებიც</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="w-7 h-7 rounded-lg flex items-center justify-center hover:bg-[#F5EFEA] dark:hover:bg-[#2A2421] cursor-pointer shrink-0"
                  aria-label="დახურვა"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Hour grid (08 - 23) */}
            <div className="text-[11px] font-semibold text-[#7D6E67] dark:text-[#B3A49C] mb-1">
              საათი
            </div>
            <div className="grid grid-cols-4 gap-1.5 mb-3">
              {hours.map((h) => {
                const disabled = isHourDisabled(h);
                const selected = !isUnknown && !disabled && currentHour === h;
                return (
                  <button
                    key={h}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleSelectHour(h)}
                    className={`min-h-[38px] rounded-xl text-xs font-bold border transition-all cursor-pointer ${disabledSlotCls} ${
                      selected
                        ? `${accentBg} border-transparent shadow-xs`
                        : 'border-[#DCD2CA] dark:border-[#3D3430] hover:bg-[#F5EFEA] dark:hover:bg-[#2A2421]'
                    }`}
                  >
                    {String(h).padStart(2, '0')}:00
                  </button>
                );
              })}
            </div>

            {/* Minute presets */}
            <div className="text-[11px] font-semibold text-[#7D6E67] dark:text-[#B3A49C] mb-1">
              წუთი
            </div>
            <div className="grid grid-cols-4 gap-1.5 mb-3">
              {MINUTE_PRESETS.map((m) => {
                const disabled = isMinuteDisabled(m);
                const selected = !isUnknown && !disabled && currentMinute === m;
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={disabled}
                    onClick={() => handleSelectMinute(m)}
                    className={`min-h-[38px] rounded-xl text-xs font-bold border transition-all cursor-pointer ${disabledSlotCls} ${
                      selected
                        ? `${accentBg} border-transparent shadow-xs`
                        : 'border-[#DCD2CA] dark:border-[#3D3430] hover:bg-[#F5EFEA] dark:hover:bg-[#2A2421]'
                    }`}
                  >
                    :{String(m).padStart(2, '0')}
                  </button>
                );
              })}
            </div>

            {/* Fine steppers (-5 / +5) + direct HH:MM input */}
            <div className="flex items-center gap-1.5 pt-2.5 border-t border-[#E6DCD4] dark:border-[#342C28]">
              <button
                type="button"
                disabled={isMinusDisabled}
                onClick={() => handleStep(-5)}
                className={`min-h-[38px] px-2.5 rounded-xl border border-[#DCD2CA] dark:border-[#3D3430] hover:bg-[#F5EFEA] dark:hover:bg-[#2A2421] text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${disabledSlotCls}`}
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
                disabled={isPlusDisabled}
                onClick={() => handleStep(5)}
                className={`min-h-[38px] px-2.5 rounded-xl border border-[#DCD2CA] dark:border-[#3D3430] hover:bg-[#F5EFEA] dark:hover:bg-[#2A2421] text-xs font-bold inline-flex items-center gap-1 cursor-pointer ${disabledSlotCls}`}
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
          </div>,
          document.body
        )}
    </div>
  );
};
