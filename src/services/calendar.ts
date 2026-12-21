import { Appointment } from '../types';
import { getCalendarAccessToken } from './firebase';
import { minutesToTime } from '../utils/scheduling';

const CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';

function buildEventPayload(apt: Appointment, autoReminders: boolean) {
  const startTime = minutesToTime(apt.startMinutes);
  const endTime = minutesToTime(apt.startMinutes + apt.totalDurationMinutes);
  const addressParts = [apt.city, apt.district, apt.street, apt.apartment].filter(Boolean);
  const location = addressParts.join(', ');

  const descriptionLines = [
    `მომხმარებელი: ${apt.clientName}`,
    apt.clientPhone ? `ტელეფონი: ${apt.clientPhone}` : '',
    `სერვისები: ${apt.serviceNames.join(', ')}`,
    `ფასი: ${apt.price} ₾`,
    apt.accessNotes ? `შესასვლელი: ${apt.accessNotes}` : '',
    apt.notes ? `შენიშვნა: ${apt.notes}` : '',
  ].filter(Boolean);

  return {
    summary: `EkoNails • ${apt.clientName} (${apt.serviceNames[0] || 'ვიზიტი'})`,
    location,
    description: descriptionLines.join('\n'),
    start: {
      dateTime: `${apt.date}T${startTime}:00+04:00`,
      timeZone: 'Asia/Tbilisi',
    },
    end: {
      dateTime: `${apt.date}T${endTime}:00+04:00`,
      timeZone: 'Asia/Tbilisi',
    },
    reminders: autoReminders
      ? {
          useDefault: false,
          overrides: [{ method: 'popup', minutes: 30 }],
        }
      : { useDefault: true },
  };
}

export async function createCalendarEvent(
  apt: Appointment,
  autoReminders: boolean
): Promise<string | null> {
  const token = getCalendarAccessToken();
  if (!token) return null;

  const res = await fetch(CALENDAR_API_BASE, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(buildEventPayload(apt, autoReminders)),
  });

  if (!res.ok) {
    throw new Error(`Calendar create failed (${res.status})`);
  }

  const created = (await res.json()) as { id?: string };
  return created.id || null;
}

export async function updateCalendarEvent(
  apt: Appointment,
  autoReminders: boolean
): Promise<string | null> {
  const token = getCalendarAccessToken();
  if (!token) return null;

  if (!apt.calendarEventId) {
    return createCalendarEvent(apt, autoReminders);
  }

  const res = await fetch(`${CALENDAR_API_BASE}/${encodeURIComponent(apt.calendarEventId)}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(buildEventPayload(apt, autoReminders)),
  });

  if (res.status === 404) {
    return createCalendarEvent(apt, autoReminders);
  }
  if (!res.ok) {
    throw new Error(`Calendar update failed (${res.status})`);
  }

  const updated = (await res.json()) as { id?: string };
  return updated.id || apt.calendarEventId;
}

export async function deleteCalendarEvent(calendarEventId: string): Promise<void> {
  const token = getCalendarAccessToken();
  if (!token || !calendarEventId) return;

  const res = await fetch(`${CALENDAR_API_BASE}/${encodeURIComponent(calendarEventId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });

  if (!res.ok && res.status !== 404 && res.status !== 410) {
    throw new Error(`Calendar delete failed (${res.status})`);
  }
}
