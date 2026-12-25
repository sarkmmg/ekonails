import { Capacitor } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { LocalNotifications } from '@capacitor/local-notifications';
import {
  GpsCoordinates,
  GpsPermissionStatus,
  GpsPermissionsState,
} from '../types';

function mapCapacitorPermission(raw?: string): GpsPermissionStatus {
  if (raw === 'granted') return 'granted';
  if (raw === 'denied') return 'denied';
  return 'prompt';
}

function mapCapacitorLocationPermission(geo?: {
  location?: string;
  coarseLocation?: string;
}): GpsPermissionStatus {
  if (geo?.location === 'granted' || geo?.coarseLocation === 'granted') {
    return 'granted';
  }
  if (geo?.location === 'prompt' || geo?.coarseLocation === 'prompt') {
    return 'prompt';
  }
  if (geo?.location === 'prompt-with-rationale' || geo?.coarseLocation === 'prompt-with-rationale') {
    return 'prompt';
  }
  if (geo?.location === 'denied' || geo?.coarseLocation === 'denied') {
    return 'denied';
  }
  return 'prompt';
}

export async function checkMicrophonePermission(): Promise<GpsPermissionStatus> {
  if (typeof navigator === 'undefined') return 'unsupported';
  if (
    'permissions' in navigator &&
    typeof navigator.permissions?.query === 'function'
  ) {
    try {
      const status = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      return mapCapacitorPermission(status.state);
    } catch {
      // Safari / Android WebView may not support permissions.query('microphone')
    }
  }
  if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
    return 'prompt';
  }
  return 'unsupported';
}

export async function requestMicrophonePermission(): Promise<GpsPermissionStatus> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return 'unsupported';
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    return 'granted';
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      return 'denied';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'unsupported';
    }
    return 'prompt';
  }
}

export async function checkCameraPermission(): Promise<GpsPermissionStatus> {
  if (typeof navigator === 'undefined') return 'unsupported';
  if (
    'permissions' in navigator &&
    typeof navigator.permissions?.query === 'function'
  ) {
    try {
      const status = await navigator.permissions.query({
        name: 'camera' as PermissionName,
      });
      return mapCapacitorPermission(status.state);
    } catch {
      // Safari / Android WebView may not support permissions.query('camera')
    }
  }
  if (navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function') {
    return 'prompt';
  }
  return 'unsupported';
}

export async function requestCameraPermission(): Promise<GpsPermissionStatus> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    return 'unsupported';
  }
  try {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
    } catch (innerErr) {
      const innerName = innerErr instanceof Error ? innerErr.name : '';
      if (innerName === 'OverconstrainedError' || innerName === 'ConstraintNotSatisfiedError') {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      } else {
        throw innerErr;
      }
    }
    stream.getTracks().forEach((track) => track.stop());
    return 'granted';
  } catch (err) {
    const name = err instanceof Error ? err.name : '';
    if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
      return 'denied';
    }
    if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
      return 'unsupported';
    }
    return 'prompt';
  }
}

export async function checkGpsAndNotificationPermissions(): Promise<GpsPermissionsState> {
  const [microphone, camera] = await Promise.all([
    checkMicrophonePermission(),
    checkCameraPermission(),
  ]);

  if (Capacitor.isNativePlatform()) {
    let location: GpsPermissionStatus = 'prompt';
    let notifications: GpsPermissionStatus = 'prompt';
    try {
      const geo = await Geolocation.checkPermissions();
      location = mapCapacitorLocationPermission(geo);
    } catch {
      location = 'prompt';
    }
    try {
      const notif = await LocalNotifications.checkPermissions();
      notifications = mapCapacitorPermission(notif.display);
    } catch {
      notifications = 'prompt';
    }
    return { location, notifications, microphone, camera };
  }

  // Web browser fallback
  let location: GpsPermissionStatus =
    typeof navigator !== 'undefined' && 'geolocation' in navigator ? 'prompt' : 'unsupported';
  if (
    location !== 'unsupported' &&
    typeof navigator !== 'undefined' &&
    'permissions' in navigator &&
    typeof navigator.permissions?.query === 'function'
  ) {
    try {
      const status = await navigator.permissions.query({
        name: 'geolocation' as PermissionName,
      });
      location = mapCapacitorPermission(status.state);
    } catch {
      // keep 'prompt'
    }
  }

  let notifications: GpsPermissionStatus = 'unsupported';
  if (typeof window !== 'undefined' && 'Notification' in window) {
    if (Notification.permission === 'granted') notifications = 'granted';
    else if (Notification.permission === 'denied') notifications = 'denied';
    else notifications = 'prompt';
  }

  return { location, notifications, microphone, camera };
}

