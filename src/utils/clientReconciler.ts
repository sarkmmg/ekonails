import { Appointment, Client } from '../types';
import { getLocalIsoDate } from '../data/sampleData';
import { normalizePhoneKey } from './phoneMatch';

export const FIX_VIKA_MIGRATION_FLAG = 'ekonails_fix_vika_v1';

const TBILISI_DEFAULT_LAT = 41.7151;
const TBILISI_DEFAULT_LNG = 44.8271;

export function normalizeClientNameKey(name: string): string {
  return (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function isVitaName(name: string): boolean {
  const norm = normalizeClientNameKey(name);
  return norm === 'ვიტა' || norm.startsWith('ვიტა ') || norm.startsWith('ვიტა(');
}

export function replaceVitaWithVikaName(name: string): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return trimmed;
  if (trimmed === 'ვიტა') return 'ვიკა';
  if (/^ვიტა(?=[\s(])/.test(trimmed)) {
    return trimmed.replace(/^ვიტა/, 'ვიკა');
  }
  return trimmed;
}

function stableHash(input: string): string {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36);
}

function scoreClientRichness(client: Client): number {
  let score = 0;
  if (client.id === 'cli-vika') score += 50;
  if (client.name.trim() === 'ვიკა') score += 20;
  if (client.phone.trim()) score += 15;
  if (client.avatarDataUrl || client.avatar128 || client.avatar64) score += 12;
  if (client.district.trim()) score += 6;
  if (client.street.trim()) score += 6;
  if (client.nailNotes.trim()) score += 5;
  if (client.accessNotes.trim()) score += 4;
  if (client.regularServiceIds && client.regularServiceIds.length > 0) score += 4;
  return score;
}

function mergeTwoVikaClients(primary: Client, secondary: Client): Client {
  const latestVisit =
    primary.lastVisitDate && secondary.lastVisitDate
      ? primary.lastVisitDate >= secondary.lastVisitDate
        ? primary.lastVisitDate
        : secondary.lastVisitDate
      : primary.lastVisitDate || secondary.lastVisitDate;

  const avatarUpdatedAt = Math.max(primary.avatarUpdatedAt || 0, secondary.avatarUpdatedAt || 0);

  return {
    ...secondary,
    ...primary,
    id: primary.id,
    name: 'ვიკა',
    phone: primary.phone.trim() || secondary.phone.trim(),
    city: primary.city.trim() || secondary.city.trim() || 'თბილისი',
    district: primary.district.trim() || secondary.district.trim(),
    street: primary.street.trim() || secondary.street.trim(),
    apartment: primary.apartment.trim() || secondary.apartment.trim(),
    accessNotes: primary.accessNotes.trim() || secondary.accessNotes.trim(),
    nailNotes: primary.nailNotes.trim() || secondary.nailNotes.trim(),
    avatarDataUrl: primary.avatarDataUrl || secondary.avatarDataUrl,
    avatar64: primary.avatar64 || secondary.avatar64,
    avatar128: primary.avatar128 || secondary.avatar128,
    avatarUpdatedAt: avatarUpdatedAt > 0 ? avatarUpdatedAt : undefined,
    regularServiceIds:
      primary.regularServiceIds && primary.regularServiceIds.length > 0
        ? primary.regularServiceIds
        : secondary.regularServiceIds,
    lastVisitDate: latestVisit,
    status:
      primary.status === 'scheduled' || secondary.status === 'scheduled'
        ? 'scheduled'
        : primary.status || secondary.status,
  };
}

export interface VitaToVikaMigrationResult {
  clients: Client[];
  appointments: Appointment[];
  changed: boolean;
  removedClientIds: string[];
  updatedClients: Client[];
  updatedAppointments: Appointment[];
}

/**
 * Replaces every exact "ვიტა" client/booking with "ვიკა", merges duplicate
 * "ვიტა"/"ვიკა" client records into a single canonical client, and repoints
 * all affected appointments to that single client ID.
 * Leaves unrelated names such as "თამო (ვიკასი)" untouched.
 */
export function migrateVitaToVika(
  clients: Client[],
  appointments: Appointment[]
): VitaToVikaMigrationResult {
  let changed = false;
  const removedClientIds: string[] = [];
  const updatedClientsMap = new Map<string, Client>();
  const updatedAppointmentsMap = new Map<string, Appointment>();

  // Find all exact ვიტა or ვიკა clients (or legacy id cli-vita)
  const vikaCandidates = clients.filter(
    (c) =>
      c.id === 'cli-vita' ||
      normalizeClientNameKey(c.name) === 'ვიტა' ||
      normalizeClientNameKey(c.name) === 'ვიკა'
  );

  let canonicalVika: Client | null = null;
  const mergedCandidateIds = new Set<string>();

  if (vikaCandidates.length > 0) {
    const sorted = [...vikaCandidates].sort((a, b) => scoreClientRichness(b) - scoreClientRichness(a));
    // Prefer cli-vika if present; if only cli-vita exists, migrate its id to cli-vika cleanly or keep canonical id
    const base = sorted[0];
    let merged: Client = {
      ...base,
      id: base.id === 'cli-vita' ? 'cli-vika' : base.id,
      name: 'ვიკა',
    };

    for (let i = 1; i < sorted.length; i += 1) {
      merged = mergeTwoVikaClients(merged, sorted[i]);
    }

    for (const cand of vikaCandidates) {
      mergedCandidateIds.add(cand.id);
      if (cand.id !== merged.id) {
        removedClientIds.push(cand.id);
        changed = true;
      }
      if (cand.name !== merged.name || cand.id !== merged.id) {
        changed = true;
      }
    }

    canonicalVika = merged;
    if (changed || vikaCandidates.length > 1 || base.name !== 'ვიკა' || base.id === 'cli-vita') {
      updatedClientsMap.set(merged.id, merged);
      changed = true;
    }
  }

  // Rebuild client list preserving original order and all other clients
  const nextClients: Client[] = [];
  let insertedCanonical = false;

  for (const client of clients) {
    if (mergedCandidateIds.has(client.id)) {
      if (!insertedCanonical && canonicalVika) {
        nextClients.push(canonicalVika);
        insertedCanonical = true;
      }
      continue;
    }

    if (isVitaName(client.name)) {
      const renamed: Client = { ...client, name: replaceVitaWithVikaName(client.name) };
      nextClients.push(renamed);
      updatedClientsMap.set(renamed.id, renamed);
      changed = true;
      continue;
    }

    nextClients.push(client);
  }

  // Update appointments
  const nextAppointments = appointments.map((apt) => {
    const matchesMergedId =
      apt.clientId === 'cli-vita' ||
      (apt.clientId !== '' && mergedCandidateIds.has(apt.clientId));
    const isExactVita = normalizeClientNameKey(apt.clientName) === 'ვიტა';
    const isPrefixedVita = isVitaName(apt.clientName);

    if (matchesMergedId || isExactVita) {
      const nextClientId = canonicalVika
        ? canonicalVika.id
        : apt.clientId === 'cli-vita'
          ? 'cli-vika'
          : apt.clientId;
      const nextClientName =
        isExactVita || normalizeClientNameKey(apt.clientName) === 'ვიკა' || !apt.clientName.trim()
          ? 'ვიკა'
          : replaceVitaWithVikaName(apt.clientName);

      if (apt.clientId !== nextClientId || apt.clientName !== nextClientName) {
        const updated: Appointment = {
          ...apt,
          clientId: nextClientId,
          clientName: nextClientName,
        };
        updatedAppointmentsMap.set(updated.id, updated);
        changed = true;
        return updated;
      }
      return apt;
    }

    if (isPrefixedVita) {
      const nextClientName = replaceVitaWithVikaName(apt.clientName);
      if (nextClientName !== apt.clientName) {
        const updated: Appointment = { ...apt, clientName: nextClientName };
        updatedAppointmentsMap.set(updated.id, updated);
        changed = true;
        return updated;
      }
    }

    return apt;
  });

  return {
    clients: nextClients,
    appointments: nextAppointments,
    changed,
    removedClientIds,
    updatedClients: Array.from(updatedClientsMap.values()),
    updatedAppointments: Array.from(updatedAppointmentsMap.values()),
  };
}

export interface ReconcileClientsResult {
  clients: Client[];
  appointments: Appointment[];
  addedClients: Client[];
  updatedClients: Client[];
  updatedAppointments: Appointment[];
  changed: boolean;
}

/**
 * Builds canonical tombstone keys for a deleted client so neither appointments
 * auto-reconciliation nor live customer_profiles listeners resurrect them.
 */
export function buildClientDeletionKeys(client: {
  id?: string;
  customerUid?: string;
  phone?: string;
  name?: string;
  email?: string;
}): string[] {
  const keys = new Set<string>();
  const cleanId = (client.id || '').trim();
  if (cleanId) keys.add(cleanId);

  const cleanUid = (client.customerUid || '').trim();
  if (cleanUid) {
    keys.add(`uid:${cleanUid}`);
    keys.add(`web-user-${cleanUid.replace(/[^a-zA-Z0-9_-]/g, '')}`);
  } else if (cleanId.startsWith('web-user-')) {
    const derivedUid = cleanId.slice('web-user-'.length).trim();
    if (derivedUid) keys.add(`uid:${derivedUid}`);
  }

  const phoneKey = normalizePhoneKey(client.phone);
  if (phoneKey) keys.add(`phone:${phoneKey}`);

  const cleanEmail = (client.email || '').trim().toLowerCase();
  if (cleanEmail) keys.add(`email:${cleanEmail}`);

  // Only emit a name-only tombstone when no unique identifier (uid, phone, email) exists,
  // preventing deletion of one user (e.g. "ნინო") from hiding other distinct users with the same name.
  if (!cleanUid && !phoneKey && !cleanEmail) {
    const nameKey = normalizeClientNameKey(client.name || '');
    if (nameKey) keys.add(`name:${nameKey}`);
  }

  return Array.from(keys);
}

export function isClientDeletedByKeys(
  candidate: {
    id?: string;
    customerUid?: string;
    phone?: string;
    name?: string;
    email?: string;
  },
  deletedKeys?: ReadonlySet<string> | null
): boolean {
  if (!deletedKeys || deletedKeys.size === 0) return false;
  const cleanId = (candidate.id || '').trim();
  if (cleanId && deletedKeys.has(cleanId)) return true;

  const cleanUid = (candidate.customerUid || '').trim();
  if (cleanUid) {
    if (deletedKeys.has(`uid:${cleanUid}`)) return true;
    if (deletedKeys.has(`web-user-${cleanUid.replace(/[^a-zA-Z0-9_-]/g, '')}`)) return true;
  } else if (cleanId.startsWith('web-user-')) {
    const derivedUid = cleanId.slice('web-user-'.length).trim();
    if (derivedUid && deletedKeys.has(`uid:${derivedUid}`)) return true;
  }

  const phoneKey = normalizePhoneKey(candidate.phone);
  if (phoneKey && deletedKeys.has(`phone:${phoneKey}`)) return true;

  const cleanEmail = (candidate.email || '').trim().toLowerCase();
  if (cleanEmail && deletedKeys.has(`email:${cleanEmail}`)) return true;

  // Never hide a user who has a distinct uid/phone/email solely because of a legacy `name:` tombstone
  if (!cleanUid && !phoneKey && !cleanEmail) {
    const nameKey = normalizeClientNameKey(candidate.name || '');
    if (nameKey && deletedKeys.has(`name:${nameKey}`)) return true;
  }

  return false;
}

/**
 * Automatic Booking-to-Client Reconciler.
 * Ensures every unique user referenced by appointments exists as a Client
 * in the directory (with accurate lastVisitDate, district, street, phone, status)
 * while preserving 100% of existing & manually added users, never merging distinct
 * people with different phone numbers, and never resurrecting deleted users.
 */
export function reconcileClientsFromAppointments(
  clients: Client[],
  appointments: Appointment[],
  ownerId = 'local-user',
  todayIso = getLocalIsoDate(0),
  deletedKeys?: ReadonlySet<string> | null
): ReconcileClientsResult {
  const nextClients: Client[] = clients.map((c) => ({ ...c }));
  const byId = new Map<string, Client>();
  const byPhone = new Map<string, Client>();
  const byName = new Map<string, Client[]>();

  const registerClient = (client: Client) => {
    byId.set(client.id, client);
    const phoneKey = normalizePhoneKey(client.phone);
    if (phoneKey && !byPhone.has(phoneKey)) {
      byPhone.set(phoneKey, client);
    }
    const nameKey = normalizeClientNameKey(client.name);
    if (nameKey) {
      const list = byName.get(nameKey) || [];
      if (!list.some((existing) => existing.id === client.id)) {
        list.push(client);
        byName.set(nameKey, list);
      }
    }
  };

  for (const client of nextClients) {
    registerClient(client);
  }

  const addedClientIds = new Set<string>();
  const updatedClientIds = new Set<string>();
  const updatedAppointmentsMap = new Map<string, Appointment>();
  let changed = false;

  // Group non-cancelled appointments by resolved user so we compute accurate metadata
  const resolvedAppointments = appointments.map((apt) => {
    if (apt.status === 'cancelled') return apt;

    const trimmedName = (apt.clientName || '').trim();
    const nameKey = normalizeClientNameKey(trimmedName);
    const phoneKey = normalizePhoneKey(apt.clientPhone);

    let matched: Client | undefined =
      (apt.clientId ? byId.get(apt.clientId) : undefined) ||
      (phoneKey ? byPhone.get(phoneKey) : undefined);

    if (!matched && nameKey) {
      const sameNameCandidates = byName.get(nameKey) || [];
      if (phoneKey) {
        // Only link by name when the existing record has no phone yet (never merge two different phone numbers)
        matched = sameNameCandidates.find((c) => !normalizePhoneKey(c.phone));
      } else if (sameNameCandidates.length === 1) {
        // Unambiguous single record when appointment has no phone
        matched = sameNameCandidates[0];
      }
    }

    const explicitlyDeleted =
      !matched &&
      isClientDeletedByKeys(
        {
          id: apt.clientId,
          phone: apt.clientPhone,
          name: trimmedName,
        },
        deletedKeys
      );

    if (!matched && trimmedName && !explicitlyDeleted) {
      const hashSeed = phoneKey ? `${nameKey}|${phoneKey}` : nameKey;
      const preferredId =
        apt.clientId && apt.clientId.trim() && !byId.has(apt.clientId.trim())
          ? apt.clientId.trim()
          : `cli-sync-${stableHash(hashSeed)}`;

      let candidateId = preferredId;
      let suffix = 1;
      while (byId.has(candidateId)) {
        candidateId = `${preferredId}-${suffix}`;
        suffix += 1;
      }

      const isPastOrCompleted = apt.status === 'completed' || apt.date < todayIso;
      const isUpcoming = apt.status === 'scheduled' && apt.date >= todayIso;

      const created: Client = {
        id: candidateId,
        ownerId: apt.ownerId || ownerId,
        name: trimmedName,
        phone: (apt.clientPhone || '').trim(),
        city: (apt.city || '').trim() || 'თბილისი',
        district: (apt.district || '').trim(),
        street: (apt.street || '').trim(),
        apartment: (apt.apartment || '').trim(),
        accessNotes: (apt.accessNotes || '').trim(),
        nailNotes: '',
        lat: Number.isFinite(apt.lat) && apt.lat !== 0 ? apt.lat : TBILISI_DEFAULT_LAT,
        lng: Number.isFinite(apt.lng) && apt.lng !== 0 ? apt.lng : TBILISI_DEFAULT_LNG,
        status: isUpcoming ? 'scheduled' : 'active',
        lastVisitDate: isPastOrCompleted ? apt.date : '',
      };

      nextClients.push(created);
      registerClient(created);
      addedClientIds.add(created.id);
      matched = created;
      changed = true;
    }

    if (matched) {
      let clientMutated = false;

      // Fill missing contact/address fields without overwriting existing user values
      if (!matched.phone.trim() && apt.clientPhone?.trim()) {
        matched.phone = apt.clientPhone.trim();
        const pk = normalizePhoneKey(matched.phone);
        if (pk && !byPhone.has(pk)) byPhone.set(pk, matched);
        clientMutated = true;
      }
      if (!matched.city.trim() && apt.city?.trim()) {
        matched.city = apt.city.trim();
        clientMutated = true;
      }
      if (!matched.district.trim() && apt.district?.trim()) {
        matched.district = apt.district.trim();
        clientMutated = true;
      }
      if (!matched.street.trim() && apt.street?.trim()) {
        matched.street = apt.street.trim();
        clientMutated = true;
      }
      if (!matched.apartment.trim() && apt.apartment?.trim()) {
        matched.apartment = apt.apartment.trim();
        clientMutated = true;
      }
      if (!matched.accessNotes.trim() && apt.accessNotes?.trim()) {
        matched.accessNotes = apt.accessNotes.trim();
        clientMutated = true;
      }

      const isPastOrCompleted = apt.status === 'completed' || apt.date < todayIso;
      if (isPastOrCompleted && (!matched.lastVisitDate || apt.date > matched.lastVisitDate)) {
        matched.lastVisitDate = apt.date;
        clientMutated = true;
      }

      const isUpcoming = apt.status === 'scheduled' && apt.date >= todayIso;
      if (isUpcoming && matched.status === 'active') {
        matched.status = 'scheduled';
        clientMutated = true;
      }

      if (clientMutated && !addedClientIds.has(matched.id)) {
        updatedClientIds.add(matched.id);
        changed = true;
      }

      if (apt.clientId !== matched.id) {
        const repaired: Appointment = {
          ...apt,
          clientId: matched.id,
        };
        updatedAppointmentsMap.set(repaired.id, repaired);
        changed = true;
        return repaired;
      }
    }

    return apt;
  });

  const addedClients = nextClients.filter((c) => addedClientIds.has(c.id));
  const updatedClients = nextClients.filter((c) => updatedClientIds.has(c.id));

  return {
    clients: nextClients,
    appointments: resolvedAppointments,
    addedClients,
    updatedClients,
    updatedAppointments: Array.from(updatedAppointmentsMap.values()),
    changed,
  };
}
