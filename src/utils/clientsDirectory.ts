import { Appointment, Client, UserSettings } from '../types';
import { normalizePhoneKey } from './phoneMatch';
import { isCustomerOnline } from './presence';
import { getClientRenewalStatus } from './smartScheduling';

export type ClientDirectoryStatus = 'due' | 'active' | 'new';
export type ClientStatusFilter = 'all' | 'online' | ClientDirectoryStatus;
export type ClientSortKey = 'name' | 'lastVisit' | 'visitCount';
export type ClientViewMode = 'cards' | 'list' | 'table' | 'districts';

export interface EnrichedDirectoryClient {
  client: Client;
  visitCount: number;
  completedVisitCount: number;
  effectiveLastVisitDate: string;
  daysSinceLastVisit: number | null;
  directoryStatus: ClientDirectoryStatus;
  statusLabelKa: string;
  isOverdue: boolean;
  isOnline: boolean;
  districtLabel: string;
  fullAddress: string;
  appointments: Appointment[];
}

export interface DirectoryFilterOptions {
  search: string;
  district: string; // '' means all
  status: ClientStatusFilter;
  sortBy: ClientSortKey;
}

export const DIRECTORY_STATUS_LABELS: Record<ClientDirectoryStatus, string> = {
  due: 'დრო მოუწია',
  active: 'აქტიური',
  new: 'ახალი',
};

function compareAppointmentsNewestFirst(a: Appointment, b: Appointment): number {
  const byDate = b.date.localeCompare(a.date);
  if (byDate !== 0) return byDate;
  return b.startMinutes - a.startMinutes;
}

export function getClientDistrictFilterKey(client: Pick<Client, 'city' | 'district'>): string {
  return client.district.trim() || client.city.trim();
}

export function formatClientAddressLine(
  client: Pick<Client, 'city' | 'district' | 'street' | 'apartment'>
): string {
  const parts = [
    client.city?.trim(),
    client.district?.trim(),
    client.street?.trim(),
    client.apartment?.trim(),
  ].filter(Boolean);
  return parts.join(', ');
}

export function formatClientShortLocation(
  client: Pick<Client, 'city' | 'district' | 'street'>
): string {
  const area = client.district?.trim() || client.city?.trim() || '';
  const street = client.street?.trim() || '';
  if (area && street) return `${area} · ${street}`;
  return area || street || 'მისამართი არ არის';
}

export function enrichDirectoryClients(
  clients: Client[],
  appointments: Appointment[],
  settings: Pick<UserSettings, 'recurringMinDays' | 'recurringMaxDays'>,
  todayIso: string,
  nowMs: number = Date.now()
): EnrichedDirectoryClient[] {
  const nonCancelled = appointments.filter((a) => a.status !== 'cancelled');

  // Index appointments by clientId, normalized phone, and normalized name for O(N + M) enrichment
  const knownClientIds = new Set(clients.map((c) => c.id));
  const byClientId = new Map<string, Appointment[]>();
  const byPhoneKey = new Map<string, Appointment[]>();
  const byNameKey = new Map<string, Appointment[]>();

  for (const apt of nonCancelled) {
    if (apt.clientId) {
      const list = byClientId.get(apt.clientId);
      if (list) list.push(apt);
      else byClientId.set(apt.clientId, [apt]);
    }
    const phoneKey = normalizePhoneKey(apt.clientPhone);
    if (phoneKey) {
      const list = byPhoneKey.get(phoneKey);
      if (list) list.push(apt);
      else byPhoneKey.set(phoneKey, [apt]);
    }
    const nameKey = (apt.clientName || '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (nameKey) {
      const list = byNameKey.get(nameKey);
      if (list) list.push(apt);
      else byNameKey.set(nameKey, [apt]);
    }
  }

  return clients.map((client) => {
    const matchedMap = new Map<string, Appointment>();
    const idMatches = byClientId.get(client.id) || [];
    for (const apt of idMatches) {
      matchedMap.set(apt.id, apt);
    }

    const phoneKey = normalizePhoneKey(client.phone);
    if (phoneKey) {
      const phoneMatches = byPhoneKey.get(phoneKey) || [];
      for (const apt of phoneMatches) {
        if (!apt.clientId || apt.clientId === client.id || !knownClientIds.has(apt.clientId)) {
          matchedMap.set(apt.id, apt);
        }
      }
    }

    const nameKey = (client.name || '').trim().replace(/\s+/g, ' ').toLowerCase();
    if (nameKey) {
      const nameMatches = byNameKey.get(nameKey) || [];
      for (const apt of nameMatches) {
        if (!apt.clientId || apt.clientId === client.id || !knownClientIds.has(apt.clientId)) {
          matchedMap.set(apt.id, apt);
        }
      }
    }

    const clientAppointments = Array.from(matchedMap.values()).sort(compareAppointmentsNewestFirst);
    const visitCount = clientAppointments.length;
    const completedVisitCount = clientAppointments.filter((a) => a.status === 'completed').length;

    let effectiveLastVisitDate = (client.lastVisitDate || '').trim();
    for (const apt of clientAppointments) {
      if (apt.status === 'completed' || apt.date <= todayIso) {
        if (!effectiveLastVisitDate || apt.date > effectiveLastVisitDate) {
          effectiveLastVisitDate = apt.date;
        }
      }
    }

    const renewal = getClientRenewalStatus(
      {
        lastVisitDate: effectiveLastVisitDate,
        recurringMode: client.recurringMode,
        customIntervalDays: client.customIntervalDays,
      },
      settings,
      todayIso
    );

    let directoryStatus: ClientDirectoryStatus;
    if (renewal.isDueNow || renewal.isOverdue) {
      directoryStatus = 'due';
    } else if (visitCount === 0 && !effectiveLastVisitDate) {
      directoryStatus = 'new';
    } else {
      directoryStatus = 'active';
    }

    return {
      client,
      visitCount,
      completedVisitCount,
      effectiveLastVisitDate,
      daysSinceLastVisit: renewal.daysSinceLastVisit,
      directoryStatus,
      statusLabelKa: DIRECTORY_STATUS_LABELS[directoryStatus],
      isOverdue: renewal.isOverdue,
      isOnline: isCustomerOnline(client, nowMs),
      districtLabel: getClientDistrictFilterKey(client),
      fullAddress: formatClientAddressLine(client),
      appointments: clientAppointments,
    };
  });
}

