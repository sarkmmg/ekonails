import React from 'react';
import {
  Bug,
  Calendar,
  Download,
  History,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import { UpdateCheckResult } from '../types';
import type { OtaProgressState } from '../services/updater';
import { ka } from '../locales/ka';
import {
  formatGeorgianReleaseDate,
  hasAnyReleaseNotes,
  humanizeReleaseLineToGeorgian,
  normalizeReleaseTitle,
  normalizeVersion,
  ParsedReleaseNotes,
  ReleaseEntry,
} from '../utils/changelogParser';

interface ReleaseNotesSectionsProps {
  parsed: ParsedReleaseNotes;
}

function sanitizeNotesList(items: string[]): string[] {
  const out: string[] = [];
  for (const raw of items) {
    const clean = humanizeReleaseLineToGeorgian(raw);
    if (clean && !out.includes(clean)) {
      out.push(clean);
    }
  }
  return out;
}

export const ReleaseNotesSections: React.FC<ReleaseNotesSectionsProps> = ({ parsed }) => {
  const localizedParsed: ParsedReleaseNotes = {
    added: sanitizeNotesList(parsed.added),
    changed: sanitizeNotesList(parsed.changed),
    fixed: sanitizeNotesList(parsed.fixed),
    uncategorized: sanitizeNotesList(parsed.uncategorized),
    technicalLinks: parsed.technicalLinks,
  };

  if (!hasAnyReleaseNotes(localizedParsed)) {
    return (
      <p className="text-sm text-on-surface-variant leading-relaxed py-2">
        {ka.changelog.emptyNotes}
      </p>
    );
  }

  return (
    <div className="space-y-4">
      {localizedParsed.added.length > 0 && (
        <section className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-fits-container text-on-fits-container border border-fits/25">
            <span aria-hidden="true">✨</span>
            <span>{ka.changelog.catAdded}</span>
          </div>
          <ul className="space-y-1.5 pl-1">
            {localizedParsed.added.map((item, idx) => (
              <li
                key={`add-${idx}`}
                className="flex items-start gap-2.5 text-sm text-on-surface leading-relaxed"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-fits mt-2 shrink-0" />
                <span className="min-w-0 break-words">{item}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {localizedParsed.changed.length > 0 && (
        <section className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-tight-container text-on-tight-container border border-tight/25">
            <span aria-hidden="true">🔄</span>
            <span>{ka.changelog.catChanged}</span>
          </div>
          <ul className="space-y-1.5 pl-1">
            {localizedParsed.changed.map((item, idx) => (
              <li
                key={`chg-${idx}`}
                className="flex items-start gap-2.5 text-sm text-on-surface leading-relaxed"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-tight mt-2 shrink-0" />
                <span className="min-w-0 break-words">{item}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {localizedParsed.fixed.length > 0 && (
        <section className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-conflict-container text-on-conflict-container border border-conflict/25">
            <span aria-hidden="true">🐛</span>
            <span>{ka.changelog.catFixed}</span>
          </div>
          <ul className="space-y-1.5 pl-1">
            {localizedParsed.fixed.map((item, idx) => (
              <li
                key={`fix-${idx}`}
                className="flex items-start gap-2.5 text-sm text-on-surface leading-relaxed"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-conflict mt-2 shrink-0" />
                <span className="min-w-0 break-words">{item}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {localizedParsed.uncategorized.length > 0 && (
        <section className="space-y-2">
          {(localizedParsed.added.length > 0 ||
            localizedParsed.changed.length > 0 ||
            localizedParsed.fixed.length > 0) && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-surface-variant text-on-surface-variant border border-outline">
              <span>{ka.changelog.catGeneral}</span>
            </div>
          )}
          <ul className="space-y-1.5 pl-1">
            {localizedParsed.uncategorized.map((item, idx) => (
              <li
                key={`gen-${idx}`}
                className="flex items-start gap-2.5 text-sm text-on-surface leading-relaxed"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-primary-deep mt-2 shrink-0" />
                <span className="min-w-0 break-words">{item}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
};

interface UpdateAvailableModalProps {
  updateInfo: UpdateCheckResult | null;
  isOpen: boolean;
  isUpdatingOta: boolean;
  otaProgress: OtaProgressState;
  onClose: () => void;
  onUpdateNow: () => void;
  onDownloadApkFallback: () => void;
}

export const UpdateAvailableModal: React.FC<UpdateAvailableModalProps> = ({
  updateInfo,
  isOpen,
  isUpdatingOta,
  otaProgress,
  onClose,
  onUpdateNow,
  onDownloadApkFallback,
}) => {
  if (!isOpen || !updateInfo || !updateInfo.hasUpdate) return null;

  const formattedDate = formatGeorgianReleaseDate(updateInfo.publishedAt);
  const isOtaActive =
    isUpdatingOta ||
    otaProgress.stage === 'downloading' ||
    otaProgress.stage === 'installing' ||
    otaProgress.stage === 'reloading';
  const showApkFallback = !updateInfo.otaBundleUrl || otaProgress.stage === 'error';

  const progressBoxLabel =
    otaProgress.stage === 'reloading'
      ? ka.changelog.otaReloading
      : otaProgress.stage === 'installing'
        ? ka.changelog.otaInstalling
        : ka.changelog.otaDownloading;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-available-modal-title"
    >
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-3xl bg-surface-card border border-outline shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-4 pt-4 pb-3 sm:px-5 sm:pt-5 sm:pb-4 border-b border-outline flex items-start justify-between gap-2.5 shrink-0">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-primary-container text-primary-deep flex items-center justify-center shrink-0">
              <Download className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-fits-container text-on-fits-container whitespace-nowrap">
                  {ka.changelog.badgeNew}
                </span>
                {formattedDate && (
                  <span className="text-[11px] font-medium text-on-surface-variant whitespace-nowrap">
                    {formattedDate}
                  </span>
                )}
              </div>
              <h2
                id="update-available-modal-title"
                className="text-lg sm:text-xl font-bold text-on-surface leading-snug"
              >
                {ka.changelog.updateModalTitle(updateInfo.latestVersion)}
              </h2>
              <p className="text-xs sm:text-sm text-on-surface-variant mt-0.5 tabular-nums leading-snug">
                {ka.changelog.updateModalSubtitle(
                  updateInfo.currentVersion,
                  updateInfo.latestVersion
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isOtaActive}
            onClick={onClose}
            aria-label={ka.common.close}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-surface-variant text-on-surface-variant hover:text-on-surface flex items-center justify-center shrink-0 transition-colors disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Categorized Release Notes */}
        <div
          data-testid="update-modal-body"
          className="px-4 py-3.5 sm:px-5 sm:py-4 overflow-y-auto flex-1 min-h-0 space-y-4"
        >
          <ReleaseNotesSections parsed={updateInfo.parsedNotes} />

          {/* Live In-App OTA Progress Bar */}
          {isOtaActive && (
            <div className="rounded-2xl bg-primary-container/60 border border-primary/25 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs font-bold text-primary-deep">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span className="truncate">{progressBoxLabel}</span>
                </span>
                <span className="tabular-nums shrink-0">{otaProgress.percent}%</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-surface-card overflow-hidden border border-outline/60">
                <div
                  className="h-full rounded-full bg-[#9E5242] transition-all duration-300 ease-out"
                  style={{ width: `${Math.max(6, Math.min(100, otaProgress.percent))}%` }}
                />
              </div>
            </div>
          )}

          {/* Error Notice when OTA fails */}
          {otaProgress.stage === 'error' && (
            <div
              data-testid="update-modal-error"
              className="rounded-2xl bg-conflict-container text-on-conflict-container p-3 text-xs break-all font-medium leading-relaxed"
            >
              {otaProgress.errorMessage || ka.changelog.otaFailedFallbackHint}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 pt-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-5 sm:pt-4 border-t border-outline bg-surface/60 flex flex-col gap-2 shrink-0">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-end gap-2.5">
            <button
              type="button"
              disabled={isOtaActive}
              onClick={onClose}
              className="min-h-[44px] py-2.5 px-4 rounded-2xl bg-surface-variant text-on-surface text-sm font-semibold hover:opacity-90 transition-opacity disabled:opacity-50 whitespace-nowrap"
            >
              {ka.changelog.btnLater}
            </button>
            {updateInfo.otaBundleUrl && (
              <button
                type="button"
                disabled={isOtaActive}
                onClick={onUpdateNow}
                className="min-h-[44px] py-2.5 px-5 rounded-2xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {isOtaActive ? (
                  <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <Download className="w-4 h-4 shrink-0" />
                )}
                <span>{isOtaActive ? ka.changelog.otaButtonBusy : ka.changelog.btnUpdateNow}</span>
              </button>
            )}
          </div>

          {/* Secondary APK Fallback ONLY when dist.zip is missing or OTA fails */}
          {showApkFallback && !isOtaActive && (
            <button
              type="button"
              onClick={onDownloadApkFallback}
              className="w-full h-10 px-4 rounded-xl bg-surface-card hover:bg-surface-variant text-on-surface text-xs font-semibold border border-outline flex items-center justify-center gap-1.5 transition-colors"
            >
              <Download className="w-3.5 h-3.5 text-primary-deep shrink-0" />
              <span>{ka.changelog.otaFallbackApkBtn}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface PostUpdateWhatsNewModalProps {
  release: ReleaseEntry | null;
  onDismiss: () => void;
}

export const PostUpdateWhatsNewModal: React.FC<PostUpdateWhatsNewModalProps> = ({
  release,
  onDismiss,
}) => {
  if (!release) return null;

  const formattedDate = formatGeorgianReleaseDate(release.publishedAt);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="post-update-whats-new-title"
    >
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-3xl bg-surface-card border border-outline shadow-2xl overflow-hidden">
        {/* Header (fixed) */}
        <div className="px-4 pt-4 pb-3 sm:px-5 sm:pt-5 sm:pb-4 border-b border-outline flex items-start justify-between gap-2.5 shrink-0">
          <div className="flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-primary-container text-primary-deep flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5 mb-1">
                <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-primary-container text-on-primary-container tabular-nums whitespace-nowrap">
                  v{release.version}
                </span>
                {formattedDate && (
                  <span className="text-[11px] font-medium text-on-surface-variant whitespace-nowrap">
                    {formattedDate}
                  </span>
                )}
              </div>
              <h2
                id="post-update-whats-new-title"
                className="text-base sm:text-lg font-bold text-on-surface leading-snug break-words"
              >
                {ka.changelog.whatsNewTitle(release.version)}
              </h2>
              <p className="text-xs sm:text-sm text-on-surface-variant mt-0.5 leading-snug">
                {ka.changelog.whatsNewSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onDismiss}
            aria-label={ka.common.close}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-surface-variant text-on-surface-variant hover:text-on-surface flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Categorized Notes (ONLY middle section scrolls) */}
        <div className="px-4 py-3.5 sm:px-5 sm:py-4 overflow-y-auto flex-1 min-h-0">
          <ReleaseNotesSections parsed={release.parsed} />
        </div>

        {/* Primary "გასაგებია" Button (fixed footer) */}
        <div className="px-4 pt-3.5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-5 sm:pt-4 border-t border-outline bg-surface/60 shrink-0">
          <button
            type="button"
            onClick={onDismiss}
            className="w-full h-11 rounded-2xl bg-primary-deep text-on-primary-deep text-sm font-semibold shadow-sm hover:opacity-95 transition-opacity cursor-pointer"
          >
            {ka.changelog.btnGotIt}
          </button>
        </div>
      </div>
    </div>
  );
};

interface ChangelogHistoryViewProps {
  currentVersion: string;
  releases: ReleaseEntry[];
  source: 'github' | 'local';
  loading: boolean;
  onRefresh: () => void;
}

export const ChangelogHistoryView: React.FC<ChangelogHistoryViewProps> = ({
  currentVersion,
  releases,
  source,
  loading,
  onRefresh,
}) => {
  const normalizedCurrent = normalizeVersion(currentVersion);

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      {/* Top Summary Banner */}
      <div className="rounded-3xl bg-surface-card border border-outline p-4 flex flex-wrap items-center justify-between gap-3 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-primary-container text-primary-deep flex items-center justify-center shrink-0">
            <History className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-on-surface flex items-center gap-2 flex-wrap">
              <span>{ka.changelog.historySubtitle}</span>
            </div>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary-container text-on-primary-container tabular-nums">
                v{normalizedCurrent}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                  source === 'github'
                    ? 'bg-fits-container text-on-fits-container'
                    : 'bg-surface-variant text-on-surface-variant'
                }`}
              >
                {source === 'github' ? ka.changelog.sourceGithub : ka.changelog.sourceOffline}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={onRefresh}
          className="h-9 px-3.5 rounded-xl bg-surface-variant hover:bg-outline/60 text-on-surface text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{ka.changelog.btnRefresh}</span>
        </button>
      </div>

      {/* Loading Indicator */}
      {loading && releases.length === 0 && (
        <div className="rounded-3xl bg-surface-card border border-outline p-8 text-center text-sm text-on-surface-variant">
          {ka.changelog.loadingHistory}
        </div>
      )}

      {/* Chronological Release Cards */}
      <div className="space-y-3.5">
        {releases.map((release) => {
          const isCurrent = normalizeVersion(release.version) === normalizedCurrent;
          const dateLabel = formatGeorgianReleaseDate(release.publishedAt);
          const counts = {
            added: release.parsed.added.length,
            changed: release.parsed.changed.length,
            fixed: release.parsed.fixed.length,
          };

          return (
            <article
              key={`${release.version}-${release.source}`}
              className="rounded-3xl bg-surface-card border border-outline p-5 space-y-4 shadow-[0_1px_2px_rgba(44,34,30,0.04)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-outline/80">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-primary-deep text-on-primary-deep tabular-nums">
                      v{release.version}
                    </span>
                    {isCurrent && (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-fits-container text-on-fits-container">
                        {ka.changelog.badgeCurrent}
                      </span>
                    )}
                    {dateLabel && (
                      <span className="inline-flex items-center gap-1 text-xs text-on-surface-variant">
                        <Calendar className="w-3.5 h-3.5" />
                        <span>{dateLabel}</span>
                      </span>
                    )}
                  </div>
                  <h2 className="text-[15px] font-bold text-on-surface leading-snug">
                    {normalizeReleaseTitle(release.name, release.version)}
                  </h2>
                </div>

                {/* Compact Category Counters */}
                {(counts.added > 0 || counts.changed > 0 || counts.fixed > 0) && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {counts.added > 0 && (
                      <span
                        title={ka.changelog.catAdded}
                        className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-fits-container text-on-fits-container tabular-nums"
                      >
                        ✨ {counts.added}
                      </span>
                    )}
                    {counts.changed > 0 && (
                      <span
                        title={ka.changelog.catChanged}
                        className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-tight-container text-on-tight-container tabular-nums"
                      >
                        🔄 {counts.changed}
                      </span>
                    )}
                    {counts.fixed > 0 && (
                      <span
                        title={ka.changelog.catFixed}
                        className="px-2 py-0.5 rounded-lg text-[11px] font-semibold bg-conflict-container text-on-conflict-container tabular-nums inline-flex items-center gap-1"
                      >
                        <Bug className="w-3 h-3" />
                        <span>{counts.fixed}</span>
                      </span>
                    )}
                  </div>
                )}
              </div>

              <ReleaseNotesSections parsed={release.parsed} />
            </article>
          );
        })}
      </div>
    </div>
  );
};
