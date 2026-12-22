export const GEORGIAN_KEYBOARD_STORAGE_KEY = 'ekonails_ka_keyboard';

/**
 * Standard Georgian QWERTY mapping (Mkhedruli).
 * Shift-distinct keys: T→ტ, J→ჟ, R→ღ, S→შ, C→ჩ, Z→ძ, W→ჭ.
 * Non-distinct uppercase keys map to their Georgian letter so auto-capitalization
 * on mobile & Tesla touchscreens works seamlessly.
 */
export const GEORGIAN_QWERTY_MAP: Readonly<Record<string, string>> = {
  a: 'ა',
  A: 'ა',
  b: 'ბ',
  B: 'ბ',
  g: 'გ',
  G: 'გ',
  d: 'დ',
  D: 'დ',
  e: 'ე',
  E: 'ე',
  v: 'ვ',
  V: 'ვ',
  z: 'ზ',
  t: 'თ',
  T: 'ტ',
  i: 'ი',
  I: 'ი',
  k: 'კ',
  K: 'კ',
  l: 'ლ',
  L: 'ლ',
  m: 'მ',
  M: 'მ',
  n: 'ნ',
  N: 'ნ',
  o: 'ო',
  O: 'ო',
  p: 'პ',
  P: 'პ',
  J: 'ჟ',
  r: 'რ',
  R: 'ღ',
  s: 'ს',
  S: 'შ',
  u: 'უ',
  U: 'უ',
  f: 'ფ',
  F: 'ფ',
  q: 'ქ',
  Q: 'ქ',
  y: 'ყ',
  Y: 'ყ',
  c: 'ც',
  C: 'ჩ',
  Z: 'ძ',
  w: 'წ',
  W: 'ჭ',
  x: 'ხ',
  X: 'ხ',
  j: 'ჯ',
  h: 'ჰ',
  H: 'ჰ',
};

/**
 * Reverse map for bidirectional search matching (Georgian -> canonical Latin key).
 */
const GEORGIAN_TO_LATIN_SEARCH: Readonly<Record<string, string>> = {
  ა: 'a',
  ბ: 'b',
  გ: 'g',
  დ: 'd',
  ე: 'e',
  ვ: 'v',
  ზ: 'z',
  თ: 't',
  ი: 'i',
  კ: 'k',
  ლ: 'l',
  მ: 'm',
  ნ: 'n',
  ო: 'o',
  პ: 'p',
  ჟ: 'j',
  რ: 'r',
  ს: 's',
  ტ: 't',
  უ: 'u',
  ფ: 'f',
  ქ: 'q',
  ღ: 'g',
  ყ: 'y',
  შ: 's',
  ჩ: 'c',
  ც: 'c',
  ძ: 'z',
  წ: 'w',
  ჭ: 'w',
  ხ: 'x',
  ჯ: 'j',
  ჰ: 'h',
};

const GEORGIAN_TO_PHONETIC_LATIN: Readonly<Record<string, string>> = {
  ა: 'a',
  ბ: 'b',
  გ: 'g',
  დ: 'd',
  ე: 'e',
  ვ: 'v',
  ზ: 'z',
  თ: 't',
  ი: 'i',
  კ: 'k',
  ლ: 'l',
  მ: 'm',
  ნ: 'n',
  ო: 'o',
  პ: 'p',
  ჟ: 'zh',
  რ: 'r',
  ს: 's',
  ტ: 't',
  უ: 'u',
  ფ: 'p',
  ქ: 'k',
  ღ: 'gh',
  ყ: 'k',
  შ: 'sh',
  ჩ: 'ch',
  ც: 'ts',
  ძ: 'dz',
  წ: 'ts',
  ჭ: 'ch',
  ხ: 'kh',
  ჯ: 'j',
  ჰ: 'h',
};

export function convertLatinCharToGeorgian(char: string): string {
  if (!char || char.length !== 1) return char;
  return GEORGIAN_QWERTY_MAP[char] ?? char;
}

/**
 * Resolves the exact case-sensitive Latin character from a KeyboardEvent without
 * calling `.toLowerCase()` before lookup.
 * - Preserves Shift-distinct uppercase letters (`T→ტ`, `W→ჭ`, `S→შ`, `C→ჩ`, `Z→ძ`, `J→ჟ`, `R→ღ`).
 * - Handles keyboards/WebViews where `shiftKey` is true while `key` is lowercase or `Unidentified` with `KeyX` code.
 */
