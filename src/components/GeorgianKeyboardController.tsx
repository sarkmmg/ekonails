import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Keyboard } from 'lucide-react';
import {
  convertLatinCharToGeorgian,
  convertLatinTextToGeorgian,
  isEligibleGeorgianInput,
  loadGeorgianKeyboardEnabled,
  saveGeorgianKeyboardEnabled,
} from '../utils/georgianKeyboard';

interface GeorgianKeyboardContextValue {
  enabled: boolean;
  setEnabled: (next: boolean) => void;
  toggle: () => void;
}

const GeorgianKeyboardContext = createContext<GeorgianKeyboardContextValue>({
  enabled: false,
  setEnabled: () => {},
  toggle: () => {},
});

export function useGeorgianKeyboard(): GeorgianKeyboardContextValue {
  return useContext(GeorgianKeyboardContext);
}

/**
 * Safely updates a React-controlled <input> or <textarea> value by invoking
 * the native prototype setter and dispatching a bubbling `input` event.
 */
function insertConvertedTextIntoInput(
  el: HTMLInputElement | HTMLTextAreaElement,
  convertedText: string
) {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const nextVal = el.value.slice(0, start) + convertedText + el.value.slice(end);

  const proto =
    el.tagName === 'TEXTAREA'
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  if (descriptor && typeof descriptor.set === 'function') {
    descriptor.set.call(el, nextVal);
  } else {
    el.value = nextVal;
  }

  const nextCursor = start + convertedText.length;
  try {
    el.setSelectionRange(nextCursor, nextCursor);
  } catch {
    // Ignore inputs that disallow selectionRange
  }

  el.dispatchEvent(new Event('input', { bubbles: true }));
}

interface FloatingBadgeRect {
  top: number;
  left: number;
}

/**
 * Global Georgian Keyboard Controller.
 * Intercepts Latin typing across every eligible text input & textarea (physical keyboards,
 * Tesla touchscreen keyboards, and mobile/tablet soft keyboards) while strictly skipping
 * email, password, url, tel, number, numeric inputMode, readOnly/disabled, and `data-no-ka="true"`.
 */
export const GeorgianKeyboardProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [enabled, setEnabledState] = useState<boolean>(() => loadGeorgianKeyboardEnabled());
  const enabledRef = useRef<boolean>(enabled);
  enabledRef.current = enabled;

  const activeInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const handledKeydownAtRef = useRef<number>(0);
  const [badgeRect, setBadgeRect] = useState<FloatingBadgeRect | null>(null);

  const setEnabled = useCallback((next: boolean) => {
    setEnabledState(next);
    enabledRef.current = next;
    saveGeorgianKeyboardEnabled(next);
  }, []);

  const toggle = useCallback(() => {
    setEnabled(!enabledRef.current);
  }, [setEnabled]);

  const updateBadgePosition = useCallback(() => {
    const el = activeInputRef.current;
    if (!el || !document.body.contains(el)) {
      setBadgeRect(null);
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 16 || rect.bottom < 0 || rect.top > window.innerHeight) {
      setBadgeRect(null);
      return;
    }
    const badgeWidth = 50;
    const clampedLeft = Math.max(8, Math.min(window.innerWidth - badgeWidth - 8, rect.right - badgeWidth - 6));
    const topPos = rect.top > 30 ? rect.top - 24 : Math.min(window.innerHeight - 28, rect.bottom + 4);
    setBadgeRect({ top: topPos, left: clampedLeft });
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!enabledRef.current) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (!e.key || e.key.length !== 1) return;
      if (!isEligibleGeorgianInput(e.target)) return;

      const mapped = convertLatinCharToGeorgian(e.key);
      if (mapped === e.key) return;

      e.preventDefault();
      handledKeydownAtRef.current = performance.now();
      insertConvertedTextIntoInput(e.target, mapped);
    };

    // Virtual / Tesla touchscreen keyboards often fire `beforeinput` with `insertText`
    // while sending `key === 'Unidentified'` on keydown.
    const onBeforeInput = (e: Event) => {
      if (!enabledRef.current) return;
      const inputEvent = e as InputEvent;
      if (inputEvent.inputType !== 'insertText' || !inputEvent.data) return;
      if (performance.now() - handledKeydownAtRef.current < 35) return;
      if (!isEligibleGeorgianInput(e.target)) return;

      const converted = convertLatinTextToGeorgian(inputEvent.data);
      if (converted === inputEvent.data) return;

      e.preventDefault();
      insertConvertedTextIntoInput(e.target, converted);
    };

    const onFocusIn = (e: FocusEvent) => {
      if (isEligibleGeorgianInput(e.target)) {
        activeInputRef.current = e.target;
        updateBadgePosition();
      } else {
        activeInputRef.current = null;
        setBadgeRect(null);
      }
    };

    const onFocusOut = () => {
      window.setTimeout(() => {
        const current = document.activeElement;
        if (isEligibleGeorgianInput(current)) {
          activeInputRef.current = current;
          updateBadgePosition();
        } else {
          activeInputRef.current = null;
          setBadgeRect(null);
        }
      }, 60);
    };

    const onReposition = () => {
      if (activeInputRef.current) {
        updateBadgePosition();
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('beforeinput', onBeforeInput, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    window.addEventListener('scroll', onReposition, true);
    window.addEventListener('resize', onReposition);

    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('beforeinput', onBeforeInput, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      window.removeEventListener('scroll', onReposition, true);
      window.removeEventListener('resize', onReposition);
    };
  }, [updateBadgePosition]);

  return (
    <GeorgianKeyboardContext.Provider value={{ enabled, setEnabled, toggle }}>
      {children}
      {badgeRect && (
        <button
          type="button"
          onMouseDown={(e) => {
            // Keep focus inside the active input when tapping the indicator badge
            e.preventDefault();
          }}
          onClick={toggle}
          style={{
            position: 'fixed',
            top: `${badgeRect.top}px`,
            left: `${badgeRect.left}px`,
          }}
          title={
            enabled
              ? 'ქართული კლავიატურა ჩართულია — დააჭირეთ გამოსართავად'
              : 'ინგლისური კლავიატურა — დააჭირეთ ქართულზე გადასართავად'
          }
          className={`z-[9990] px-2 py-0.5 rounded-full text-[11px] font-bold tracking-wide shadow-md border transition-colors cursor-pointer select-none ${
            enabled
              ? 'bg-primary text-white border-primary'
              : 'bg-surface-container-highest/95 text-on-surface-variant border-outline-variant hover:border-primary/50'
          }`}
        >
          {enabled ? 'ქარ' : 'EN'}
        </button>
      )}
    </GeorgianKeyboardContext.Provider>
  );
};