export function getAvailableDistrictOptions(clients: Client[]): string[] {
  const unique = new Set<string>();
  for (const client of clients) {
    const key = getClientDistrictFilterKey(client);
    if (key) unique.add(key);
  }
  return Array.from(unique).sort((a, b) => a.localeCompare(b, 'ka'));
}

export function computeDirectoryStatusCounts(
  items: EnrichedDirectoryClient[]
): Record<ClientStatusFilter, number> {
  const counts: Record<ClientStatusFilter, number> = {
    all: items.length,
    online: 0,
    due: 0,
    active: 0,
    new: 0,
  };
  for (const item of items) {
    counts[item.directoryStatus] += 1;
    if (item.isOnline) counts.online += 1;
  }
  return counts;
}

export function filterAndSortDirectoryClients(
  items: EnrichedDirectoryClient[],
  options: DirectoryFilterOptions
): EnrichedDirectoryClient[] {
  const query = options.search.trim().toLowerCase();
  const queryDigits = query.replace(/\D/g, '');
  const districtFilter = options.district.trim().toLowerCase();

  const filtered = items.filter((item) => {
    if (options.status === 'online') {
      if (!item.isOnline) return false;
    } else if (options.status !== 'all' && item.directoryStatus !== options.status) {
      return false;
    }

    if (districtFilter) {
      const districtNorm = item.districtLabel.toLowerCase();
      const cityNorm = (item.client.city || '').trim().toLowerCase();
      if (districtNorm !== districtFilter && cityNorm !== districtFilter) {
        return false;
      }
    }

    if (!query) return true;

    const { client } = item;
    const haystack = [
      client.name,
      client.phone,
      client.email || '',
      client.city,
      client.district,
      client.street,
      client.apartment,
      client.accessNotes,
      client.nailNotes,
    ]
      .join(' ')
      .toLowerCase();

    if (haystack.includes(query)) return true;

    if (queryDigits.length >= 3) {
      const phoneDigits = client.phone.replace(/\D/g, '');
      if (phoneDigits.includes(queryDigits)) return true;
    }

    return false;
  });

  return [...filtered].sort((a, b) => {
    if (options.sortBy === 'lastVisit') {
      const dateA = a.effectiveLastVisitDate || '';
      const dateB = b.effectiveLastVisitDate || '';
      if (dateA !== dateB) {
        if (!dateA) return 1;
        if (!dateB) return -1;
        return dateB.localeCompare(dateA);
      }
      return a.client.name.localeCompare(b.client.name, 'ka');
    }

    if (options.sortBy === 'visitCount') {
      if (b.visitCount !== a.visitCount) {
        return b.visitCount - a.visitCount;
      }
      const dateA = a.effectiveLastVisitDate || '';
      const dateB = b.effectiveLastVisitDate || '';
      if (dateA !== dateB) {
        if (!dateA) return 1;
        if (!dateB) return -1;
        return dateB.localeCompare(dateA);
      }
      return a.client.name.localeCompare(b.client.name, 'ka');
    }

    return a.client.name.localeCompare(b.client.name, 'ka');
  });
}