export function resolveLatinCharFromKeyboardEvent(event: {
  key?: string;
  code?: string;
  shiftKey?: boolean;
}): string | null {
  const rawKey = typeof event.key === 'string' ? event.key : '';
  const shift = Boolean(event.shiftKey);

  if (rawKey.length === 1 && /^[a-zA-Z]$/.test(rawKey)) {
    if (shift && rawKey >= 'a' && rawKey <= 'z') {
      return rawKey.toUpperCase();
    }
    return rawKey;
  }

  const rawCode = typeof event.code === 'string' ? event.code : '';
  if ((rawKey === 'Unidentified' || rawKey === 'Process' || !rawKey) && /^Key[A-Z]$/.test(rawCode)) {
    const letter = rawCode.slice(3);
    return shift ? letter : letter.toLowerCase();
  }

  return null;
}

export function convertLatinTextToGeorgian(text: string): string {
  if (!text) return '';
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    out += GEORGIAN_QWERTY_MAP[ch] ?? ch;
  }
  return out;
}

export interface ConvertedInputDeltaResult {
  value: string;
  caret: number;
  changed: boolean;
}

/**
 * Converts ONLY the newly inserted Latin characters in an input/composition update
 * while strictly preserving all pre-existing text (including earlier English text)
 * and maintaining the exact caret position.
 *
 * Used by Android TV (TCL Leanback IME), Gboard, Samsung Keyboard, and other virtual/IME
 * keyboards that fire `keydown` with `key === 'Unidentified'` and emit `input` /
 * `insertCompositionText` / `compositionend` events instead of cancellable keydown events.
 */
export function convertInsertedLatinDelta(
  prevValue: string,
  nextValue: string,
  caretPos: number,
  insertedDataHint?: string | null
): ConvertedInputDeltaResult {
  const safeCaret = Math.max(0, Math.min(nextValue.length, caretPos));
  if (!nextValue) {
    return { value: nextValue, caret: safeCaret, changed: false };
  }

  // Fast & exact path: when the InputEvent provides `data` matching the slice ending at caret,
  // convert ONLY that inserted/composed slice (protects against stale prevValue after React prefill).
  if (insertedDataHint && insertedDataHint.length > 0 && safeCaret >= insertedDataHint.length) {
    const sliceStart = safeCaret - insertedDataHint.length;
    if (nextValue.slice(sliceStart, safeCaret) === insertedDataHint) {
      const convertedHint = convertLatinTextToGeorgian(insertedDataHint);
      if (convertedHint === insertedDataHint) {
        return { value: nextValue, caret: safeCaret, changed: false };
      }
      const value = nextValue.slice(0, sliceStart) + convertedHint + nextValue.slice(safeCaret);
      return {
        value,
        caret: sliceStart + convertedHint.length,
        changed: true,
      };
    }
  }

  // General diff path (when InputEvent.data is absent, e.g. compositionend or legacy IME):
  // Find common suffix strictly to the right of `safeCaret`, then common prefix to the left.
  let suffixLen = 0;
  while (
    nextValue.length - 1 - suffixLen >= safeCaret &&
    prevValue.length - 1 - suffixLen >= 0 &&
    nextValue[nextValue.length - 1 - suffixLen] === prevValue[prevValue.length - 1 - suffixLen]
  ) {
    suffixLen += 1;
  }

  const maxPrefixLen = Math.min(safeCaret, prevValue.length - suffixLen);
  let prefixLen = 0;
  while (prefixLen < maxPrefixLen && nextValue[prefixLen] === prevValue[prefixLen]) {
    prefixLen += 1;
  }

  const insertEnd = safeCaret;
  if (insertEnd <= prefixLen) {
    return { value: nextValue, caret: safeCaret, changed: false };
  }

  const inserted = nextValue.slice(prefixLen, insertEnd);
  const converted = convertLatinTextToGeorgian(inserted);
  if (converted === inserted) {
    return { value: nextValue, caret: safeCaret, changed: false };
  }

  const value = nextValue.slice(0, prefixLen) + converted + nextValue.slice(insertEnd);
  return {
    value,
    caret: prefixLen + converted.length,
    changed: true,
  };
}

export function georgianToSearchLatin(text: string): string {
  if (!text) return '';
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    out += GEORGIAN_TO_LATIN_SEARCH[ch] ?? ch.toLowerCase();
  }
  return out;
}

export function georgianToPhoneticLatin(text: string): string {
  if (!text) return '';
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    out += GEORGIAN_TO_PHONETIC_LATIN[ch] ?? ch.toLowerCase();
  }
  return out;
}

