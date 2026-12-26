import { Dispatch, SetStateAction, useEffect } from 'react';
import { UpdateCheckResult } from '../types';
import { checkMapsApiStatus } from '../services/routing';
import {
  checkForAppUpdate,
  fetchReleaseHistory,
  getCurrentAppVersion,
  getReleaseForVersion,
  notifyOtaReady,
  shouldShowPostUpdateModal,
} from '../services/updater';
import type { ReleaseEntry } from '../utils/changelogParser';
import { getPlatformUpdatePolicy } from '../utils/platform';
import { NativeAdminGateState } from '../utils/nativeAdminGate';

export interface UseAppEnvironmentAndUpdatesParams {
  isNativeApp: boolean;
  nativeGateState: NativeAdminGateState;
  setIsOnline: Dispatch<SetStateAction<boolean>>;
  setMapsConfigured: Dispatch<SetStateAction<boolean>>;
  setReleaseHistory: Dispatch<SetStateAction<ReleaseEntry[]>>;
  setReleaseSource: Dispatch<SetStateAction<'github' | 'bundled'>>;
  setWhatsNewRelease: Dispatch<SetStateAction<ReleaseEntry | null>>;
  setUpdateInfo: Dispatch<SetStateAction<UpdateCheckResult | null>>;
  setIsUpdateModalOpen: Dispatch<SetStateAction<boolean>>;
}

/**
 * Tracks browser online/offline state, checks Maps proxy availability,
 * and runs native-only OTA readiness + GitHub release update checks after APK unlock.
 */
export function useAppEnvironmentAndUpdates({
  isNativeApp,
  nativeGateState,
  setIsOnline,
  setMapsConfigured,
  setReleaseHistory,
  setReleaseSource,
  setWhatsNewRelease,
  setUpdateInfo,
  setIsUpdateModalOpen,
}: UseAppEnvironmentAndUpdatesParams): void {
  // Online/Offline listener + Maps status
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    void checkMapsApiStatus().then(setMapsConfigured);

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [setIsOnline, setMapsConfigured]);

  // Native-only OTA ready & GitHub Release Update check (ONLY after APK Admin unlock)
  useEffect(() => {
    if (isNativeApp && nativeGateState !== 'unlocked') return;
    const nativePolicy = getPlatformUpdatePolicy(isNativeApp);
    if (!nativePolicy.enableAutoUpdateCheck) return;

    let cancelled = false;
    const currentVer = getCurrentAppVersion();
    void notifyOtaReady();

    void fetchReleaseHistory(10).then(({ releases, source }) => {
      if (cancelled) return;
      setReleaseHistory(releases);
      setReleaseSource(source);
      setWhatsNewRelease((current) =>
        current ? getReleaseForVersion(currentVer, releases) : null
      );
    });

    void checkForAppUpdate().then((result) => {
      if (cancelled) return;
      if (result.hasUpdate) {
        setUpdateInfo(result);
        if (!shouldShowPostUpdateModal(currentVer)) {
          setIsUpdateModalOpen(true);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    isNativeApp,
    nativeGateState,
    setReleaseHistory,
    setReleaseSource,
    setWhatsNewRelease,
    setUpdateInfo,
    setIsUpdateModalOpen,
  ]);
}
