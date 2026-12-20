import React, { useEffect, useRef, useState } from 'react';
import { Check, Clock, Pencil, Plus, ShieldAlert, Trash2, X } from 'lucide-react';
import { ServiceItem } from '../types';
import { ka } from '../locales/ka';
import { NumericInput } from './CommonUI';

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
    setNewDraft({
      id: `srv-${Date.now()}`,
      ownerId,
      name: '',
      durationMinutes: 60,
      bufferMinutes: 10,
      price: 50,
      sortOrder: minOrder - 1,
    });
  };

  const handleSaveNew = () => {
    if (!newDraft) return;
    const trimmedName = newDraft.name.trim();
    if (!trimmedName) {
      setValidationError(ka.services.nameRequired);
      nameInputRef.current?.focus();
      return;
    }
    onAddServiceAtTop({
      ...newDraft,
      name: trimmedName,
      durationMinutes: Math.max(5, Math.min(600, Math.round(newDraft.durationMinutes || 60))),
      bufferMinutes: Math.max(0, Math.min(120, Math.round(newDraft.bufferMinutes || 0))),
      price: Math.max(0, Math.min(5000, Math.round(newDraft.price || 0))),
    });
    setNewDraft(null);
    setValidationError(null);
  };

  const handleCancelNew = () => {
    setNewDraft(null);
    setValidationError(null);
  };

  const handleStartEdit = (srv: ServiceItem) => {
    setNewDraft(null);
    setConfirmDeleteId(null);
    setValidationError(null);
    setEditingId(srv.id);
    setEditDraft({ ...srv });
  };

  const handleSaveEdit = () => {
    if (!editDraft) return;
    const trimmedName = editDraft.name.trim();
    if (!trimmedName) {
      setValidationError(ka.services.nameRequired);
      nameInputRef.current?.focus();
      return;
    }
    onUpdateService({
      ...editDraft,
      name: trimmedName,
      durationMinutes: Math.max(5, Math.min(600, Math.round(editDraft.durationMinutes || 5))),
      bufferMinutes: Math.max(0, Math.min(120, Math.round(editDraft.bufferMinutes || 0))),
      price: Math.max(0, Math.min(5000, Math.round(editDraft.price || 0))),
    });
    setEditingId(null);
    setEditDraft(null);
    setValidationError(null);
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditDraft(null);
    setValidationError(null);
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

      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          onClick={onSave}
          className="h-10 px-3 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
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
    <div className={embeddedDesktop ? 'space-y-3.5' : 'space-y-4 max-w-2xl mx-auto'}>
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

      <div className="space-y-3">
        {newDraft &&
          renderEditForm(newDraft, setNewDraft, handleSaveNew, handleCancelNew, true)}

        {services.map((srv) => {
          const isEditing = editingId === srv.id && editDraft !== null;
          if (isEditing && editDraft) {
            return (
              <React.Fragment key={srv.id}>
                {renderEditForm(editDraft, setEditDraft, handleSaveEdit, handleCancelEdit, false)}
              </React.Fragment>
            );
          }

          const isConfirmingDelete = confirmDeleteId === srv.id;

          return (
            <div
              key={srv.id}
              className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 space-y-3 shadow-[0_1px_2px_rgba(44,34,30,0.04)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="text-[15px] font-bold text-on-surface leading-snug">
                    {srv.name || ka.services.nameLabel}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface-variant text-on-surface font-semibold">
                      <Clock className="w-3.5 h-3.5 text-on-surface-variant shrink-0" />
                      <span>
                        {srv.durationMinutes} {ka.units.min}
                      </span>
                    </span>
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-surface-variant text-on-surface-variant font-semibold">
                      ±{srv.bufferMinutes} {ka.units.min}
                    </span>
                    <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-primary-container text-primary-deep font-bold">
                      {srv.price} {ka.units.gel}
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleStartEdit(srv)}
                    aria-label={ka.services.editServiceAria(srv.name || ka.services.nameLabel)}
                    className="w-9 h-9 rounded-xl bg-surface-variant hover:bg-primary-container hover:text-primary-deep text-on-surface flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Pencil className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRequestDelete(srv.id)}
                    aria-label={ka.services.deleteServiceAria(srv.name || ka.services.nameLabel)}
                    className="w-9 h-9 rounded-xl bg-conflict-container/75 hover:bg-conflict-container text-conflict flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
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
            </div>
          );
        })}
      </div>
    </div>
  );
};
