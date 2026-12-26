import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  Loader2,
  MapPin,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialogConfig, UpdateCheckResult } from '../types';
import { ka } from '../locales/ka';
import { PlaceSuggestion } from '../services/routing';
import {
  commitNumericValue,
  parseLiveNumericDraft,
  sanitizeNumericDraft,
} from '../utils/uiHelpers';
import {
  generateClientAvatars,
  getClientAvatarSrc,
  getClientInitials,
} from '../utils/avatarUtils';

export const ConfirmDialog: React.FC<{
  config: ConfirmDialogConfig | null;
  onClose: () => void;
}> = ({ config, onClose }) => {
  const [busy, setBusy] = useState(false);

  if (!config) return null;

  const handleConfirm = async () => {
    setBusy(true);
    try {
      await config.onConfirm();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const handleCancel = async () => {
    if (!config.onCancel) {
      onClose();
      return;
    }
    setBusy(true);
    try {
      await config.onCancel();
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-2xl bg-surface-card border border-outline p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-xl space-y-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
              config.danger
                ? 'bg-conflict-container text-conflict'
                : 'bg-primary-container text-primary-deep'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 id="confirm-dialog-title" className="text-base font-bold text-on-surface">
              {config.title}
            </h2>
            <p className="text-sm text-on-surface-variant mt-1 leading-relaxed">
              {config.message}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={handleCancel}
            className="h-10 px-4 rounded-xl bg-surface-variant text-on-surface text-sm font-semibold hover:opacity-90 transition-opacity"
          >
            {busy && config.onCancel ? ka.common.loading : config.cancelLabel || ka.common.cancel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleConfirm}
            className={`h-10 px-4 rounded-xl text-sm font-semibold transition-opacity hover:opacity-95 ${
              config.danger
                ? 'bg-conflict text-white'
                : 'bg-primary-deep text-on-primary-deep'
            }`}
          >
            {busy ? ka.common.loading : config.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export const ToastBanner: React.FC<{
  message: string | null;
  tone?: 'success' | 'error' | 'info';
  onDismiss: () => void;
}> = ({ message, tone = 'success', onDismiss }) => {
  if (!message) return null;

  const toneClasses =
    tone === 'error'
      ? 'bg-conflict-container text-on-conflict-container border-conflict/30'
      : tone === 'info'
        ? 'bg-surface-card text-on-surface border-outline'
        : 'bg-fits-container text-on-fits-container border-fits/30';

  return (
    <div className="fixed bottom-[max(5.25rem,calc(4.75rem+env(safe-area-inset-bottom)))] md:bottom-[max(1.5rem,env(safe-area-inset-bottom))] right-3 left-3 md:left-auto md:right-4 md:w-96 z-50 pointer-events-none flex justify-center md:justify-end">
      <div
        role="status"
        className={`pointer-events-auto w-full max-w-full flex items-start gap-2.5 px-3.5 py-3 rounded-2xl border shadow-lg text-xs sm:text-sm font-semibold ${toneClasses}`}
      >
        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
        <span className="flex-1 min-w-0 leading-snug break-words [overflow-wrap:anywhere]">
          {message}
        </span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={ka.common.close}
          className="p-1 rounded-lg hover:bg-black/5 shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};

export const UpdateBanner: React.FC<{
  updateInfo: UpdateCheckResult | null;
  onDismiss: () => void;
  onOpenDetails?: () => void;
  onApplyOta?: () => void;
}> = ({ updateInfo, onDismiss, onOpenDetails, onApplyOta }) => {
  if (!updateInfo || !updateInfo.hasUpdate) return null;

  return (
    <div className="bg-primary-container border-b border-primary/25 px-4 py-2.5">
      <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
        <div className="flex items-center gap-2 text-on-primary-container font-semibold">
          <Download className="w-4 h-4 shrink-0" />
          <span>{ka.settings.updateAvailableBanner(updateInfo.latestVersion)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          {onOpenDetails && (
            <button
              type="button"
              onClick={onOpenDetails}
              className="px-2.5 py-1 rounded-lg bg-surface-card text-on-surface text-xs font-semibold border border-outline hover:bg-surface-variant transition-colors whitespace-nowrap"
            >
              {ka.changelog.btnDetails}
            </button>
          )}
          {updateInfo.otaBundleUrl && onApplyOta && (
            <button
              type="button"
              onClick={onApplyOta}
              className="px-2.5 py-1 rounded-lg bg-surface-card text-on-surface text-xs font-semibold border border-outline flex items-center gap-1 whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5 shrink-0" />
              <span>{ka.settings.applyOta}</span>
            </button>
          )}
          <a
            href={updateInfo.apkDownloadUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="px-2.5 py-1 rounded-lg bg-primary-deep text-on-primary-deep text-xs font-semibold whitespace-nowrap"
          >
            {ka.settings.downloadApk}
          </a>
          <button
            type="button"
            onClick={onDismiss}
            aria-label={ka.common.close}
            className="p-1 rounded-lg text-on-primary-container hover:bg-black/5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};

interface LocationAutocompleteProps {
  label: string;
  value: string;
  placeholder: string;
  localSuggestions: PlaceSuggestion[];
  remoteFetcher?: (query: string, signal?: AbortSignal) => Promise<PlaceSuggestion[]>;
  debounceMs?: number;
  onChange: (value: string) => void;
  onSelect: (item: PlaceSuggestion) => void;
  required?: boolean;
  disabled?: boolean;
  variant?: 'admin' | 'public';
}

export const LocationAutocompleteInput: React.FC<LocationAutocompleteProps> = ({
  label,
  value,
  placeholder,
  localSuggestions,
  remoteFetcher,
  debounceMs = 280,
  onChange,
  onSelect,
  required,
  disabled = false,
  variant = 'admin',
}) => {
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [remoteItems, setRemoteItems] = useState<PlaceSuggestion[]>([]);
  const [loadingRemote, setLoadingRemote] = useState(false);
  const [menuRect, setMenuRect] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputWrapRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLUListElement | null>(null);
  const remoteReqIdRef = useRef(0);
  const remoteAbortRef = useRef<AbortController | null>(null);
  const remoteFetcherRef = useRef(remoteFetcher);
  remoteFetcherRef.current = remoteFetcher;
  const hasRemoteFetcher = Boolean(remoteFetcher);

  const computeRect = useCallback(() => {
    const anchor = inputWrapRef.current || containerRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    const vw = vv?.width ?? window.innerWidth;
    const vh = vv?.height ?? window.innerHeight;
    const vvTop = vv?.offsetTop ?? 0;
    const vvLeft = vv?.offsetLeft ?? 0;
    const margin = 8;
    const gap = 6;
    const preferredMaxH = 224;
    const width = Math.min(Math.max(rect.width, 200), Math.max(180, vw - margin * 2));
    let left = rect.left;
    if (left + width > vvLeft + vw - margin) {
      left = Math.max(vvLeft + margin, vvLeft + vw - margin - width);
    }
    if (left < vvLeft + margin) left = vvLeft + margin;

    const viewportBottom = vvTop + vh;
    const spaceBelow = viewportBottom - rect.bottom - margin - gap;
    const spaceAbove = rect.top - vvTop - margin - gap;
    let top = rect.bottom + gap;
    let maxHeight = Math.min(preferredMaxH, Math.max(110, spaceBelow));
    if (spaceBelow < 160 && spaceAbove > spaceBelow) {
      maxHeight = Math.min(preferredMaxH, Math.max(110, spaceAbove));
      top = Math.max(vvTop + margin, rect.top - gap - maxHeight);
    }
    setMenuRect({ top, left, width, maxHeight });
  }, []);

  useEffect(() => {
    remoteAbortRef.current?.abort();
    remoteAbortRef.current = null;

    if (disabled) {
      setOpen(false);
      setRemoteItems([]);
      setLoadingRemote(false);
      return;
    }
    if (!open || !hasRemoteFetcher || value.trim().length < 2) {
      setRemoteItems([]);
      setLoadingRemote(false);
      return;
    }
    const reqId = ++remoteReqIdRef.current;
    const controller = new AbortController();
    remoteAbortRef.current = controller;

    const timer = window.setTimeout(() => {
      const fetcher = remoteFetcherRef.current;
      if (!fetcher || controller.signal.aborted) return;
      setLoadingRemote(true);
      void fetcher(value, controller.signal)
        .then((res) => {
          if (remoteReqIdRef.current === reqId && !controller.signal.aborted) {
            setRemoteItems(res);
          }
        })
        .catch(() => {
          if (remoteReqIdRef.current === reqId && !controller.signal.aborted) {
            setRemoteItems([]);
          }
        })
        .finally(() => {
          if (remoteReqIdRef.current === reqId && !controller.signal.aborted) {
            setLoadingRemote(false);
          }
        });
    }, debounceMs);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
      if (remoteAbortRef.current === controller) {
        remoteAbortRef.current = null;
      }
    };
  }, [value, open, hasRemoteFetcher, debounceMs, disabled]);

  useLayoutEffect(() => {
    if (!open || disabled) return;
    computeRect();
  }, [open, disabled, computeRect]);

  useEffect(() => {
    if (!open || disabled) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (containerRef.current?.contains(target)) return;
      if (menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleReposition = () => computeRect();
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    document.addEventListener('mousedown', handleOutside, true);
    document.addEventListener('touchstart', handleOutside, true);
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    vv?.addEventListener('resize', handleReposition);
    vv?.addEventListener('scroll', handleReposition);
    return () => {
      document.removeEventListener('mousedown', handleOutside, true);
      document.removeEventListener('touchstart', handleOutside, true);
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
      vv?.removeEventListener('resize', handleReposition);
      vv?.removeEventListener('scroll', handleReposition);
    };
  }, [open, disabled, computeRect]);

  const merged: PlaceSuggestion[] = [];
  const seen = new Set<string>();
  for (const item of [...remoteItems, ...localSuggestions]) {
    const key = item.mainText.trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }

  const labelClass =
    variant === 'public'
      ? 'mb-1.5 block text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA]'
      : 'block text-xs font-semibold text-on-surface-variant mb-1.5';

  const inputClass =
    variant === 'public'
      ? 'w-full rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3.5 py-2.5 text-sm text-[#1E1B1E] dark:text-[#F5EFEA] placeholder:text-[#9A8E93] dark:placeholder:text-[#8E7F78] outline-none transition-colors focus:border-[#9E2A4A] dark:focus:border-[#E598AC] disabled:bg-[#FAF8F6] dark:disabled:bg-[#171210] disabled:text-[#3F373B] dark:disabled:text-[#C2B3AA]'
      : 'w-full h-11 px-3.5 rounded-xl bg-surface-variant text-on-surface placeholder:text-on-surface-variant/60 text-sm font-medium border border-transparent focus:border-primary focus:bg-surface-card focus:outline-none transition-colors disabled:opacity-75';

  return (
    <div ref={containerRef} className="relative min-w-0">
      {label ? (
        <label htmlFor={inputId} className={labelClass}>
          {label} {required && <span className="text-conflict">*</span>}
        </label>
      ) : null}
      <div ref={inputWrapRef} className="relative">
        <input
          id={inputId}
          type="text"
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          disabled={disabled}
          onFocus={() => {
            if (!disabled) setOpen(true);
          }}
          onChange={(e) => {
            onChange(e.target.value);
            if (!disabled) setOpen(true);
          }}
          className={`${inputClass}${loadingRemote ? ' pr-9' : ''}`}
        />
        {loadingRemote && !disabled && (
          <Loader2
            aria-hidden="true"
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 animate-spin text-[#8F7F78] dark:text-[#A99A92]"
          />
        )}
      </div>

      {!disabled &&
        open &&
        merged.length > 0 &&
        menuRect &&
        typeof document !== 'undefined' &&
        createPortal(
          <ul
            ref={menuRef}
            role="listbox"
            data-eko-portal-menu="true"
            style={{
              position: 'fixed',
              top: `${menuRect.top}px`,
              left: `${menuRect.left}px`,
              width: `${menuRect.width}px`,
              maxHeight: `${menuRect.maxHeight}px`,
            }}
            className="z-50 z-[9999] max-h-56 overflow-y-auto rounded-2xl bg-[#FFFFFF] dark:bg-[#1E1A18] text-[#261D19] dark:text-[#F5EFEA] border border-[#DCD2CA] dark:border-[#3D3430] shadow-2xl divide-y divide-[#ECE3DC] dark:divide-[#2E2723]"
          >
            {merged.slice(0, 8).map((item) => (
              <li key={`${item.source}-${item.id}-${item.mainText}`}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onSelect(item);
                    setOpen(false);
                  }}
                  className="w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-[#F5EFEA] dark:hover:bg-[#2A2421] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <MapPin className="w-3.5 h-3.5 text-[#8F4A3B] dark:text-[#E8A08E] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#261D19] dark:text-[#F5EFEA] truncate">
                        {item.mainText}
                      </div>
                      {item.secondaryText && (
                        <div className="text-[11px] text-[#7D6E67] dark:text-[#B3A49C] truncate">
                          {item.secondaryText}
                        </div>
                      )}
                    </div>
                  </div>
                  <span
                    className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 ${
                      item.source === 'live' ||
                      item.source === 'mapbox' ||
                      item.source === 'nominatim'
                        ? 'bg-[#E3F4EA] dark:bg-[#193326] text-[#1D6B42] dark:text-[#7ADBA6]'
                        : 'bg-[#F0E8E2] dark:bg-[#2D2521] text-[#6B5D56] dark:text-[#C4B5AD]'
                    }`}
                  >
                    {item.source === 'live'
                      ? ka.booking.placesSourceLive
                      : item.source === 'mapbox'
                        ? 'Mapbox'
                        : item.source === 'nominatim'
                          ? 'OSM'
                          : ka.booking.placesSourceOffline}
                  </span>
                </button>
              </li>
            ))}
          </ul>,
          document.body
        )}
    </div>
  );
};

export interface NumericInputProps {
  id?: string;
  value: number | null;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
  onChangeNullable?: (value: number | null) => void;
  min?: number;
  max?: number;
  fallback?: number;
  allowDecimal?: boolean;
  allowEmpty?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
}

export const NumericInput: React.FC<NumericInputProps> = ({
  id,
  value,
  onChange,
  onCommit,
  onChangeNullable,
  min = 0,
  max = 100000,
  fallback = 0,
  allowDecimal = false,
  allowEmpty = false,
  placeholder,
  ariaLabel,
  className = '',
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>(() => (value === null ? '' : String(value)));

  useEffect(() => {
    if (!focused) {
      setDraft(value === null ? '' : String(value));
    }
  }, [value, focused]);

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setFocused(true);
    setDraft(value === null ? '' : String(value));
    const el = e.currentTarget;
    window.requestAnimationFrame(() => {
      try {
        el.select();
      } catch {
        // Ignore selection errors on unsupported inputs
      }
    });
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = sanitizeNumericDraft(e.target.value, allowDecimal);
    setDraft(cleaned);

    if (cleaned === '') {
      if (allowEmpty && onChangeNullable) {
        onChangeNullable(null);
      }
      return;
    }

    const parsed = parseLiveNumericDraft(cleaned, allowDecimal);
    if (parsed !== null && !cleaned.endsWith('.')) {
      const clampedLive = Math.min(max, parsed);
      onChange(clampedLive);
      onChangeNullable?.(clampedLive);
    }
  };

  const handleBlur = () => {
    setFocused(false);
    if (allowEmpty && draft.trim() === '') {
      setDraft('');
      onChangeNullable?.(null);
      return;
    }
    const committed = commitNumericValue(draft, {
      min,
      max,
      fallback,
      allowDecimal,
    });
    setDraft(String(committed));
    if (onCommit) {
      onCommit(committed);
    } else {
      onChange(committed);
    }
    onChangeNullable?.(committed);
  };

  return (
    <input
      id={id}
      type="text"
      data-no-ka="true"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      value={focused ? draft : value === null ? '' : String(value)}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
      className={className}
    />
  );
};

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error.message || 'მოულოდნელი შეცდომა' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-surface flex items-center justify-center p-6">
          <div className="max-w-md w-full rounded-2xl bg-surface-card border border-outline p-6 space-y-3 text-center">
            <h1 className="text-lg font-bold text-on-surface">დაფიქსირდა შეცდომა</h1>
            <p className="text-sm text-on-surface-variant break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="h-10 px-5 rounded-xl bg-primary-deep text-on-primary-deep text-sm font-semibold"
            >
              თავიდან ჩატვირთვა
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export const ClientAvatar: React.FC<{
  client?: {
    customAvatar?: string;
    avatarDataUrl?: string;
    avatar64?: string;
    avatar128?: string;
    photoURL?: string;
  } | null;
  name: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}> = ({ client, name, size = 'md', className = '' }) => {
  const preferredPixels: 64 | 128 = size === 'lg' ? 128 : 64;
  const src = getClientAvatarSrc(client, preferredPixels);
  const initials = getClientInitials(name);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const sizeClasses =
    size === 'sm'
      ? 'w-9 h-9 text-xs rounded-full'
      : size === 'lg'
        ? 'w-20 h-20 text-xl rounded-full'
        : 'w-12 h-12 text-sm rounded-full';

  if (src && !imgFailed) {
    return (
      <img
        src={src}
        alt={name}
        width={preferredPixels}
        height={preferredPixels}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className={`${sizeClasses} object-cover shrink-0 border border-outline/80 bg-surface-variant ${className}`}
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`${sizeClasses} shrink-0 flex items-center justify-center font-bold bg-primary-container text-on-primary-container border border-primary/20 select-none ${className}`}
    >
      {initials}
    </div>
  );
};

export const ClientAvatarUploader: React.FC<{
  name: string;
  avatar64?: string;
  avatar128?: string;
  onChange: (next: { avatar64: string; avatar128: string }) => void;
  compact?: boolean;
}> = ({ name, avatar64 = '', avatar128 = '', onChange, compact = false }) => {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [processing, setProcessing] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const hasAvatar = Boolean(getClientAvatarSrc({ avatar64, avatar128 }, 128));

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setProcessing(true);
    setUploadError(null);
    try {
      const generated = await generateClientAvatars(file);
      onChange(generated);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'ფოტოს ატვირთვა ვერ მოხერხდა.');
    } finally {
      setProcessing(false);
    }
  };

  const handleRemove = () => {
    setUploadError(null);
    onChange({ avatar64: '', avatar128: '' });
  };

  return (
    <div className={`rounded-2xl bg-surface-variant/65 border border-outline/75 ${compact ? 'p-3' : 'p-3.5'} space-y-2.5`}>
      <div className="flex items-center gap-3.5">
        <div className="relative shrink-0">
          <ClientAvatar
            client={{ avatar64, avatar128 }}
            name={name || 'მომხმარებელი'}
            size={compact ? 'md' : 'lg'}
          />
          {processing && (
            <div className="absolute inset-0 rounded-full bg-black/45 flex items-center justify-center">
              <Loader2 className="w-5 h-5 text-white animate-spin" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <label htmlFor={inputId} className="text-xs font-bold text-on-surface">
              {ka.districts.avatarLabel}
            </label>
            {hasAvatar && (
              <span className="px-2 py-0.5 rounded-full bg-fits-container text-on-fits-container text-[10px] font-semibold">
                {ka.districts.avatarSizesReady}
              </span>
            )}
          </div>
          <p className="text-[11px] text-on-surface-variant leading-snug">
            {processing ? ka.districts.avatarProcessing : ka.districts.avatarHint}
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <input
              id={inputId}
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handleFileChange(e)}
              className="sr-only"
              aria-label={ka.districts.avatarUploadBtn}
            />
            <button
              type="button"
              disabled={processing}
              onClick={() => fileInputRef.current?.click()}
              className="h-8 px-3 rounded-xl bg-surface-card border border-outline text-xs font-semibold text-on-surface inline-flex items-center gap-1.5 hover:bg-surface-variant transition-colors disabled:opacity-60"
            >
              <Camera className="w-3.5 h-3.5 text-primary-deep" />
              <span>{hasAvatar ? ka.districts.avatarChangeBtn : ka.districts.avatarUploadBtn}</span>
            </button>

            {hasAvatar && (
              <button
                type="button"
                disabled={processing}
                onClick={handleRemove}
                className="h-8 px-2.5 rounded-xl bg-conflict-container/70 text-conflict text-xs font-semibold inline-flex items-center gap-1 hover:bg-conflict-container transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{ka.districts.avatarRemoveBtn}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {uploadError && (
        <div role="alert" className="text-[11px] font-semibold text-conflict px-1">
          {uploadError}
        </div>
      )}
    </div>
  );
};

