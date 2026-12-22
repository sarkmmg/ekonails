import React, { useEffect, useId, useRef, useState } from 'react';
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

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-sm rounded-2xl bg-surface-card border border-outline p-5 shadow-xl space-y-4">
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
            onClick={onClose}
            className="h-10 px-4 rounded-xl bg-surface-variant text-on-surface text-sm font-semibold hover:opacity-90 transition-opacity"
          >
            {config.cancelLabel || ka.common.cancel}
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
    <div className="fixed bottom-[calc(5.25rem+var(--app-safe-bottom))] md:bottom-6 right-3 left-3 md:left-auto md:right-4 md:w-96 z-50 pointer-events-none flex justify-center md:justify-end">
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
  remoteFetcher?: (query: string) => Promise<PlaceSuggestion[]>;
  onChange: (value: string) => void;
  onSelect: (item: PlaceSuggestion) => void;
  required?: boolean;
}

export const LocationAutocompleteInput: React.FC<LocationAutocompleteProps> = ({
  label,
  value,
  placeholder,
  localSuggestions,
  remoteFetcher,
  onChange,
  onSelect,
  required,
}) => {
  const inputId = useId();
  const [open, setOpen] = useState(false);
  const [remoteItems, setRemoteItems] = useState<PlaceSuggestion[]>([]);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open || !remoteFetcher || value.trim().length < 2) {
      setRemoteItems([]);
      return;
    }
    const timer = window.setTimeout(() => {
      void remoteFetcher(value).then((res) => setRemoteItems(res));
    }, 280);
    return () => window.clearTimeout(timer);
  }, [value, open, remoteFetcher]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const merged: PlaceSuggestion[] = [];
  const seen = new Set<string>();
  for (const item of [...remoteItems, ...localSuggestions]) {
    const key = item.mainText.trim().toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }

  return (
    <div ref={containerRef} className="relative min-w-0">
      <label htmlFor={inputId} className="block text-xs font-semibold text-on-surface-variant mb-1.5">
        {label} {required && <span className="text-conflict">*</span>}
      </label>
      <div className="relative">
        <input
          id={inputId}
          type="text"
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          className="w-full h-11 px-3.5 rounded-xl bg-surface-variant text-on-surface placeholder:text-on-surface-variant/60 text-sm font-medium border border-transparent focus:border-primary focus:bg-surface-card focus:outline-none transition-colors"
        />
      </div>

      {open && merged.length > 0 && (
        <ul
          role="listbox"
          className="absolute left-0 right-0 mt-1.5 max-h-52 overflow-y-auto rounded-xl bg-surface-card border border-outline shadow-lg z-40 divide-y divide-outline/60"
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
                className="w-full px-3 py-2.5 text-left flex items-center justify-between gap-2 hover:bg-surface-variant transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <MapPin className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-on-surface truncate">
                      {item.mainText}
                    </div>
                    {item.secondaryText && (
                      <div className="text-[11px] text-on-surface-variant truncate">
                        {item.secondaryText}
                      </div>
                    )}
                  </div>
                </div>
                <span
                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md shrink-0 ${
                    item.source === 'live'
                      ? 'bg-fits-container text-on-fits-container'
                      : 'bg-surface-variant text-on-surface-variant'
                  }`}
                >
                  {item.source === 'live' ? ka.booking.placesSourceLive : ka.booking.placesSourceOffline}
                </span>
              </button>
            </li>
          ))}
        </ul>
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