export async function requestGpsAndNotificationPermissions(): Promise<GpsPermissionsState> {
  if (Capacitor.isNativePlatform()) {
    let location: GpsPermissionStatus = 'denied';
    let notifications: GpsPermissionStatus = 'denied';
    try {
      const geo = await Geolocation.requestPermissions({
        permissions: ['location', 'coarseLocation'],
      });
      location = mapCapacitorLocationPermission(geo);
    } catch {
      try {
        const current = await Geolocation.checkPermissions();
        location = mapCapacitorLocationPermission(current);
      } catch {
        location = 'denied';
      }
    }
    try {
      const notif = await LocalNotifications.requestPermissions();
      notifications = mapCapacitorPermission(notif.display);
    } catch {
      notifications = 'denied';
    }
    const [microphone, camera] = await Promise.all([
      requestMicrophonePermission(),
      checkCameraPermission(),
    ]);
    return { location, notifications, microphone, camera };
  }

  // Web browser fallback
  let location: GpsPermissionStatus = 'unsupported';
  if (typeof navigator !== 'undefined' && 'geolocation' in navigator) {
    location = await new Promise<GpsPermissionStatus>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        () => resolve('granted'),
        (err) => resolve(err.code === err.PERMISSION_DENIED ? 'denied' : 'prompt'),
        { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 }
      );
    });
  }

  let notifications: GpsPermissionStatus = 'unsupported';
  if (typeof window !== 'undefined' && 'Notification' in window) {
    try {
      const res = await Notification.requestPermission();
      notifications =
        res === 'granted' ? 'granted' : res === 'denied' ? 'denied' : 'prompt';
    } catch {
      notifications = 'prompt';
    }
  }

  const [microphone, camera] = await Promise.all([
    requestMicrophonePermission(),
    checkCameraPermission(),
  ]);
  return { location, notifications, microphone, camera };
}

export async function getCurrentGpsPositionOnce(): Promise<GpsCoordinates> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Geolocation.requestPermissions({
        permissions: ['location', 'coarseLocation'],
      });
    } catch {
      // Proceed to getCurrentPosition which surfaces exact permission state
    }
    const pos = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 12000,
      maximumAge: 15000,
    });
    return {
      lat: pos.coords.latitude,
      lng: pos.coords.longitude,
      timestampMs: pos.timestamp || Date.now(),
    };
  }

  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    throw new Error('ამ ბრაუზერში GPS მდებარეობის დადგენა მხარდაჭერილი არ არის.');
  }

  return new Promise<GpsCoordinates>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          timestampMs: pos.timestamp || Date.now(),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(new Error('GPS-ზე წვდომა აკრძალულია — ჩართეთ მდებარეობის ნებართვა ბრაუზერში.'));
        } else if (err.code === err.TIMEOUT) {
          reject(new Error('GPS სიგნალის მოლოდინის დრო ამოიწურა — სცადეთ კიდევ ერთხელ.'));
        } else {
          reject(new Error('მდებარეობის დადგენა ვერ მოხერხდა.'));
        }
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 }
    );
  });
}

export async function startGpsWatch(
  onPosition: (coords: GpsCoordinates) => void,
  onError?: (message: string) => void
): Promise<() => void> {
  if (Capacitor.isNativePlatform()) {
    try {
      const watchId = await Geolocation.watchPosition(
        {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 15000,
        },
        (pos, err) => {
          if (err) {
            onError?.(err.message || 'GPS სიგნალის შეცდომა');
            return;
          }
          if (pos?.coords) {
            onPosition({
              lat: pos.coords.latitude,
              lng: pos.coords.longitude,
              accuracyMeters: pos.coords.accuracy,
              timestampMs: pos.timestamp || Date.now(),
            });
          }
        }
      );

      return () => {
        Geolocation.clearWatch({ id: watchId }).catch(() => {
          // Ignore clear errors
        });
      };
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'GPS მონიტორინგი ვერ ჩაირთო');
      return () => {};
    }
  }

  // Web browser fallback
  if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
    onError?.('ბრაუზერს GPS ლოკაციის მხარდაჭერა არ აქვს');
    return () => {};
  }

  const watchId = navigator.geolocation.watchPosition(
    (pos) => {
      onPosition({
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracyMeters: pos.coords.accuracy,
        timestampMs: pos.timestamp || Date.now(),
      });
    },
    (err) => {
      if (err.code === err.PERMISSION_DENIED) {
        onError?.('ლოკაციაზე წვდომა აკრძალულია');
      }
    },
    {
      enableHighAccuracy: true,
      timeout: 15000,
      maximumAge: 20000,
    }
  );

  return () => {
    navigator.geolocation.clearWatch(watchId);
  };
}

let notificationSeq = 4100;

export async function sendLocalNotification(params: {
  title: string;
  body: string;
}): Promise<void> {
  const { title, body } = params;
  const id = ++notificationSeq;

  if (Capacitor.isNativePlatform()) {
    try {
      const perms = await LocalNotifications.checkPermissions();
      if (perms.display !== 'granted') return;
      await LocalNotifications.schedule({
        notifications: [
          {
            id,
            title,
            body,
            schedule: { at: new Date(Date.now() + 250) },
          },
        ],
      });
    } catch {
      // Ignore native notification failures cleanly
    }
    return;
  }

  // Web Notification fallback
  if (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    Notification.permission === 'granted'
  ) {
    try {
      new Notification(title, { body });
    } catch {
      // Ignore Web Notification failures inside restricted frames
    }
  }
}
