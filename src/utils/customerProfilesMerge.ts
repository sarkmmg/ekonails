import { Client, CustomerProfile } from '../types';
import {
  getClientAvatarSrc,
  MAX_AVATAR_DATA_URL_LENGTH,
  sanitizeAvatarDataUrl,
  sanitizeExternalPhotoUrl,
} from './avatarUtils';
import { normalizePhoneKey } from './phoneMatch';

export interface WaAvatarCacheEntry {
  dataUrl?: string;
  notFoundAt?: number;
  updatedAt: number;
}

export type WaAvatarCacheMap = Record<string, WaAvatarCacheEntry>;

const WA_AVATARS_STORAGE_KEY = 'ekonails_wa_avatars_v1';
const MAX_CACHED_WA_AVATARS = 250;

export function loadCachedWaAvatarsByPhone(): WaAvatarCacheMap {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(WA_AVATARS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: WaAvatarCacheMap = {};
    for (const [phoneKey, entry] of Object.entries(parsed as Record<string, unknown>)) {
      if (!/^\d{9}$/.test(phoneKey) || !entry || typeof entry !== 'object') continue;
      const obj = entry as Record<string, unknown>;
      const dataUrl = sanitizeAvatarDataUrl(
        typeof obj.dataUrl === 'string' ? obj.dataUrl : '',
        MAX_AVATAR_DATA_URL_LENGTH
      );
      const updatedAt =
        typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0;
      const notFoundAt =
        typeof obj.notFoundAt === 'number' && Number.isFinite(obj.notFoundAt)
          ? obj.notFoundAt
          : undefined;
      if (dataUrl || (notFoundAt && notFoundAt > 0)) {
        out[phoneKey] = {
          ...(dataUrl ? { dataUrl } : {}),
          ...(notFoundAt ? { notFoundAt } : {}),
          updatedAt: updatedAt || notFoundAt || Date.now(),
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveCachedWaAvatarsByPhone(map: WaAvatarCacheMap): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const entries = Object.entries(map)
      .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
      .slice(0, MAX_CACHED_WA_AVATARS);
    window.localStorage.setItem(WA_AVATARS_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota issues safely
  }
}

function normalizeEmailKey(email: string | undefined | null): string {
  return String(email ?? '').trim().toLowerCase();
}

export function makeWebsiteClientId(uid: string): string {
  const safeUid = String(uid || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '');
  return `web-user-${safeUid || 'unknown'}`;
}

/**
 * Merges live Firestore `customer_profiles` into the Admin Panel's `clients` directory
 * with automatic deduplication (by `customerUid` -> normalized last-9-digit phone -> email),
 * live reflection of profile edits (`customAvatar`, `phone`, `city`, `district`, `address`),
 * and cached WhatsApp avatar hydration.
 */
export function mergeCustomerProfilesIntoClients(
  baseClients: Client[],
  customerProfiles: CustomerProfile[],
  ownerId: string,
  waAvatarsByPhone: WaAvatarCacheMap = {},
  deletedKeys?: ReadonlySet<string> | null
): Client[] {
  const isDeleted = (candidate: {
    id?: string;
    customerUid?: string;
    phone?: string;
    email?: string;
  }): boolean => {
    if (!deletedKeys || deletedKeys.size === 0) return false;
    if (candidate.id && deletedKeys.has(candidate.id)) return true;
    if (candidate.customerUid) {
      if (deletedKeys.has(`uid:${candidate.customerUid}`)) return true;
      if (deletedKeys.has(makeWebsiteClientId(candidate.customerUid))) return true;
    }
    const pk = normalizePhoneKey(candidate.phone);
    if (pk && deletedKeys.has(`phone:${pk}`)) return true;
    const ek = normalizeEmailKey(candidate.email);
    if (ek && deletedKeys.has(`email:${ek}`)) return true;
    return false;
  };

  const result: Client[] = baseClients
    .filter((c) => !isDeleted(c))
    .map((c) => ({ ...c }));

  const byCustomerUid = new Map<string, number>();
  const byPhoneKey = new Map<string, number>();
  const byEmailKey = new Map<string, number>();

  const registerIndex = (client: Client, index: number) => {
    if (client.customerUid) {
      byCustomerUid.set(client.customerUid, index);
    }
    const phoneKey = normalizePhoneKey(client.phone);
    if (phoneKey && !byPhoneKey.has(phoneKey)) {
      byPhoneKey.set(phoneKey, index);
    }
    const emailKey = normalizeEmailKey(client.email);
    if (emailKey && !byEmailKey.has(emailKey)) {
      byEmailKey.set(emailKey, index);
    }
  };

  result.forEach(registerIndex);

  for (const profile of customerProfiles) {
    const uid = String(profile.uid || '').trim();
    if (!uid) continue;
    if (
      isDeleted({
        id: makeWebsiteClientId(uid),
        customerUid: uid,
        phone: profile.phone,
        email: profile.email,
      })
    ) {
      continue;
    }

    const phoneKey = normalizePhoneKey(profile.phone);
    const emailKey = normalizeEmailKey(profile.email);
    const profileCustomAvatar = sanitizeAvatarDataUrl(profile.customAvatar, 120000);
    const profileWhatsappAvatar = sanitizeAvatarDataUrl(
      profile.whatsappAvatar,
      MAX_AVATAR_DATA_URL_LENGTH
    );
    const profilePhotoUrl = sanitizeExternalPhotoUrl(profile.photoURL);

    let matchIdx: number | undefined = byCustomerUid.get(uid);
    if (matchIdx === undefined) {
      const syntheticId = makeWebsiteClientId(uid);
      const syntheticIdx = result.findIndex((c) => c.id === syntheticId);
      if (syntheticIdx >= 0) matchIdx = syntheticIdx;
    }
    if (matchIdx === undefined && phoneKey) {
      matchIdx = byPhoneKey.get(phoneKey);
    }
    if (matchIdx === undefined && emailKey) {
      matchIdx = byEmailKey.get(emailKey);
    }

    if (matchIdx !== undefined) {
      const existing = result[matchIdx];
      const toMs = (val: unknown): number => {
        if (typeof val === 'number' && Number.isFinite(val)) return val;
        if (typeof val === 'string' && val.trim()) return Date.parse(val) || 0;
        if (val && typeof val === 'object') {
          const ts = val as { toMillis?: () => number; seconds?: number };
          if (typeof ts.toMillis === 'function') {
            try {
              return ts.toMillis();
            } catch {
              return 0;
            }
          }
          if (typeof ts.seconds === 'number' && Number.isFinite(ts.seconds)) {
            return ts.seconds * 1000;
          }
        }
        return 0;
      };
      const profileUpdatedMs = toMs(profile.updatedAt);
      const clientUpdatedMs = toMs(existing.updatedAt);
      const lastSeenMs = typeof profile.lastSeenAt === 'number' ? profile.lastSeenAt : 0;
      const isPresenceOnlyBump =
        lastSeenMs > 0 && profileUpdatedMs > 0 && Math.abs(profileUpdatedMs - lastSeenMs) <= 15000;
      const profileIsNewer = !isPresenceOnlyBump && profileUpdatedMs > clientUpdatedMs;

      const nextPhone =
        profile.phone?.trim() && (profileIsNewer || !existing.phone?.trim())
          ? profile.phone.trim()
          : existing.phone;
      const nextCity =
        profile.city?.trim() && (profileIsNewer || !existing.city?.trim())
          ? profile.city.trim()
          : existing.city || 'თბილისი';
      const nextDistrict =
        profile.district?.trim() && (profileIsNewer || !existing.district?.trim())
          ? profile.district.trim()
          : existing.district;
      const nextStreet =
        profile.address?.trim() && (profileIsNewer || !existing.street?.trim())
          ? profile.address.trim()
          : existing.street;
      const nextNailNotes =
        profile.note?.trim() && !existing.nailNotes?.trim()
          ? profile.note.trim()
          : existing.nailNotes;

      const merged: Client = {
        ...existing,
        name:
          existing.name?.trim() && existing.name.trim() !== 'მომხმარებელი'
            ? existing.name
            : profile.name?.trim() || existing.name || 'მომხმარებელი',
        phone: nextPhone,
        city: nextCity,
        district: nextDistrict,
        street: nextStreet,
        nailNotes: nextNailNotes,
        email: emailKey || existing.email || '',
        customerUid: uid,
        source: 'website',
        registeredVia: profile.registeredVia || existing.registeredVia,
        customAvatar: profileCustomAvatar || existing.customAvatar || '',
        avatarDataUrl:
          sanitizeAvatarDataUrl(existing.avatarDataUrl, MAX_AVATAR_DATA_URL_LENGTH) ||
          profileWhatsappAvatar ||
          '',
        photoURL: profilePhotoUrl || existing.photoURL || '',
        isOnline: profile.isOnline,
        lastSeenAt: profile.lastSeenAt ?? existing.lastSeenAt ?? null,
      };

      result[matchIdx] = merged;
      registerIndex(merged, matchIdx);
    } else {
      const created: Client = {
        id: makeWebsiteClientId(uid),
        ownerId: ownerId || 'local',
        name: profile.name?.trim() || 'მომხმარებელი',
        phone: profile.phone?.trim() || '',
        city: profile.city?.trim() || 'თბილისი',
        district: profile.district?.trim() || '',
        street: profile.address?.trim() || '',
        apartment: '',
        accessNotes: '',
        nailNotes: profile.note?.trim() || '',
        lat: 41.7151,
        lng: 44.8271,
        status: 'active',
        lastVisitDate: '',
        email: emailKey,
        customerUid: uid,
        source: 'website',
        registeredVia: profile.registeredVia,
        customAvatar: profileCustomAvatar,
        ...(profileWhatsappAvatar ? { avatarDataUrl: profileWhatsappAvatar } : {}),
        photoURL: profilePhotoUrl,
        isOnline: profile.isOnline,
        lastSeenAt: profile.lastSeenAt ?? null,
        createdAt: profile.createdAt || new Date().toISOString(),
        updatedAt: profile.updatedAt || profile.createdAt || new Date().toISOString(),
      };
      const newIdx = result.push(created) - 1;
      registerIndex(created, newIdx);
    }
  }

  // Hydrate cached WhatsApp avatars by phone for every client (both manual & website)
  return result.map((client) => {
    const phoneKey = normalizePhoneKey(client.phone);
    if (!phoneKey) return client;
    const cached = waAvatarsByPhone[phoneKey];
    if (!cached) return client;

    const existingWa = sanitizeAvatarDataUrl(client.avatarDataUrl, MAX_AVATAR_DATA_URL_LENGTH);
    const cachedWa = sanitizeAvatarDataUrl(cached.dataUrl, MAX_AVATAR_DATA_URL_LENGTH);

    if (!existingWa && cachedWa) {
      return {
        ...client,
        avatarDataUrl: cachedWa,
        avatarUpdatedAt: Math.max(client.avatarUpdatedAt || 0, cached.updatedAt || 0) || Date.now(),
      };
    }

    if (!existingWa && !cachedWa && cached.notFoundAt && !client.avatarUpdatedAt) {
      return {
        ...client,
        avatarUpdatedAt: cached.notFoundAt,
      };
    }

    return client;
  });
}

/**
 * Builds avatar lookup maps by customerUid and normalized phone key following the strict
 * global priority: customAvatar > WhatsApp avatarDataUrl > legacy avatar128/64 > Google photoURL.
 */
export function buildCustomerAvatarLookupMaps(
  mergedClients: Client[],
  customerProfiles: CustomerProfile[],
  waAvatarsByPhone: WaAvatarCacheMap = {}
): {
  byUid: Record<string, string>;
  byPhone: Record<string, string>;
} {
  const byUid: Record<string, string> = {};
  const byPhone: Record<string, string> = {};

  // 1) Lowest priority baseline: Google photoURL from customer_profiles
  for (const profile of customerProfiles) {
    const photoUrl = sanitizeExternalPhotoUrl(profile.photoURL);
    if (photoUrl) {
      if (profile.uid) byUid[profile.uid] = photoUrl;
      const pKey = normalizePhoneKey(profile.phone);
      if (pKey) byPhone[pKey] = photoUrl;
    }
  }

  // 2) WhatsApp avatars from customer_profiles + cached by phone (overrides Google photoURL)
  for (const profile of customerProfiles) {
    const waUrl = sanitizeAvatarDataUrl(profile.whatsappAvatar, MAX_AVATAR_DATA_URL_LENGTH);
    if (waUrl) {
      if (profile.uid) byUid[profile.uid] = waUrl;
      const pKey = normalizePhoneKey(profile.phone);
      if (pKey) byPhone[pKey] = waUrl;
    }
  }
  for (const [phoneKey, entry] of Object.entries(waAvatarsByPhone)) {
    const waUrl = sanitizeAvatarDataUrl(entry.dataUrl, MAX_AVATAR_DATA_URL_LENGTH);
    if (waUrl) {
      byPhone[phoneKey] = waUrl;
    }
  }

  // 3) Merged clients (already respect customAvatar > avatarDataUrl > avatar128/64 > photoURL)
  for (const client of mergedClients) {
    const src = getClientAvatarSrc(client, 128);
    if (!src) continue;
    if (client.customerUid) {
      byUid[client.customerUid] = src;
    }
    const pKey = normalizePhoneKey(client.phone);
    if (pKey) {
      byPhone[pKey] = src;
    }
  }

  // 4) Highest priority: explicitly uploaded customAvatar on customer_profiles always wins
  for (const profile of customerProfiles) {
    const custom = sanitizeAvatarDataUrl(profile.customAvatar, 120000);
    if (custom) {
      if (profile.uid) byUid[profile.uid] = custom;
      const pKey = normalizePhoneKey(profile.phone);
      if (pKey) byPhone[pKey] = custom;
    }
  }

  return { byUid, byPhone };
}
