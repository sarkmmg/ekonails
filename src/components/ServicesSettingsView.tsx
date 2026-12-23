import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Link2,
  Pencil,
  Plus,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ServiceItem } from '../types';
import { ka } from '../locales/ka';
import { NumericInput } from './CommonUI';
import { compressCmsImageFile, convertExternalImageUrl } from '../utils/cmsUtils';
import {
  getDefaultServiceThumbnail,
  resolveServiceDescription,
  resolveServiceThumbnail,
} from '../data/publicStarterData';

interface ServicesSettingsViewProps {
  services: ServiceItem[];
  ownerId: string;
  onAddServiceAtTop: (service: ServiceItem) => void;
  onUpdateService: (service: ServiceItem) => void;
  onDeleteService: (serviceId: string) => void;
  embeddedDesktop?: boolean;
  onCloseDesktopPanel?: () => void;
}

export const ServicesSettingsView: React.FC<ServicesSettingsViewProps> = ({
  services,
  ownerId,
  onAddServiceAtTop,
  onUpdateService,
  onDeleteService,
  embeddedDesktop = false,
  onCloseDesktopPanel,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<ServiceItem | null>(null);
  const [newDraft, setNewDraft] = useState<ServiceItem | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);

  const nameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if ((editingId || newDraft) && nameInputRef.current) {
      nameInputRef.current.focus();
    }
  }, [editingId, newDraft?.id]);

  const handleStartAdd = () => {
    const minOrder = services.reduce((min, s) => Math.min(min, s.sortOrder), 0);
    setEditingId(null);
    setEditDraft(null);
    setConfirmDeleteId(null);
    setValidationError(null);
    setPhotoError(null);
    setNewDraft({
      id: `srv-${Date.now()}`,
      ownerId,
      name: '',
      durationMinutes: 60,
      bufferMinutes: 10,
      price: 50,
      sortOrder: minOrder - 1,
      imageUrl: '',
    });
  };

  const normalizeDraftImageUrl = (raw?: string): { ok: boolean; url: string; error?: string } => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return { ok: true, url: '' };
    const converted = convertExternalImageUrl(trimmed);
    if (!converted.ok) {
      return {
        ok: false,
        url: '',
        error: converted.error || 'ფოტოს ბმული არასწორია.',
      };
    }
    return { ok: true, url: converted.url };
  };

  const handleSaveNew = () => {
    if (!newDraft) return;
    const trimmedName = newDraft.name.trim();
    if (!trimmedName) {
      setValidationError(ka.services.nameRequired);
      nameInputRef.current?.focus();
      return;
    }
    const imgCheck = normalizeDraftImageUrl(newDraft.imageUrl);
    if (!imgCheck.ok) {
      setPhotoError(imgCheck.error || 'ფოტოს ბმული არასწორია.');
      return;
    }
    onAddServiceAtTop({
      ...newDraft,
      name: trimmedName,
      durationMinutes: Math.max(5, Math.min(600, Math.round(newDraft.durationMinutes || 60))),
      bufferMinutes: Math.max(0, Math.min(120, Math.round(newDraft.bufferMinutes || 0))),
      price: Math.max(0, Math.min(5000, Math.round(newDraft.price || 0))),
      imageUrl: imgCheck.url,
    });
    setNewDraft(null);
    setValidationError(null);
    setPhotoError(null);
  };

  const handleCancelNew = () => {
    setNewDraft(null);
    setValidationError(null);
    setPhotoError(null);
  };

  const handleStartEdit = (srv: ServiceItem) => {
    setNewDraft(null);
    setConfirmDeleteId(null);
    setValidationError(null);
    setPhotoError(null);
    setEditingId(srv.id);
    setEditDraft({ ...srv, imageUrl: srv.imageUrl || '' });
  };

  const handleSaveEdit = () => {
    if (!editDraft) return;
    const trimmedName = editDraft.name.trim();
    if (!trimmedName) {
      setValidationError(ka.services.nameRequired);
      nameInputRef.current?.focus();
      return;
    }
    const imgCheck = normalizeDraftImageUrl(editDraft.imageUrl);
    if (!imgCheck.ok) {
      setPhotoError(imgCheck.error || 'ფოტოს ბმული არასწორია.');
      return;
    }
    onUpdateService({
      ...editDraft,
      name: trimmedName,
      durationMinutes: Math.max(5, Math.min(600, Math.round(editDraft.durationMinutes || 5))),
      bufferMinutes: Math.max(0, Math.min(120, Math.round(editDraft.bufferMinutes || 0))),
      price: Math.max(0, Math.min(5000, Math.round(editDraft.price || 0))),
      imageUrl: imgCheck.url,
    });
    setEditingId(null);
    setEditDraft(null);
    setValidationError(null);
    setPhotoError(null);
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditDraft(null);
    setValidationError(null);
    setPhotoError(null);
  };

  const handleServicePhotoFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
    draft: ServiceItem,
    onChange: (next: ServiceItem) => void
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      const compressed = await compressCmsImageFile(file, 320, 0.8);
      onChange({ ...draft, imageUrl: compressed });
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'ფოტოს დამუშავება ვერ მოხერხდა.');
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleRequestDelete = (srvId: string) => {
    if (services.length <= 1) {
      onDeleteService(srvId);
      return;
    }
    setEditingId(null);
    setEditDraft(null);
    setNewDraft(null);
    setValidationError(null);
    setConfirmDeleteId((prev) => (prev === srvId ? null : srvId));
  };

  const handleConfirmDelete = (srvId: string) => {
    onDeleteService(srvId);
    setConfirmDeleteId(null);
  };

  const renderEditForm = (
    draft: ServiceItem,
    onChange: (next: ServiceItem) => void,
    onSave: () => void,
    onCancel: () => void,
    isNew = false
  ) => (
    <div className="rounded-3xl md:rounded-2xl bg-surface-card border-2 border-primary/50 p-4 space-y-3.5 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold text-primary-deep">
          {isNew ? 'ახალი სერვისი' : 'სერვისის რედაქტირება'}
        </span>
      </div>

      <div>
        <label className="block text-[11px] font-semibold text-on-surface-variant mb-1">
          {ka.services.nameLabel}
        </label>
        <input
          ref={nameInputRef}
          type="text"
          value={draft.name}
          placeholder={ka.services.namePlaceholder}
          onChange={(e) => {
            setValidationError(null);
            onChange({ ...draft, name: e.target.value });
          }}
          className="w-full h-11 px-3.5 rounded-xl bg-surface-variant text-sm font-bold text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-primary/40"
        />
        {validationError && (
          <p role="alert" className="text-xs font-semibold text-conflict mt-1.5">
            {validationError}
          </p>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2 sm:gap-2.5 items-end">
        <div className="min-w-0">
          <label className="block text-[11px] font-semibold text-on-surface-variant mb-1 whitespace-nowrap truncate">
            {ka.services.durationLabel}
          </label>
          <NumericInput
            min={5}
            max={600}
            fallback={60}
            value={draft.durationMinutes}
            ariaLabel={`${draft.name || ka.services.nameLabel} — ${ka.services.durationLabel}`}
            onChange={(val) => onChange({ ...draft, durationMinutes: val })}
            className="w-full h-10 px-3 rounded-xl bg-surface-variant text-sm font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        <div className="min-w-0">
          <label className="block text-[11px] font-semibold text-on-surface-variant mb-1 whitespace-nowrap truncate">
            {ka.services.bufferLabel}
          </label>
          <NumericInput
            min={0}
            max={120}
            fallback={0}
            value={draft.bufferMinutes}
            ariaLabel={`${draft.name || ka.services.nameLabel} — ${ka.services.bufferLabel}`}
            onChange={(val) => onChange({ ...draft, bufferMinutes: val })}
            className="w-full h-10 px-3 rounded-xl bg-surface-variant text-sm font-bold text-on-surface tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>

        <div className="min-w-0">
          <label className="block text-[11px] font-semibold text-on-surface-variant mb-1 whitespace-nowrap truncate">
            {ka.services.priceLabel}
          </label>
          <NumericInput
            min={0}
            max={5000}
            fallback={0}
            value={draft.price}
            ariaLabel={`${draft.name || ka.services.nameLabel} — ${ka.services.priceLabel}`}
            onChange={(val) => onChange({ ...draft, price: val })}
            className="w-full h-10 px-3 rounded-xl bg-surface-variant text-sm font-bold text-primary-deep tabular-nums focus:outline-none focus:ring-2 focus:ring-primary/40"
          />
        </div>
      </div>

      {/* Service Thumbnail Photo Picker (File Upload or External/Drive URL) */}
      <div className="rounded-2xl bg-surface-variant/60 border border-outline/70 p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold text-on-surface-variant">
            სერვისის ფოტო (საჯარო საიტის მინიატურა)
          </span>
          {Boolean(draft.imageUrl && draft.imageUrl.trim()) && (
            <button
              type="button"
              onClick={() => {
                setPhotoError(null);
                onChange({ ...draft, imageUrl: '' });
              }}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary-deep hover:underline cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>სტანდარტული ფოტო</span>
            </button>
          )}
        </div>

        <div className="flex items-start gap-3">
          <img
            src={resolveServiceThumbnail(draft)}
            alt={draft.name || 'სერვისის ფოტო'}
            referrerPolicy="no-referrer"
            onError={(e) => {
              const fallback = getDefaultServiceThumbnail(draft.id, draft.name);
              if (e.currentTarget.src !== fallback) {
                e.currentTarget.src = fallback;
              }
            }}
            className="w-14 h-14 rounded-xl object-cover border border-outline bg-surface-card shrink-0"
          />

          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex items-center gap-1.5 h-8 px-3 rounded-xl bg-surface-card border border-outline text-xs font-semibold text-on-surface hover:border-primary/50 hover:text-primary-deep cursor-pointer transition-colors">
                <Upload className="w-3.5 h-3.5 text-primary-deep" />
                <span>{photoBusy ? 'მუშავდება...' : 'ფოტოს ატვირთვა'}</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={photoBusy}
                  onChange={(e) => void handleServicePhotoFile(e, draft, onChange)}
                  className="hidden"
                />
              </label>
              {draft.imageUrl?.startsWith('data:image/') && (
                <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                  ✓ ატვირთულია
                </span>
              )}
            </div>

            <div className="relative">
              <Link2 className="w-3.5 h-3.5 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={draft.imageUrl?.startsWith('data:image/') ? '' : draft.imageUrl || ''}
                onChange={(e) => {
                  setPhotoError(null);
                  onChange({ ...draft, imageUrl: e.target.value });
                }}
                placeholder="ან ჩასვით ფოტოს / Google Drive ბმული..."
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-surface-card border border-outline/70 text-xs text-on-surface placeholder:text-on-surface-variant/60 focus:outline-none focus:ring-2 focus:ring-primary/40"
              />
            </div>

            {photoError && (
              <p role="alert" className="text-[11px] font-semibold text-conflict">
                {photoError}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          onClick={onSave}
          disabled={photoBusy}
          className="h-10 px-3 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
        >
          <Check className="w-4 h-4 shrink-0" />
          <span>{ka.common.save}</span>
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="h-10 px-3 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 border border-outline/70 transition-colors cursor-pointer"
        >
          <X className="w-4 h-4 shrink-0" />
          <span>{ka.common.cancel}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className={embeddedDesktop ? 'space-y-3.5' : 'space-y-4 max-w-4xl mx-auto'}>
      <div className="flex items-center justify-between gap-2">
        {embeddedDesktop ? (
          <div className="min-w-0">
            <h2 className="text-base font-bold text-on-surface">{ka.services.title}</h2>
            <p className="text-xs text-on-surface-variant mt-0.5">
              {ka.settings.servicesActiveCount(services.length)}
            </p>
          </div>
        ) : (
          <span className="text-sm font-semibold text-on-surface-variant">
            {ka.settings.servicesActiveCount(services.length)}
          </span>
        )}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleStartAdd}
            className="h-10 px-3.5 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{ka.services.addServiceBtn}</span>
          </button>
          {embeddedDesktop && onCloseDesktopPanel && (
            <button
              type="button"
              onClick={onCloseDesktopPanel}
              aria-label={ka.common.close}
              className="w-10 h-10 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {newDraft &&
        renderEditForm(newDraft, setNewDraft, handleSaveNew, handleCancelNew, true)}

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
        {services.map((srv) => {
          const isEditing = editingId === srv.id && editDraft !== null;
          if (isEditing && editDraft) {
            return (
              <div key={srv.id} className="col-span-full">
                {renderEditForm(editDraft, setEditDraft, handleSaveEdit, handleCancelEdit, false)}
              </div>
            );
          }

          const isConfirmingDelete = confirmDeleteId === srv.id;
          const description = resolveServiceDescription(srv);

          return (
            <article
              key={srv.id}
              className={`rounded-2xl bg-surface-card border border-outline p-3 sm:p-3.5 flex flex-col justify-between gap-2.5 shadow-[0_1px_2px_rgba(44,34,30,0.04)] transition-colors hover:border-primary/40 ${
                isConfirmingDelete ? 'col-span-full' : ''
              }`}
            >
              <div className="space-y-2 min-w-0">
                <div className="flex items-start gap-2.5 min-w-0">
                  <img
                    src={resolveServiceThumbnail(srv)}
                    alt={srv.name || ka.services.nameLabel}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const fallback = getDefaultServiceThumbnail(srv.id, srv.name);
                      if (e.currentTarget.src !== fallback) {
                        e.currentTarget.src = fallback;
                      }
                    }}
                    className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl object-cover border border-outline/80 bg-surface-variant shrink-0"
                  />
                  <h3 className="min-w-0 text-[13px] sm:text-sm font-bold text-on-surface leading-snug line-clamp-2">
                    {srv.name || ka.services.nameLabel}
                  </h3>
                </div>

                <p className="text-[11px] sm:text-xs text-on-surface-variant leading-relaxed line-clamp-2">
                  {description}
                </p>
              </div>

              <div className="space-y-2 pt-0.5">
                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] tabular-nums">
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-surface-variant text-on-surface font-semibold">
                    <Clock className="w-3 h-3 text-on-surface-variant shrink-0" />
                    <span>
                      {srv.durationMinutes} {ka.units.min}
                    </span>
                    {srv.bufferMinutes > 0 && (
                      <span className="text-[10px] text-on-surface-variant font-medium">
                        ±{srv.bufferMinutes}
                      </span>
                    )}
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded-lg bg-primary-container text-primary-deep font-bold text-xs">
                    {srv.price} {ka.units.gel}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 pt-1 border-t border-outline/60">
                  <button
                    type="button"
                    onClick={() => handleStartEdit(srv)}
                    aria-label={ka.services.editServiceAria(srv.name || ka.services.nameLabel)}
                    className="flex-1 h-8 px-2 rounded-xl bg-surface-variant hover:bg-primary-container hover:text-primary-deep text-on-surface text-[11px] font-semibold inline-flex items-center justify-center gap-1 transition-colors cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">რედაქტირება</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRequestDelete(srv.id)}
                    aria-label={ka.services.deleteServiceAria(srv.name || ka.services.nameLabel)}
                    className="w-8 h-8 rounded-xl bg-conflict-container/75 hover:bg-conflict-container text-conflict flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {isConfirmingDelete && (
                <div
                  role="alertdialog"
                  aria-label={ka.common.delete}
                  className="rounded-2xl bg-conflict-container/60 border border-conflict/30 p-3 space-y-2.5"
                >
                  <div className="flex items-start gap-2 text-xs font-semibold text-on-conflict-container">
                    <ShieldAlert className="w-4 h-4 text-conflict shrink-0 mt-0.5" />
                    <span>{ka.services.deleteConfirmMsg(srv.name || ka.services.nameLabel)}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleConfirmDelete(srv.id)}
                      className="h-9 px-3 rounded-xl bg-conflict text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>{ka.common.delete}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="h-9 px-3 rounded-xl bg-surface-card border border-outline text-on-surface text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-surface-variant transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>{ka.common.cancel}</span>
                    </button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
};
