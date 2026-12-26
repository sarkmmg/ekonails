import { useEffect, useMemo, useState } from 'react';
import { CustomerProfile } from '../types';
import { updateCustomerPresenceCloud } from '../services/publicSiteFirebase';
import { CUSTOMER_PRESENCE_HEARTBEAT_MS, isCustomerOnline } from '../utils/presence';

export interface UseCustomerPresenceParams {
  isAdminUser: boolean;
  isNativeApp: boolean;
  webViewMode: 'public' | 'admin';
  firebaseUid?: string;
  customerProfile: CustomerProfile | null;
  customerProfiles: CustomerProfile[];
}

/**
 * Computes the live set of online customer UIDs (refreshed every 30s on Admin Panel)
 * and sends a 60s visibility-aware presence heartbeat for signed-in Public Website customers.
 */
export function useCustomerPresence({
  isAdminUser,
  isNativeApp,
  webViewMode,
  firebaseUid,
  customerProfile,
  customerProfiles,
}: UseCustomerPresenceParams): Set<string> {
  const [presenceTickMs, setPresenceTickMs] = useState<number>(() => Date.now());

  // Refresh online presence evaluation every 30s on Admin Panel
  useEffect(() => {
    if (!isAdminUser) return;
    const id = window.setInterval(() => setPresenceTickMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [isAdminUser]);

  const onlineCustomerUids = useMemo(() => {
    const set = new Set<string>();
    for (const profile of customerProfiles) {
      if (isCustomerOnline(profile, presenceTickMs)) {
        set.add(profile.uid);
      }
    }
    return set;
  }, [customerProfiles, presenceTickMs]);

  // Real-time Customer Online Presence Heartbeat (every 60s while Public Website tab is visible)
  useEffect(() => {
    const uid = firebaseUid;
    const hasProfile = Boolean(uid && customerProfile && customerProfile.uid === uid);
    if (isNativeApp || webViewMode !== 'public' || !uid || !hasProfile) {
      return;
    }

    const sendHeartbeat = (online: boolean) => {
      void updateCustomerPresenceCloud(uid, online).catch(() => {
        // Non-blocking presence update
      });
    };

    if (document.visibilityState === 'visible') {
      sendHeartbeat(true);
    }

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat(true);
      }
    }, CUSTOMER_PRESENCE_HEARTBEAT_MS);

    const handleVisibilityChange = () => {
      sendHeartbeat(document.visibilityState === 'visible');
    };

    const handlePageExit = () => {
      sendHeartbeat(false);
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageExit);
    window.addEventListener('beforeunload', handlePageExit);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageExit);
      window.removeEventListener('beforeunload', handlePageExit);
      sendHeartbeat(false);
    };
  }, [firebaseUid, customerProfile?.uid, isNativeApp, webViewMode]);

  return onlineCustomerUids;
}
