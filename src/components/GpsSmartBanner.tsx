import React, { useState } from 'react';
import {
  MapPin,
  CheckCircle2,
  RotateCcw,
  AlertTriangle,
  Clock,
  MessageCircle,
  XCircle,
  X,
  Loader2,
} from 'lucide-react';
import {
  GpsAutoCompletedNotice,
  GpsCheckInState,
  GpsDelayAlert,
} from '../types';
import { ka } from '../locales/ka';

interface GpsSmartBannerProps {
  activeCheckIn: GpsCheckInState | null;
  autoCompletedNotice: GpsAutoCompletedNotice | null;
  delayAlert: GpsDelayAlert | null;
  onUndoAutoComplete: (notice: GpsAutoCompletedNotice) => void;
  onDismissAutoCompleted: () => void;
  onShiftDelayedVisit: (appointmentId: string, minutes: number) => Promise<void> | void;
  onSendDelayWhatsapp: (alert: GpsDelayAlert) => void;
  onCancelDelayedVisit: (appointmentId: string) => void;
  onDismissDelayAlert: (appointmentId: string) => void;
}

export const GpsSmartBanner: React.FC<GpsSmartBannerProps> = ({
  activeCheckIn,
  autoCompletedNotice,
  delayAlert,
  onUndoAutoComplete,
  onDismissAutoCompleted,
  onShiftDelayedVisit,
  onSendDelayWhatsapp,
  onCancelDelayedVisit,
  onDismissDelayAlert,
}) => {
  const [shiftingMinutes, setShiftingMinutes] = useState<number | null>(null);

  if (!activeCheckIn && !autoCompletedNotice && !delayAlert) return null;

  const isShifting = shiftingMinutes !== null;

  const handleShiftClick = async (appointmentId: string, minutes: number) => {
    if (isShifting) return;
    setShiftingMinutes(minutes);
    try {
      await onShiftDelayedVisit(appointmentId, minutes);
    } finally {
      setShiftingMinutes(null);
    }
  };

  return (
    <div className="space-y-2.5 mb-4">
      {/* Smart Delay Warning Banner with 3 Direct Actions */}
      {delayAlert && (
        <div
          role="alert"
          className="p-3.5 rounded-3xl border border-tight/40 bg-tight-container shadow-xs space-y-2.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="w-4 h-4 text-tight shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-on-tight-container leading-snug">
                  {ka.gps.delayWarningBanner(
                    delayAlert.clientName,
                    delayAlert.district
                  )}
                </p>
                <p className="text-[11px] text-on-tight-container/80 mt-0.5 tabular-nums">
                  {ka.gps.delayMeta(
                    delayAlert.minutesUntilStart,
                    delayAlert.estimatedTravelMinutes
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={isShifting}
              onClick={() => onDismissDelayAlert(delayAlert.appointmentId)}
              aria-label={ka.common.close}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-on-tight-container/75 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-50 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={isShifting}
              onClick={() => void handleShiftClick(delayAlert.appointmentId, 15)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-primary-deep text-on-primary-deep text-[11px] font-bold hover:brightness-105 disabled:opacity-60 transition-all cursor-pointer"
            >
              {shiftingMinutes === 15 ? (
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
              ) : (
                <Clock className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{ka.gps.delayShift15Btn}</span>
            </button>
            <button
              type="button"
              disabled={isShifting}
              onClick={() => void handleShiftClick(delayAlert.appointmentId, 30)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-primary/40 bg-surface-card text-primary-deep text-[11px] font-bold hover:bg-primary-container/60 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {shiftingMinutes === 30 && (
                <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin" />
              )}
              <span>{ka.gps.delayShift30Btn}</span>
            </button>
            <button
              type="button"
              disabled={isShifting}
              onClick={() => onSendDelayWhatsapp(delayAlert)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-fits/40 bg-fits-container text-on-fits-container text-[11px] font-bold hover:brightness-95 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <MessageCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{ka.gps.delayWhatsappBtn}</span>
            </button>
            <button
              type="button"
              disabled={isShifting}
              onClick={() => onCancelDelayedVisit(delayAlert.appointmentId)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-conflict/35 bg-conflict-container text-on-conflict-container text-[11px] font-bold hover:brightness-95 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{ka.gps.delayCancelBtn}</span>
            </button>
          </div>
        </div>
      )}

      {/* Auto-Completed Visit Undoable Banner */}
      {autoCompletedNotice && (
        <div className="px-3.5 py-2.5 rounded-2xl border border-fits/35 bg-fits-container flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-fits shrink-0" />
            <span className="text-xs font-semibold text-on-fits-container truncate">
              {ka.gps.autoCompletedBanner(autoCompletedNotice.district)}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onUndoAutoComplete(autoCompletedNotice)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-surface-card border border-outline text-[11px] font-bold text-on-surface hover:bg-surface-variant transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{ka.gps.undoBtn}</span>
            </button>
            <button
              type="button"
              onClick={onDismissAutoCompleted}
              aria-label={ka.common.close}
              className="w-7 h-7 rounded-lg flex items-center justify-center text-on-fits-container/75 hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Active On-Site Check-In Indicator */}
      {activeCheckIn && (
        <div className="px-3.5 py-2 rounded-2xl border border-primary/30 bg-primary-container flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-primary-deep shrink-0" />
            <span className="text-xs font-semibold text-on-primary-container truncate">
              {ka.gps.checkInBanner(activeCheckIn.clientName, activeCheckIn.district)}
            </span>
          </div>
          <span className="text-[11px] font-medium text-on-primary-container/80 shrink-0 tabular-nums">
            ~{activeCheckIn.distanceMeters} მ
          </span>
        </div>
      )}
    </div>
  );
};