interface GeorgianKeyboardTogglePillProps {
  variant?: 'admin' | 'public' | 'sidebar';
  className?: string;
}

export const GeorgianKeyboardTogglePill: React.FC<GeorgianKeyboardTogglePillProps> = ({
  variant = 'admin',
  className = '',
}) => {
  const { enabled, toggle } = useGeorgianKeyboard();

  if (variant === 'public') {
    return (
      <button
        type="button"
        onClick={toggle}
        title={
          enabled
            ? 'ქართული კლავიატურა აქტიურია (ლათინური ასოები იკრიფება ქართულად)'
            : 'ჩართეთ ჩაშენებული ქართული კლავიატურა'
        }
        className={`inline-flex items-center gap-1.5 min-h-[36px] px-2.5 sm:px-3 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer shrink-0 ${
          enabled
            ? 'bg-[#6B1D3A] text-white border-[#6B1D3A] shadow-sm'
            : 'bg-white dark:bg-[#23191D] text-[#5C3A45] dark:text-[#E5C9D1] border-[#E8D0D7] dark:border-[#4A2E38] hover:border-[#6B1D3A]/60'
        } ${className}`}
      >
        <Keyboard className="w-3.5 h-3.5 shrink-0" />
        <span>{enabled ? 'ქარ' : 'EN'}</span>
      </button>
    );
  }

  if (variant === 'sidebar') {
    return (
      <button
        type="button"
        onClick={toggle}
        title="ჩაშენებული ქართული კლავიატურა (QWERTY -> ქართული)"
        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-xs font-semibold transition-all cursor-pointer ${
          enabled
            ? 'bg-primary/12 text-primary border-primary/40'
            : 'bg-surface-container-low text-on-surface-variant border-outline-variant/60 hover:bg-surface-container-high'
        } ${className}`}
      >
        <span className="inline-flex items-center gap-2">
          <Keyboard className="w-4 h-4 shrink-0" />
          <span>კლავიატურა</span>
        </span>
        <span
          className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
            enabled
              ? 'bg-primary text-white'
              : 'bg-surface-container-highest text-on-surface-variant'
          }`}
        >
          {enabled ? 'ქარ' : 'EN'}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={
        enabled
          ? 'ქართული კლავიატურა ჩართულია — დააჭირეთ EN რეჟიმზე გადასართავად'
          : 'ჩართეთ ჩაშენებული ქართული კლავიატურა'
      }
      className={`inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1.5 rounded-full text-xs font-bold border transition-all cursor-pointer shrink-0 ${
        enabled
          ? 'bg-primary text-white border-primary shadow-sm'
          : 'bg-surface-container-high text-on-surface-variant border-outline-variant/70 hover:text-on-surface'
      } ${className}`}
    >
      <Keyboard className="w-3.5 h-3.5 shrink-0" />
      <span>{enabled ? 'ქარ' : 'EN'}</span>
    </button>
  );
};