/**
 * Matches a candidate Georgian/mixed string against a user query typed in EITHER
 * Georgian Unicode OR Latin QWERTY / phonetic transliteration (e.g. "დიღ", "dig", "diR", "mar").
 * Returns match rank: 2 = startsWith match, 1 = contains match, 0 = no match.
 */
export function matchGeorgianOrTranslitRank(candidate: string, rawQuery: string): 0 | 1 | 2 {
  const q = rawQuery.trim();
  if (!q) return 1;
  const cand = candidate.trim();
  if (!cand) return 0;

  const candLower = cand.toLowerCase();
  const qLower = q.toLowerCase();

  // 1. Direct exact substring / prefix match
  if (candLower.startsWith(qLower)) return 2;

  // 2. QWERTY Latin -> Georgian conversion (case-sensitive for R/S/T/C/Z/W/J, plus lowercase variant)
  const qAsKa = convertLatinTextToGeorgian(q);
  const qLowerAsKa = convertLatinTextToGeorgian(qLower);
  if (candLower.startsWith(qAsKa) || candLower.startsWith(qLowerAsKa)) return 2;

  // 3. Georgian candidate -> Latin canonical & phonetic representations
  const candQwerty = georgianToSearchLatin(cand);
  const candPhonetic = georgianToPhoneticLatin(cand);
  if (candQwerty.startsWith(qLower) || candPhonetic.startsWith(qLower)) return 2;

  // Check word-level startsWith (e.g., typing "დიღ" or "dig" matches "დიდი დიღომი")
  const candWords = candLower.split(/[\s,.-]+/).filter(Boolean);
  for (const w of candWords) {
    if (
      w.startsWith(qLower) ||
      w.startsWith(qAsKa) ||
      w.startsWith(qLowerAsKa) ||
      georgianToSearchLatin(w).startsWith(qLower) ||
      georgianToPhoneticLatin(w).startsWith(qLower)
    ) {
      return 2;
    }
  }

  // Substring matches
  if (
    candLower.includes(qLower) ||
    candLower.includes(qAsKa) ||
    candLower.includes(qLowerAsKa) ||
    candQwerty.includes(qLower) ||
    candPhonetic.includes(qLower)
  ) {
    return 1;
  }

  return 0;
}

export function matchesGeorgianOrTranslit(candidate: string, rawQuery: string): boolean {
  return matchGeorgianOrTranslitRank(candidate, rawQuery) > 0;
}

const EXCLUDED_INPUT_TYPES = new Set([
  'email',
  'password',
  'url',
  'tel',
  'number',
  'date',
  'time',
  'datetime-local',
  'month',
  'week',
  'color',
  'file',
  'range',
  'checkbox',
  'radio',
  'hidden',
  'submit',
  'button',
  'reset',
]);

const EXCLUDED_INPUT_MODES = new Set(['numeric', 'decimal', 'tel', 'email', 'url']);

/**
 * Determines whether a DOM element should receive live Latin -> Georgian conversion.
 * Technical inputs (email, password, url, tel, number, numeric inputMode, readOnly, disabled,
 * or elements marked with `data-no-ka="true"`) are strictly excluded.
 */
export function isEligibleGeorgianInput(el: EventTarget | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (!el || typeof el !== 'object') return false;
  const node = el as HTMLElement;
  const tag = (node.tagName || '').toUpperCase();
  if (tag !== 'INPUT' && tag !== 'TEXTAREA') return false;

  const inputEl = node as HTMLInputElement | HTMLTextAreaElement;
  if (inputEl.disabled || inputEl.readOnly) return false;
  if (inputEl.getAttribute('data-no-ka') === 'true') return false;
  if (typeof inputEl.closest === 'function' && inputEl.closest('[data-no-ka="true"]')) return false;

  const inputMode = (inputEl.getAttribute('inputmode') || '').trim().toLowerCase();
  if (inputMode && EXCLUDED_INPUT_MODES.has(inputMode)) return false;

  if (tag === 'INPUT') {
    const type = ((inputEl as HTMLInputElement).type || 'text').trim().toLowerCase();
    if (EXCLUDED_INPUT_TYPES.has(type)) return false;
  }

  return true;
}

export function loadGeorgianKeyboardEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(GEORGIAN_KEYBOARD_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveGeorgianKeyboardEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(GEORGIAN_KEYBOARD_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // Ignore storage quota errors
  }
}
