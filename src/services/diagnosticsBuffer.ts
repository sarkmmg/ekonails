/**
 * In-memory ring buffer for the last 25 runtime errors (`window.onerror`,
 * `unhandledrejection`, and critical app errors) with strict secret & PII
 * redaction before storing or exporting.
 */

export type DiagnosticErrorSource = 'window.onerror' | 'unhandledrejection' | 'console.error' | 'app';

export interface DiagnosticErrorEntry {
  id: string;
  timestamp: string;
  source: DiagnosticErrorSource;
  message: string;
  detail?: string;
}

const MAX_BUFFER_ENTRIES = 25;
const MAX_MESSAGE_LEN = 320;
const MAX_DETAIL_LEN = 240;

const errorBuffer: DiagnosticErrorEntry[] = [];
let bufferInitialized = false;
let entrySeq = 0;

/**
 * Strictly masks API keys, bearer/auth tokens, query params (`?key=`),
 * JWTs, Telegram bot tokens, email addresses, and Georgian phone numbers
 * so no sensitive credential or customer PII ever enters logs or exports.
 */
export function sanitizeLogText(
  raw: unknown,
  options?: { preserveNewlines?: boolean }
): string {
  if (raw === null || raw === undefined) return '';
  let text = typeof raw === 'string' ? raw : String(raw);
  if (!text) return '';

  // 1. Query string secrets (?key=..., &api_key=..., &token=..., etc.)
  text = text.replace(
    /([?&](?:key|api_key|apikey|token|access_token|auth|secret|password)=)[^&\s'"#<>]+/gi,
    '$1[REDACTED_KEY]'
  );

  // 2. Authorization / API key headers in log strings
  text = text.replace(
    /((?:authorization|x-goog-api-key|x-api-key|api-key)[ \t]*[:=][ \t]*)(?:Bearer[ \t]+)?[A-Za-z0-9._~+/=-]{6,}/gi,
    '$1[REDACTED_TOKEN]'
  );

  // 3. Bearer tokens
  text = text.replace(/\bBearer[ \t]+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [REDACTED_TOKEN]');

  // 4. Google / Gemini / AI Studio / OAuth / Brevo / Firebase keys
  text = text.replace(/\bAQ\.[A-Za-z0-9._-]{8,}/g, '[REDACTED_GEMINI_KEY]');
  text = text.replace(/\bAIza[0-9A-Za-z_-]{16,}/g, '[REDACTED_API_KEY]');
  text = text.replace(/\bya29\.[0-9A-Za-z._-]{12,}/g, '[REDACTED_OAUTH_TOKEN]');
  text = text.replace(/\bxkeysib-[0-9A-Za-z_-]{10,}/gi, '[REDACTED_BREVO_KEY]');

  // 5. JWT tokens (header.payload.signature)
  text = text.replace(
    /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    '[REDACTED_JWT]'
  );

  // 6. Telegram bot tokens (e.g. 123456789:AAH...)
  text = text.replace(/\b\d{8,12}:[A-Za-z0-9_-]{24,}\b/g, '[REDACTED_BOT_TOKEN]');

  // 7. Email addresses
  text = text.replace(
    /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
    '[REDACTED_EMAIL]'
  );

  // 8. Georgian mobile & landline phone numbers (+995 5XX XX XX XX, 5XXXXXXXX, 05XXXXXXXX, etc.)
  text = text.replace(
    /(?:\+?995[ \t.-]?)?(?:\(?0?5\d{2}\)?[ \t.-]?\d{2}[ \t.-]?\d{2}[ \t.-]?\d{2}|\(?0?5\d{2}\)?[ \t.-]?\d{3}[ \t.-]?\d{3})\b/g,
    '[REDACTED_PHONE]'
  );
  text = text.replace(/\b(?:\+?995|00995)?5\d{8}\b/g, '[REDACTED_PHONE]');

  if (options?.preserveNewlines) {
    return text
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.replace(/[ \t]+/g, ' ').trimEnd())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  return text.replace(/\s+/g, ' ').trim();
}

function shouldIgnoreNoise(message: string): boolean {
  if (!message) return true;
  // Ignore harmless dev HMR / Vite websocket disconnects or ResizeObserver benign browser warnings
  return (
    /ResizeObserver loop/i.test(message) ||
    /\[vite\].*websocket|failed to connect to websocket/i.test(message)
  );
}

function pushSanitizedEntry(
  source: DiagnosticErrorSource,
  rawMessage: unknown,
  rawDetail?: unknown
): void {
  const cleanMessage = sanitizeLogText(rawMessage).slice(0, MAX_MESSAGE_LEN);
  if (!cleanMessage || shouldIgnoreNoise(cleanMessage)) return;

  const cleanDetail = rawDetail ? sanitizeLogText(rawDetail).slice(0, MAX_DETAIL_LEN) : undefined;

  // Deduplicate immediate identical back-to-back errors within 3 seconds
  const last = errorBuffer[errorBuffer.length - 1];
  const nowIso = new Date().toISOString();
  if (
    last &&
    last.source === source &&
    last.message === cleanMessage &&
    Date.now() - Date.parse(last.timestamp) < 3000
  ) {
    last.timestamp = nowIso;
    return;
  }

  entrySeq += 1;
  errorBuffer.push({
    id: `diag_err_${entrySeq}`,
    timestamp: nowIso,
    source,
    message: cleanMessage,
    ...(cleanDetail ? { detail: cleanDetail } : {}),
  });

  if (errorBuffer.length > MAX_BUFFER_ENTRIES) {
    errorBuffer.splice(0, errorBuffer.length - MAX_BUFFER_ENTRIES);
  }
}

export function recordDiagnosticError(
  source: DiagnosticErrorSource,
  message: unknown,
  detail?: unknown
): void {
  try {
    pushSanitizedEntry(source, message, detail);
  } catch {
    // Diagnostics capture must never throw
  }
}

export function getDiagnosticErrors(): DiagnosticErrorEntry[] {
  return errorBuffer.map((entry) => ({ ...entry }));
}

export function clearDiagnosticErrors(): void {
  errorBuffer.length = 0;
}

function formatUnknownReason(reason: unknown): { message: string; detail?: string } {
  if (reason instanceof Error) {
    const firstStackLine = reason.stack
      ? reason.stack.split('\n').slice(1, 3).join(' | ')
      : undefined;
    return {
      message: `${reason.name || 'Error'}: ${reason.message || 'Unknown error'}`,
      detail: firstStackLine,
    };
  }
  if (typeof reason === 'string') {
    return { message: reason };
  }
  if (reason && typeof reason === 'object') {
    try {
      const obj = reason as { message?: unknown; code?: unknown; status?: unknown };
      if (obj.message) {
        const prefix = obj.code ? `[${String(obj.code)}] ` : '';
        return { message: `${prefix}${String(obj.message)}` };
      }
      return { message: JSON.stringify(reason).slice(0, 260) };
    } catch {
      return { message: 'Unhandled non-serializable rejection' };
    }
  }
  return { message: String(reason ?? 'Unknown rejection') };
}

/**
 * Installs early global runtime error listeners (`window.onerror`,
 * `unhandledrejection`, and critical `console.error` capture).
 * Safe to call multiple times (idempotent).
 */
export function initDiagnosticsBuffer(): void {
  if (bufferInitialized || typeof window === 'undefined') return;
  bufferInitialized = true;

  window.addEventListener('error', (event: ErrorEvent) => {
    const locationParts = [
      event.filename ? event.filename.split('/').pop() : '',
      typeof event.lineno === 'number' && event.lineno > 0 ? `L${event.lineno}` : '',
      typeof event.colno === 'number' && event.colno > 0 ? `C${event.colno}` : '',
    ].filter(Boolean);

    const msg = event.error instanceof Error
      ? `${event.error.name}: ${event.error.message}`
      : event.message || 'Runtime window error';

    pushSanitizedEntry('window.onerror', msg, locationParts.join(':') || undefined);
  });

  window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
    const formatted = formatUnknownReason(event.reason);
    pushSanitizedEntry('unhandledrejection', formatted.message, formatted.detail);
  });

  // Wrap console.error transparently to capture critical app errors in the ring buffer
  const originalConsoleError = console.error.bind(console);
  console.error = (...args: unknown[]) => {
    try {
      const joined = args
        .map((arg) => {
          if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
          if (typeof arg === 'string') return arg;
          if (arg && typeof arg === 'object') {
            try {
              return JSON.stringify(arg).slice(0, 180);
            } catch {
              return '[Object]';
            }
          }
          return String(arg);
        })
        .join(' ');
      pushSanitizedEntry('console.error', joined);
    } catch {
      // Never interfere with console.error
    }
    originalConsoleError(...args);
  };
}
