import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Clock,
  MapPin,
  Phone,
  Plus,
  RefreshCw,
  Scissors,
  User,
  X,
} from 'lucide-react';
import { Appointment, Client } from '../types';
import { ka } from '../locales/ka';
import { minutesToTime } from '../utils/scheduling';

export interface IncomingDuplicatePreview {
  clientName: string;
  phone: string;
  address: string;
  date?: string;
  startMinutes?: number;
  serviceNames?: string[];
  price?: number | null;
  hasAppointment: boolean;
  notes?: string;
}

export type DuplicateResolutionChoice = 'replace' | 'add_extra' | 'cancel';

interface DuplicatePhoneModalProps {
  isOpen: boolean;
  existingClient: Client | null;
  existingScheduledAppointments: Appointment[];
  incoming: IncomingDuplicatePreview | null;
  batchIndex?: number;
  batchTotal?: number;
  onResolve: (choice: DuplicateResolutionChoice, replaceAppointmentId?: string) => void;
}

export const DuplicatePhoneModal: React.FC<DuplicatePhoneModalProps> = ({
  isOpen,
  existingClient,
  existingScheduledAppointments,
  incoming,
  batchIndex,
  batchTotal,
  onResolve,
}) => {
  const [selectedReplaceId, setSelectedReplaceId] = useState<string>('');

  useEffect(() => {
    if (existingScheduledAppointments.length > 0) {
      setSelectedReplaceId(existingScheduledAppointments[0].id);
    } else {
      setSelectedReplaceId('');
    }
  }, [existingClient?.id, existingScheduledAppointments]);

  if (!isOpen || !existingClient || !incoming) return null;

  const existingAddress = [
    existingClient.city,
    existingClient.district,
    existingClient.street,
    existingClient.apartment,
  ]
    .filter(Boolean)
    .join(', ');

  const statusLabel =
    existingClient.status === 'scheduled'
      ? ka.districts.statusScheduled
      : existingClient.status === 'waitlist'
        ? ka.districts.statusWaitlist
        : ka.districts.statusActive;

  const statusTone =
    existingClient.status === 'scheduled'
      ? 'bg-fits-container text-on-fits-container'
      : existingClient.status === 'waitlist'
        ? 'bg-tight-container text-on-tight-container'
        : 'bg-surface-variant text-on-surface-variant';

  const canReplaceAppointment =
    incoming.hasAppointment && existingScheduledAppointments.length > 0;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="duplicate-phone-title"
    >
      <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-surface-card border border-outline shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 bg-surface-card/95 backdrop-blur-md border-b border-outline px-5 py-4 flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-tight-container text-on-tight-container flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  id="duplicate-phone-title"
                  className="text-base sm:text-lg font-bold text-on-surface leading-snug"
                >
                  {ka.duplicatePhone.title}
                </h2>
                {batchTotal && batchTotal > 1 && batchIndex !== undefined && (
                  <span className="px-2 py-0.5 rounded-full bg-primary-container text-on-primary-container text-[11px] font-bold tabular-nums">
                    {ka.duplicatePhone.batchProgress(batchIndex + 1, batchTotal)}
                  </span>
                )}
              </div>
              <p className="text-xs text-on-surface-variant mt-0.5 leading-relaxed">
                {ka.duplicatePhone.subtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onResolve('cancel')}
            aria-label={ka.common.close}
            className="w-9 h-9 rounded-xl bg-surface-variant flex items-center justify-center text-on-surface shrink-0 hover:opacity-85 transition-opacity"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Comparison Body */}
        <div className="p-5 space-y-4">
          {/* Existing Client + Existing Scheduled Visits */}
          <section className="rounded-2xl bg-surface-variant/75 border border-outline p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wide text-on-surface-variant">
                {ka.duplicatePhone.existingSectionTitle}
              </span>
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${statusTone}`}>
                {statusLabel}
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-sm font-bold text-on-surface">
                <User className="w-4 h-4 text-primary-deep shrink-0" />
                <span className="truncate">{existingClient.name}</span>
              </div>
              <div className="flex items-center gap-2 text-xs text-on-surface-variant tabular-nums">
                <Phone className="w-3.5 h-3.5 text-primary shrink-0" />
                <span>{existingClient.phone}</span>
              </div>
              <div className="flex items-start gap-2 text-xs text-on-surface-variant">
                <MapPin className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                <span className="min-w-0 break-words">
                  {existingAddress || ka.duplicatePhone.addressEmpty}
                </span>
              </div>
            </div>

            {/* Existing Scheduled Appointments List */}
            <div className="pt-2.5 border-t border-outline/70 space-y-2">
              <div className="text-[11px] font-bold text-on-surface-variant">
                {existingScheduledAppointments.length > 1 && incoming.hasAppointment
                  ? ka.duplicatePhone.selectVisitToReplace
                  : ka.duplicatePhone.existingVisitsTitle}
              </div>

              {existingScheduledAppointments.length === 0 ? (
                <p className="text-xs text-on-surface-variant italic">
                  {ka.duplicatePhone.noScheduledVisits}
                </p>
              ) : (
                <div className="space-y-2">
                  {existingScheduledAppointments.map((apt) => {
                    const isSelected = selectedReplaceId === apt.id;
                    const endTime = minutesToTime(apt.startMinutes + apt.totalDurationMinutes);
                    return (
                      <label
                        key={apt.id}
                        className={`block rounded-xl p-2.5 border transition-colors ${
                          existingScheduledAppointments.length > 1 && incoming.hasAppointment
                            ? isSelected
                              ? 'bg-surface-card border-primary cursor-pointer'
                              : 'bg-surface-card/60 border-outline/70 cursor-pointer'
                            : 'bg-surface-card border-outline/70'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          {existingScheduledAppointments.length > 1 && incoming.hasAppointment && (
                            <input
                              type="radio"
                              name="replace-appointment"
                              checked={isSelected}
                              onChange={() => setSelectedReplaceId(apt.id)}
                              className="mt-1 accent-primary-deep"
                            />
                          )}
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-on-surface tabular-nums">
                              <span className="inline-flex items-center gap-1">
                                <Calendar className="w-3.5 h-3.5 text-primary-deep" />
                                {apt.date}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3.5 h-3.5 text-primary-deep" />
                                {minutesToTime(apt.startMinutes)}–{endTime}
                              </span>
                              <span className="ml-auto text-primary-deep">
                                {apt.price} {ka.units.gel}
                              </span>
                            </div>
                            <div className="flex items-start gap-1.5 text-[11.5px] text-on-surface-variant">
                              <Scissors className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
                              <span className="min-w-0 break-words">
                                {apt.serviceNames.join(', ')}
                              </span>
                            </div>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* New Incoming Booking / Client Details */}
          <section className="rounded-2xl bg-primary-container/35 border border-primary/35 p-4 space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wide text-primary-deep">
              {ka.duplicatePhone.newSectionTitle}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-sm font-bold text-on-surface">
                <span className="truncate">{incoming.clientName}</span>
                {typeof incoming.price === 'number' && incoming.price > 0 && (
                  <span className="text-primary-deep tabular-nums shrink-0">
                    {incoming.price} {ka.units.gel}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 text-xs text-on-surface-variant tabular-nums">
                <Phone className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                <span>{incoming.phone}</span>
              </div>

              {incoming.address && (
                <div className="flex items-start gap-2 text-xs text-on-surface-variant">
                  <MapPin className="w-3.5 h-3.5 text-primary-deep shrink-0 mt-0.5" />
                  <span className="min-w-0 break-words">{incoming.address}</span>
                </div>
              )}

              {incoming.hasAppointment && incoming.date ? (
                <div className="pt-1.5 space-y-1">
                  <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-on-surface tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5 text-primary-deep" />
                      {incoming.date}
                    </span>
                    {incoming.startMinutes !== undefined && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-primary-deep" />
                        {minutesToTime(incoming.startMinutes)}
                      </span>
                    )}
                  </div>
                  {incoming.serviceNames && incoming.serviceNames.length > 0 && (
                    <div className="flex items-start gap-1.5 text-xs text-on-surface-variant">
                      <Scissors className="w-3.5 h-3.5 text-primary-deep shrink-0 mt-0.5" />
                      <span className="min-w-0 break-words">
                        {incoming.serviceNames.join(', ')}
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-xs font-medium text-on-surface-variant pt-1">
                  {ka.duplicatePhone.destinationWaitlist}
                </div>
              )}
            </div>
          </section>

          {/* 3 Clear Resolution Actions */}
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() =>
                onResolve(
                  'replace',
                  canReplaceAppointment
                    ? selectedReplaceId || existingScheduledAppointments[0]?.id
                    : undefined
                )
              }
              className="w-full h-12 px-4 rounded-2xl bg-primary-deep text-on-primary-deep text-sm font-bold flex items-center justify-center gap-2 shadow-xs hover:opacity-95 transition-opacity"
            >
              <RefreshCw className="w-4 h-4 shrink-0" />
              <span>
                {incoming.hasAppointment
                  ? ka.duplicatePhone.btnReplace
                  : ka.duplicatePhone.btnReplaceClientOnly}
              </span>
            </button>

            {incoming.hasAppointment && (
              <button
                type="button"
                onClick={() => onResolve('add_extra')}
                className="w-full h-12 px-4 rounded-2xl bg-fits-container text-on-fits-container border border-fits/30 text-sm font-bold flex items-center justify-center gap-2 hover:opacity-95 transition-opacity"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{ka.duplicatePhone.btnAddExtra}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onResolve('cancel')}
              className="w-full h-11 px-4 rounded-2xl bg-surface-variant text-on-surface text-sm font-semibold flex items-center justify-center gap-2 hover:bg-outline/50 transition-colors"
            >
              <X className="w-4 h-4 shrink-0" />
              <span>{ka.duplicatePhone.btnCancel}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
