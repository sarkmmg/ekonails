import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';

export interface CustomSelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface CustomSelectProps {
  value: string;
  onChange: (nextValue: string) => void;
  options: CustomSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  id?: string;
  testId?: string;
  variant?: 'admin' | 'public';
  size?: 'xs' | 'sm' | 'md';
  className?: string;
  triggerClassName?: string;
  menuMinWidth?: number;
}

interface MenuPosition {
  top: number;
  left: number;
  width: number;
  maxHeight: number;
}

/**
 * Tesla-browser & mobile-safe custom DOM dropdown replacing native `<select>`.
 * Renders its listbox into `document.body` via React Portal with a 100% solid opaque
 * background (`#FFFFFF` light / `#1E1A18` dark), crisp border, `shadow-2xl`, and `z-[9999]`
 * so parent `overflow-hidden` never clips it and underlying text never bleeds through.
 */
export const CustomSelect: React.FC<CustomSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'აირჩიეთ...',
  disabled = false,
  ariaLabel,
  id,
  testId,
  variant = 'admin',
  size = 'md',
  className = '',
  triggerClassName = '',
  menuMinWidth,
}) => {
  const [open, setOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(-1);
  const [menuPos, setMenuPos] = useState<MenuPosition | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value) || null,
    [options, value]
  );

  const computePosition = useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const margin = 8;
    const gap = 6;
    const preferredMaxH = 264;

    const width = Math.min(
      Math.max(rect.width, menuMinWidth ?? 0),
      Math.max(180, vw - margin * 2)
    );
    let left = rect.left;
    if (left + width > vw - margin) {
      left = Math.max(margin, vw - margin - width);
    }
    if (left < margin) left = margin;

    const spaceBelow = vh - rect.bottom - margin - gap;
    const spaceAbove = rect.top - margin - gap;
    const estimatedHeight = Math.min(preferredMaxH, Math.max(52, options.length * 40 + 12));

    let top = rect.bottom + gap;
    let maxHeight = Math.min(preferredMaxH, Math.max(120, spaceBelow));

    if (spaceBelow < Math.min(estimatedHeight, 180) && spaceAbove > spaceBelow) {
      maxHeight = Math.min(preferredMaxH, Math.max(120, spaceAbove));
      const actualH = Math.min(estimatedHeight, maxHeight);
      top = Math.max(margin, rect.top - gap - actualH);
    }

    setMenuPos({ top, left, width, maxHeight });
  }, [menuMinWidth, options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
  }, [open, computePosition]);

  useEffect(() => {
    if (!open) return;
    const selectedIdx = options.findIndex((o) => o.value === value && !o.disabled);
    setHighlightedIdx(selectedIdx >= 0 ? selectedIdx : options.findIndex((o) => !o.disabled));

    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (triggerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };

    const handleReposition = () => {
      computePosition();
    };

    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener('mousedown', handleOutside, true);
    document.addEventListener('touchstart', handleOutside, true);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside, true);
      document.removeEventListener('touchstart', handleOutside, true);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open, options, value, computePosition]);

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open]);

  const handleSelect = (opt: CustomSelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    triggerRef.current?.focus();
  };

  const moveHighlight = (direction: 1 | -1) => {
    if (options.length === 0) return;
    let idx = highlightedIdx;
    for (let i = 0; i < options.length; i += 1) {
      idx = (idx + direction + options.length) % options.length;
      if (!options[idx].disabled) {
        setHighlightedIdx(idx);
        return;
      }
    }
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        moveHighlight(1);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else {
        moveHighlight(-1);
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (highlightedIdx >= 0 && options[highlightedIdx]) {
        handleSelect(options[highlightedIdx]);
      }
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  const isPublic = variant === 'public';

  const sizeCls =
    size === 'xs'
      ? 'min-h-[34px] px-2.5 py-1.5 text-xs rounded-lg'
      : size === 'sm'
        ? 'min-h-[38px] px-3 py-1.5 text-xs sm:text-sm rounded-xl'
        : 'min-h-[42px] px-3.5 py-2 text-sm rounded-xl';

  const defaultTriggerTheme = isPublic
    ? 'bg-[#FFFFFF] dark:bg-[#251F1C] border-[#DED5D0] dark:border-[#3D332E] text-[#1E1B1E] dark:text-[#F5EFEA] hover:border-[#9E2A4A]/60 dark:hover:border-[#E598AC]/60 focus:border-[#9E2A4A] dark:focus:border-[#E598AC] disabled:bg-[#FAF8F6] dark:disabled:bg-[#171210] disabled:text-[#6B6166] dark:disabled:text-[#9A8A82]'
    : 'bg-surface border-outline text-on-surface hover:border-primary/70 focus:border-primary-deep disabled:opacity-65';

  const activeRowCls = isPublic
    ? 'bg-[#F8EAEF] dark:bg-[#3A202B] text-[#741A33] dark:text-[#F4B6C9]'
    : 'bg-[#F4E6E1] dark:bg-[#302622] text-[#7D3A2D] dark:text-[#F2B5A7]';

  const hoverRowCls = isPublic
    ? 'hover:bg-[#F7F1F3] dark:hover:bg-[#2B2220] text-[#1E1B1E] dark:text-[#F5EFEA]'
    : 'hover:bg-[#F5EFEA] dark:hover:bg-[#2A2421] text-[#261D19] dark:text-[#F5EFEA]';

  const checkCls = isPublic
    ? 'text-[#9E2A4A] dark:text-[#F4B6C9]'
    : 'text-[#8F4A3B] dark:text-[#E8A08E]';

  return (
    <div className={`relative min-w-0 ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-haspopup="listbox"
        data-testid={testId}
        disabled={disabled}
        onClick={() => {
          if (!disabled) setOpen((prev) => !prev);
        }}
        onKeyDown={handleTriggerKeyDown}
        className={`w-full min-w-0 flex items-center justify-between gap-2 border text-left font-medium outline-none transition-colors cursor-pointer disabled:cursor-not-allowed ${sizeCls} ${defaultTriggerTheme} ${triggerClassName}`}
      >
        <span className={`truncate min-w-0 ${!selectedOption ? 'opacity-65' : ''}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>
        <ChevronDown
          className={`w-4 h-4 shrink-0 opacity-65 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open &&
        !disabled &&
        menuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            aria-label={ariaLabel || placeholder}
            data-eko-portal-menu="true"
            style={{
              position: 'fixed',
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              width: `${menuPos.width}px`,
              maxHeight: `${menuPos.maxHeight}px`,
            }}
            className="z-[9999] overflow-y-auto rounded-2xl border border-[#DCD2CA] dark:border-[#3D3430] bg-[#FFFFFF] dark:bg-[#1E1A18] text-[#261D19] dark:text-[#F5EFEA] shadow-2xl py-1.5"
          >
            {options.length === 0 ? (
              <div className="px-3.5 py-2.5 text-xs text-[#7D6E67] dark:text-[#B3A49C]">
                ვარიანტები არ არის
              </div>
            ) : (
              options.map((opt, idx) => {
                const isSelected = opt.value === value;
                const isHighlighted = idx === highlightedIdx;
                return (
                  <button
                    key={`${opt.value}-${idx}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    disabled={opt.disabled}
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    onClick={() => handleSelect(opt)}
                    className={`w-full min-h-[38px] px-3 py-2 text-left text-xs sm:text-sm font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      isSelected || isHighlighted ? activeRowCls : hoverRowCls
                    }`}
                  >
                    <span className="truncate">{opt.label}</span>
                    {isSelected && <Check className={`w-4 h-4 shrink-0 ${checkCls}`} />}
                  </button>
                );
              })
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
