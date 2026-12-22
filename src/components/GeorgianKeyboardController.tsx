import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Keyboard } from 'lucide-react';
import {
  convertInsertedLatinDelta,
  convertLatinCharToGeorgian,
  convertLatinTextToGeorgian,
  isEligibleGeorgianInput,
  loadGeorgianKeyboardEnabled,
  resolveLatinCharFromKeyboardEvent,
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

const SKIPPED_INPUT_TYPES = new Set([
  'insertFromPaste',
  'insertFromPasteAsQuotation',
  'insertFromDrop',
  'insertFromYank',
  'insertReplacementText',
  'historyUndo',
  'historyRedo',
]);

function shouldProcessInputEventType(inputType: string | undefined): boolean {
  if (!inputType) return true;
  if (SKIPPED_INPUT_TYPES.has(inputType)) return false;
  if (inputType.startsWith('delete')) return false;
  return (
    inputType === 'insertText' ||
    inputType === 'insertCompositionText' ||
    inputType === 'insertFromComposition'
  );
}

/**
 * Sets the value of a React-controlled <input> or <textarea> via its native prototype
 * setter and preserves caret position.
 */
function applyNativeValueAndCaret(
  el: HTMLInputElement | HTMLTextAreaElement,
  nextVal: string,
  nextCursor: number
) {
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

  try {
    el.setSelectionRange(nextCursor, nextCursor);
  } catch {
    // Ignore inputs that disallow selectionRange
  }
}

interface FloatingBadgeRect {
  top: number;
  left: number;
}

/**
 * Global Georgian Keyboard Controller.
 * Intercepts Latin typing across every eligible text input & textarea (physical keyboards,
 * Tesla touchscreen keyboards, Android TV Leanback IME, and mobile/tablet soft keyboards)
 * while strictly skipping email, password, url, tel, number, numeric inputMode,
 * readOnly/disabled, and `data-no-ka="true"`.
 */
export const GeorgianKeyboardProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [enabled, setEnabledState] = useState<boolean>(() => loadGeorgianKeyboardEnabled());
  const enabledRef = useRef<boolean>(enabled);
  enabledRef.current = enabled;

  const activeInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const savedInputAttrsRef = useRef<
    WeakMap<
      HTMLInputElement | HTMLTextAreaElement,
      { autocapitalize: string | null; autocorrect: string | null; spellcheck: string | null }
    >
  >(new WeakMap());
  const handledKeydownAtRef = useRef<number>(0);
  const lastKnownValuesRef = useRef<WeakMap<HTMLInputElement | HTMLTextAreaElement, string>>(
    new WeakMap()
  );
  const isDispatchingSyntheticRef = useRef<boolean>(false);
  const [badgeRect, setBadgeRect] = useState<FloatingBadgeRect | null>(null);

  const syncInputCapitalizeAttrs = useCallback(
    (el: HTMLInputElement | HTMLTextAreaElement | null, isGeorgianActive: boolean) => {
      if (!el) return;
      if (isGeorgianActive) {
        if (!savedInputAttrsRef.current.has(el)) {
          savedInputAttrsRef.current.set(el, {
            autocapitalize: el.getAttribute('autocapitalize'),
            autocorrect: el.getAttribute('autocorrect'),
            spellcheck: el.getAttribute('spellcheck'),
          });
        }
        el.setAttribute('autocapitalize', 'none');
        el.setAttribute('autocorrect', 'off');
        el.setAttribute('spellcheck', 'false');
      } else {
        const orig = savedInputAttrsRef.current.get(el);
        if (orig) {
          if (orig.autocapitalize === null) el.removeAttribute('autocapitalize');
          else el.setAttribute('autocapitalize', orig.autocapitalize);
          if (orig.autocorrect === null) el.removeAttribute('autocorrect');
          else el.setAttribute('autocorrect', orig.autocorrect);
          if (orig.spellcheck === null) el.removeAttribute('spellcheck');
          else el.setAttribute('spellcheck', orig.spellcheck);
          savedInputAttrsRef.current.delete(el);
        }
      }
    },
    []
  );

  const setEnabled = useCallback(
    (next: boolean) => {
      setEnabledState(next);
      enabledRef.current = next;
      saveGeorgianKeyboardEnabled(next);
      const active = activeInputRef.current;
      if (active) {
        lastKnownValuesRef.current.set(active, active.value);
        syncInputCapitalizeAttrs(active, next);
      }
    },
    [syncInputCapitalizeAttrs]
  );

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
    const insertConvertedTextIntoInput = (
      el: HTMLInputElement | HTMLTextAreaElement,
      convertedText: string
    ) => {
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      const nextVal = el.value.slice(0, start) + convertedText + el.value.slice(end);
      const nextCursor = start + convertedText.length;

      applyNativeValueAndCaret(el, nextVal, nextCursor);
      lastKnownValuesRef.current.set(el, nextVal);

      isDispatchingSyntheticRef.current = true;
      try {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      } finally {
        isDispatchingSyntheticRef.current = false;
      }
    };

    const convertInputElementDelta = (
      el: HTMLInputElement | HTMLTextAreaElement,
      insertedDataHint?: string | null
    ) => {
      const currentValue = el.value;
      const prevValue = lastKnownValuesRef.current.get(el) ?? '';
      const caretPos = el.selectionStart ?? currentValue.length;

      const result = convertInsertedLatinDelta(prevValue, currentValue, caretPos, insertedDataHint);
      if (!result.changed) {
        lastKnownValuesRef.current.set(el, currentValue);
        return;
      }

      applyNativeValueAndCaret(el, result.value, result.caret);
      lastKnownValuesRef.current.set(el, result.value);

      // Notify React controlled state of the converted Georgian value.
      isDispatchingSyntheticRef.current = true;
      try {
        el.dispatchEvent(new Event('input', { bubbles: true }));
      } finally {
        isDispatchingSyntheticRef.current = false;
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!isEligibleGeorgianInput(e.target)) return;
      lastKnownValuesRef.current.set(e.target, e.target.value);

      if (!enabledRef.current) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;

      const latinChar = resolveLatinCharFromKeyboardEvent(e);
      if (!latinChar) return;

      const mapped = convertLatinCharToGeorgian(latinChar);
      if (mapped === latinChar) return;

      e.preventDefault();
      handledKeydownAtRef.current = performance.now();
      insertConvertedTextIntoInput(e.target, mapped);
    };

    // Virtual / Tesla touchscreen keyboards often fire `beforeinput` with `insertText`
    // while sending `key === 'Unidentified'` on keydown.
    const onBeforeInput = (e: Event) => {
      if (!isEligibleGeorgianInput(e.target)) return;
      lastKnownValuesRef.current.set(e.target, e.target.value);

      if (!enabledRef.current) return;
      const inputEvent = e as InputEvent;
      if (inputEvent.inputType !== 'insertText' || !inputEvent.data) return;
      if (!inputEvent.cancelable) return;
      if (performance.now() - handledKeydownAtRef.current < 35) return;

      const converted = convertLatinTextToGeorgian(inputEvent.data);
      if (converted === inputEvent.data) return;

      e.preventDefault();
      handledKeydownAtRef.current = performance.now();
      insertConvertedTextIntoInput(e.target, converted);
    };

    // Android TV (TCL Leanback IME), Gboard, Samsung & virtual IME keyboards frequently emit
    // `key === 'Unidentified'` and non-cancellable `insertCompositionText` / `input` events.
    const onInput = (e: Event) => {
      if (isDispatchingSyntheticRef.current) return;
      if (!isEligibleGeorgianInput(e.target)) return;

      if (!enabledRef.current) {
        lastKnownValuesRef.current.set(e.target, e.target.value);
        return;
      }

      const inputEvent = e as InputEvent;
      if (!shouldProcessInputEventType(inputEvent.inputType)) {
        lastKnownValuesRef.current.set(e.target, e.target.value);
        return;
      }

      convertInputElementDelta(e.target, inputEvent.data);
    };

    // Final safety net for IMEs that hold composition until commit.
    const onCompositionEnd = (e: CompositionEvent) => {
      if (isDispatchingSyntheticRef.current) return;
      if (!isEligibleGeorgianInput(e.target)) return;

      if (!enabledRef.current) {
        lastKnownValuesRef.current.set(e.target, e.target.value);
        return;
      }

      convertInputElementDelta(e.target, e.data);
    };

    const onFocusIn = (e: FocusEvent) => {
      if (activeInputRef.current && activeInputRef.current !== e.target) {
        syncInputCapitalizeAttrs(activeInputRef.current, false);
      }
      if (isEligibleGeorgianInput(e.target)) {
        activeInputRef.current = e.target;
        lastKnownValuesRef.current.set(e.target, e.target.value);
        syncInputCapitalizeAttrs(e.target, enabledRef.current);
        updateBadgePosition();
      } else {
        activeInputRef.current = null;
        setBadgeRect(null);
      }
    };

    const onFocusOut = () => {
      const prevEl = activeInputRef.current;
      window.setTimeout(() => {
        const current = document.activeElement;
        if (prevEl && prevEl !== current) {
          syncInputCapitalizeAttrs(prevEl, false);
        }
        if (isEligibleGeorgianInput(current)) {
          activeInputRef.current = current;
          lastKnownValuesRef.current.set(current, current.value);
          syncInputCapitalizeAttrs(current, enabledRef.current);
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
    document.addEventListener('input', onInput, true);
    document.addEventListener('compositionend', onCompositionEnd, true);
    document.addEventListener('focusin', onFocusIn, true);
    document.addEventListener('focusout', onFocusOut, true);
    window.addEventListener('scroll', onReposition, true);
    window.addEventListener('resize', onReposition);

    return () => {
      document.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('beforeinput', onBeforeInput, true);
      document.removeEventListener('input', onInput, true);
      document.removeEventListener('compositionend', onCompositionEnd, true);
      document.removeEventListener('focusin', onFocusIn, true);
      document.removeEventListener('focusout', onFocusOut, true);
      window.removeEventListener('scroll', onReposition, true);
      window.removeEventListener('resize', onReposition);
    };
  }, [updateBadgePosition, syncInputCapitalizeAttrs]);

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
