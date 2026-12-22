import { Appointment, Client } from '../types';

/**
 * Strips all non-digit characters and returns the last 9 digits (Georgian mobile format, e.g. 599123456).
 * Returns an empty string if fewer than 9 digits exist so empty/partial numbers never falsely collide.
 */
export function normalizePhoneKey(phone: string | null | undefined): string {
  if (!phone) return '';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 9) return '';
  return digits.slice(-9);
}

/**
 * Compares two phone numbers using normalized last-9-digits matching.
 */
export function phonesMatch(
  phoneA: string | null | undefined,
  phoneB: string | null | undefined
): boolean {
  const keyA = normalizePhoneKey(phoneA);
  if (!keyA) return false;
  return keyA === normalizePhoneKey(phoneB);
}

/**
 * Finds an existing client in the directory whose normalized phone matches the given phone.
 */
export function findClientByPhone(
  clients: Client[],
  phone: string | null | undefined,
  excludeClientId?: string
): Client | null {
  const key = normalizePhoneKey(phone);
  if (!key) return null;
  return (
    clients.find(
      (c) => (!excludeClientId || c.id !== excludeClientId) && normalizePhoneKey(c.phone) === key
    ) || null
  );
}

/**
 * Returns all currently scheduled (active) appointments belonging to a matched client
 * (linked either by clientId or by matching normalized phone), sorted chronologically.
 */
export function getClientScheduledAppointments(
  appointments: Appointment[],
  client: Client,
  excludeAppointmentId?: string
): Appointment[] {
  const clientPhoneKey = normalizePhoneKey(client.phone);
  return appointments
    .filter((apt) => {
      if (apt.status !== 'scheduled') return false;
      if (excludeAppointmentId && apt.id === excludeAppointmentId) return false;
      if (apt.clientId && apt.clientId === client.id) return true;
      if (clientPhoneKey && normalizePhoneKey(apt.clientPhone) === clientPhoneKey) return true;
      return false;
    })
    .sort((a, b) => {
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      return a.startMinutes - b.startMinutes;
    });
}

export interface DuplicateBookingMatch {
  existingClient: Client;
  existingScheduledAppointments: Appointment[];
}

/**
 * Determines whether saving a booking should trigger the duplicate-phone warning modal.
 * - During edit (`isEdit = true`): ignores the client/appointment being edited; only warns if phone collides with another client.
 * - During new booking (`isEdit = false`): warns whenever the phone matches an existing client who either:
 *   (a) is being created as a "new client" (prevents duplicate client cards), OR
 *   (b) already has scheduled appointment(s), OR
 *   (c) is currently waitlisted.
 */
export function detectDuplicateForBooking(params: {
  phone: string;
  isEdit: boolean;
  isCreatingNewClient: boolean;
  editingAppointmentId?: string | null;
  editingClientId?: string | null;
  clients: Client[];
  appointments: Appointment[];
}): DuplicateBookingMatch | null {
  const {
    phone,
    isEdit,
    isCreatingNewClient,
    editingAppointmentId,
    editingClientId,
    clients,
    appointments,
  } = params;

  const matchedClient = findClientByPhone(
    clients,
    phone,
    isEdit && editingClientId ? editingClientId : undefined
  );
  if (!matchedClient) return null;

  const existingScheduledAppointments = getClientScheduledAppointments(
    appointments,
    matchedClient,
    editingAppointmentId || undefined
  );

  if (isEdit) {
    // Only collide on edit if the phone matches a DIFFERENT existing client
    return {
      existingClient: matchedClient,
      existingScheduledAppointments,
    };
  }

  if (
    isCreatingNewClient ||
    existingScheduledAppointments.length > 0 ||
    matchedClient.status === 'waitlist'
  ) {
    return {
      existingClient: matchedClient,
      existingScheduledAppointments,
    };
  }

  return null;
}

/**
 * Merges incoming client details into an existing client profile without duplicating the client record.
 */
export function mergeClientWithIncoming(
  existing: Client,
  incoming: Partial<Client>
): Client {
  const incomingPhone = incoming.phone?.trim() || '';
  const keptPhone =
    incomingPhone &&
    (!phonesMatch(existing.phone, incomingPhone) || incomingPhone.length > existing.phone.length)
      ? incomingPhone
      : existing.phone;

  return {
    ...existing,
    name: incoming.name?.trim() || existing.name,
    phone: keptPhone,
    city: incoming.city?.trim() || existing.city,
    district: incoming.district !== undefined && incoming.district.trim() !== '' ? incoming.district.trim() : existing.district,
    street: incoming.street !== undefined && incoming.street.trim() !== '' ? incoming.street.trim() : existing.street,
    apartment: incoming.apartment !== undefined && incoming.apartment.trim() !== '' ? incoming.apartment.trim() : existing.apartment,
    accessNotes: incoming.accessNotes !== undefined && incoming.accessNotes.trim() !== '' ? incoming.accessNotes.trim() : existing.accessNotes,
    nailNotes: incoming.nailNotes !== undefined && incoming.nailNotes.trim() !== '' ? incoming.nailNotes.trim() : existing.nailNotes,
    lat: typeof incoming.lat === 'number' && !Number.isNaN(incoming.lat) ? incoming.lat : existing.lat,
    lng: typeof incoming.lng === 'number' && !Number.isNaN(incoming.lng) ? incoming.lng : existing.lng,
    status: incoming.status || existing.status,
    avatar64: incoming.avatar64 !== undefined ? incoming.avatar64 : existing.avatar64,
    avatar128: incoming.avatar128 !== undefined ? incoming.avatar128 : existing.avatar128,
    avatarDataUrl:
      incoming.avatarDataUrl !== undefined ? incoming.avatarDataUrl : existing.avatarDataUrl,
    avatarUpdatedAt:
      incoming.avatarUpdatedAt !== undefined ? incoming.avatarUpdatedAt : existing.avatarUpdatedAt,
    email: incoming.email !== undefined && incoming.email.trim() !== '' ? incoming.email.trim() : existing.email,
    customerUid: incoming.customerUid || existing.customerUid,
    source: incoming.source || existing.source,
    registeredVia: incoming.registeredVia || existing.registeredVia,
    customAvatar:
      incoming.customAvatar !== undefined ? incoming.customAvatar : existing.customAvatar,
    photoURL: incoming.photoURL !== undefined ? incoming.photoURL : existing.photoURL,
  };
}
