import { MutableRefObject, useEffect, useRef } from 'react';
import { App as CapApp } from '@capacitor/app';
import { SettingsSubPage, TabId } from '../types';
import { NativeAdminGateState } from '../utils/nativeAdminGate';

export interface AndroidBackHandlerState {
  isNativeApp: boolean;
  nativeGateState: NativeAdminGateState;
  isQrScannerOpen: boolean;
  hasConfirmDialog: boolean;
  hasPendingDuplicate: boolean;
  isMobileDrawerOpen: boolean;
  isAssistantOpen: boolean;
  isAssistantMinimized: boolean;
  isGpsOnboardingOpen: boolean;
  isUpdateModalOpen: boolean;
  hasWhatsNewRelease: boolean;
  isBookingOpen: boolean;
  isSettingsOpen: boolean;
  settingsSubPage: SettingsSubPage;
  activeTab: TabId;
  closeClientsInspectorRef: MutableRefObject<(() => boolean) | null>;
  onCloseQrScanner: () => void;
  onCloseConfirmDialog: () => void;
  onClosePendingDuplicate: () => void;
  onCloseMobileDrawer: () => void;
  onMinimizeAssistant: () => void;
  onCloseGpsOnboarding: () => void;
  onCloseUpdateModal: () => void;
  onCloseWhatsNewRelease: () => void;
  onCloseBooking: () => void;
  onBackSettingsHub: () => void;
  onCloseSettings: () => void;
  onSwitchToSchedule: () => void;
}

/**
 * Handles Android hardware back button & swipe-back gestures via @capacitor/app,
 * closing active overlays/modals in strict priority order before exiting the app.
 */
export function useAndroidBackHandler(config: AndroidBackHandlerState): void {
  const latestRef = useRef(config);
  latestRef.current = config;

  useEffect(() => {
    let removeListener: (() => void) | null = null;
    let disposed = false;

    try {
      void CapApp.addListener('backButton', () => {
        const state = latestRef.current;

        if (state.isQrScannerOpen) {
          state.onCloseQrScanner();
          return;
        }

        if (state.isNativeApp && state.nativeGateState !== 'unlocked') {
          void CapApp.exitApp();
          return;
        }

        if (state.hasConfirmDialog) {
          state.onCloseConfirmDialog();
          return;
        }
        if (state.hasPendingDuplicate) {
          state.onClosePendingDuplicate();
          return;
        }
        if (state.isMobileDrawerOpen) {
          state.onCloseMobileDrawer();
          return;
        }
        if (state.isAssistantOpen && !state.isAssistantMinimized) {
          state.onMinimizeAssistant();
          return;
        }
        if (state.isGpsOnboardingOpen) {
          state.onCloseGpsOnboarding();
          return;
        }
        if (state.isUpdateModalOpen) {
          state.onCloseUpdateModal();
          return;
        }
        if (state.hasWhatsNewRelease) {
          state.onCloseWhatsNewRelease();
          return;
        }
        if (state.isBookingOpen) {
          state.onCloseBooking();
          return;
        }
        if (state.closeClientsInspectorRef.current?.()) {
          return;
        }
        if (state.isSettingsOpen) {
          if (state.settingsSubPage !== 'hub') {
            state.onBackSettingsHub();
          } else {
            state.onCloseSettings();
          }
          return;
        }
        if (state.activeTab !== 'schedule') {
          state.onSwitchToSchedule();
          return;
        }

        void CapApp.exitApp();
      }).then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          removeListener = () => {
            void handle.remove();
          };
        }
      });
    } catch {
      // Safe no-op on plain web browsers without native Capacitor bridge
    }

    return () => {
      disposed = true;
      removeListener?.();
    };
  }, []);
}
