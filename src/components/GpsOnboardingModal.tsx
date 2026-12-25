import React, { useState } from 'react';
import { MapPin, BellRing, CheckCircle2, X } from 'lucide-react';
import { ka } from '../locales/ka';

interface GpsOnboardingModalProps {
  open: boolean;
  onAllowAndEnable: () => Promise<void>;
  onLater: () => void;
}

export const GpsOnboardingModal: React.FC<GpsOnboardingModalProps> = ({
  open,
  onAllowAndEnable,
  onLater,
}) => {
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleEnable = async () => {
    setSubmitting(true);
    try {
      await onAllowAndEnable();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      onClick={onLater}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={ka.gps.onboardingTitle}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90dvh] flex flex-col rounded-3xl bg-surface-card border border-outline shadow-2xl overflow-hidden"
      >
        <div className="p-5 pb-4 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-primary-deep text-on-primary-deep flex items-center justify-center shrink-0 shadow-sm">
              <MapPin className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-on-surface">
                {ka.gps.onboardingTitle}
              </h2>
              <p className="text-xs text-on-surface-variant mt-0.5">
                {ka.gps.onboardingSubtitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onLater}
            aria-label={ka.common.close}
            className="w-8 h-8 rounded-xl flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-variant transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-3 overflow-y-auto flex-1 min-h-0">
          <div className="p-3.5 rounded-2xl bg-surface-variant border border-outline/70 flex items-start gap-3">
            <CheckCircle2 className="w-4 h-4 text-fits shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold text-on-surface">
                {ka.gps.onboardingBenefit1Title}
              </p>
              <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
                {ka.gps.onboardingBenefit1Desc}
              </p>
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-surface-variant border border-outline/70 flex items-start gap-3">
            <BellRing className="w-4 h-4 text-tight shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-bold text-on-surface">
                {ka.gps.onboardingBenefit2Title}
              </p>
              <p className="text-[11px] text-on-surface-variant mt-0.5 leading-relaxed">
                {ka.gps.onboardingBenefit2Desc}
              </p>
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              disabled={submitting}
              onClick={handleEnable}
              className="w-full sm:flex-1 h-11 shrink-0 px-4 rounded-2xl bg-primary-deep text-on-primary-deep text-xs font-bold hover:brightness-105 disabled:opacity-60 transition-all cursor-pointer"
            >
              {submitting ? ka.common.loading : ka.gps.onboardingAllowBtn}
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={onLater}
              className="w-full sm:w-auto h-11 shrink-0 px-4 rounded-2xl border border-outline bg-surface-card text-xs font-semibold text-on-surface-variant hover:bg-surface-variant transition-colors cursor-pointer"
            >
              {ka.gps.onboardingLaterBtn}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
