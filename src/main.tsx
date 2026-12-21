import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import App from './App.tsx';
import './index.css';

try {
  if (Capacitor.isNativePlatform()) {
    void CapacitorUpdater.notifyAppReady().catch(() => {
      // Ignore on environments where native updater plugin is unavailable
    });
  }
} catch {
  // Ignore on non-native web runtimes
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
