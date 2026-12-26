import {
  Appointment,
  GpsCheckInState,
  GpsCoordinates,
  GpsDelayAlert,
} from '../types';
import { isTimeUnknown } from './flexibleBooking';

export const ARRIVAL_RADIUS_METERS = 200;
export const DEPARTURE_RADIUS_METERS = 400;
export const MIN_DWELL_MINUTES_FOR_AUTO_COMPLETE = 20;
export const DELAY_BUFFER_MINUTES = 10;
export const CHECKIN_WINDOW_BEFORE_MINUTES = 45;
export const CHECKIN_WINDOW_AFTER_MINUTES = 120;

const EARTH_RADIUS_METERS = 6371000;

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function distanceMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number }
): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h =
    sinDLat * sinDLat +
    Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return Math.round(EARTH_RADIUS_METERS * c);
}

/**
 * Estimates travel minutes offline when appointment has no travelMinutes
 * or when measuring from the specialist's live GPS coordinate.
 */
export function estimateTravelMinutesFromCoords(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  fallbackMinutes = 15
): number {
  const distM = distanceMeters(from, to);
  if (distM <= ARRIVAL_RADIUS_METERS) return 0;
  // Road factor ~1.35 over straight-line, average Tbilisi urban speed ~24 km/h
  const roadKm = (distM / 1000) * 1.35;
  const estimated = Math.max(5, Math.round((roadKm / 24) * 60) + 4);
  return Number.isFinite(estimated) ? estimated : fallbackMinutes;
}

export interface GpsEvaluationInput {
  position: GpsCoordinates;
  todayIso: string;
  currentMinutes: number;
  appointments: Appointment[];
  activeCheckIn: GpsCheckInState | null;
  dismissedDelayIds: ReadonlySet<string>;
  alreadyAutoCompletedIds: ReadonlySet<string>;
}

export interface GpsEvaluationResult {
  nextCheckIn: GpsCheckInState | null;
  autoCompleteAppointment: Appointment | null;
  delayAlert: GpsDelayAlert | null;
}

/**
 * Pure state machine evaluating:
 * 1) Auto check-in when specialist arrives within 200m of an active/scheduled visit.
 * 2) Auto-complete when specialist leaves (>400m) after visit end time OR >= 20 min dwell.
 * 3) Smart delay warning when minutes until next visit <= travelMinutes + 10 min buffer
 *    and specialist is still >400m away from next client.
 */
export function evaluateGpsTrackingState(
  input: GpsEvaluationInput
): GpsEvaluationResult {
  const {
    position,
    todayIso,
    currentMinutes,
    appointments,
    activeCheckIn,
    dismissedDelayIds,
    alreadyAutoCompletedIds,
  } = input;

  const todayScheduled = appointments
    .filter(
      (a) =>
        a.date === todayIso &&
        a.status === 'scheduled' &&
        !isTimeUnknown(a) &&
        !alreadyAutoCompletedIds.has(a.id) &&
        Number.isFinite(a.lat) &&
        Number.isFinite(a.lng)
    )
    .sort((a, b) => a.startMinutes - b.startMinutes);

  let nextCheckIn: GpsCheckInState | null = activeCheckIn;
  let autoCompleteAppointment: Appointment | null = null;

  // Step 1: Validate existing check-in (has specialist departed to trigger auto-complete?)
  if (activeCheckIn) {
    const checkedApt = todayScheduled.find((a) => a.id === activeCheckIn.appointmentId);
    if (!checkedApt) {
      // Appointment already completed/cancelled manually
      nextCheckIn = null;
    } else {
      const distFromChecked = distanceMeters(position, checkedApt);
      const dwellMinutes = (position.timestampMs - activeCheckIn.arrivedAtMs) / 60000;
      const aptEndMinutes = checkedApt.startMinutes + checkedApt.totalDurationMinutes;

      if (distFromChecked > DEPARTURE_RADIUS_METERS) {
        // Require real on-site dwell (>= 20 min) so simply driving past the address after
        // the scheduled end time never falsely auto-completes the visit.
        if (dwellMinutes >= MIN_DWELL_MINUTES_FOR_AUTO_COMPLETE) {
          autoCompleteAppointment = checkedApt;
        }
        nextCheckIn = null;
      } else {
        // Still on-site; update latest distance
        nextCheckIn = {
          ...activeCheckIn,
          distanceMeters: distFromChecked,
        };
      }
    }
  }

  // Step 2: Check for new arrival within 200m of an active scheduled visit
  if (!nextCheckIn) {
    for (const apt of todayScheduled) {
      if (autoCompleteAppointment && apt.id === autoCompleteAppointment.id) continue;
      const aptEndMinutes = apt.startMinutes + apt.totalDurationMinutes;
      const withinTimeWindow =
        currentMinutes >= apt.startMinutes - CHECKIN_WINDOW_BEFORE_MINUTES &&
        currentMinutes <= aptEndMinutes + CHECKIN_WINDOW_AFTER_MINUTES;
      if (!withinTimeWindow) continue;

      const dist = distanceMeters(position, apt);
      if (dist <= ARRIVAL_RADIUS_METERS) {
        nextCheckIn = {
          appointmentId: apt.id,
          clientName: apt.clientName,
          district: apt.district || apt.city,
          arrivedAtMs: position.timestampMs,
          distanceMeters: dist,
        };
        break;
      }
    }
  }

  // Step 3: Evaluate smart delay alert for the next upcoming visit
  let delayAlert: GpsDelayAlert | null = null;
  const remainingScheduled = todayScheduled.filter(
    (a) =>
      (!autoCompleteAppointment || a.id !== autoCompleteAppointment.id) &&
      (!nextCheckIn || a.id !== nextCheckIn.appointmentId)
  );

  // Pick the next visit that hasn't started too long ago (-15 min grace) and starts within 90 min
  const upcomingCandidate = remainingScheduled.find((apt) => {
    const minutesUntil = apt.startMinutes - currentMinutes;
    return minutesUntil >= -10 && minutesUntil <= 90 && !dismissedDelayIds.has(apt.id);
  });

  if (upcomingCandidate) {
    const distToNext = distanceMeters(position, upcomingCandidate);
    if (distToNext > DEPARTURE_RADIUS_METERS) {
      const liveEstimate = estimateTravelMinutesFromCoords(
        position,
        upcomingCandidate,
        upcomingCandidate.travelMinutes || 15
      );
      const travelMinutes = Math.max(
        liveEstimate,
        upcomingCandidate.travelMinutes > 0 ? upcomingCandidate.travelMinutes : 0
      );
      const minutesUntilStart = upcomingCandidate.startMinutes - currentMinutes;

      if (minutesUntilStart <= travelMinutes + DELAY_BUFFER_MINUTES) {
        delayAlert = {
          appointmentId: upcomingCandidate.id,
          clientName: upcomingCandidate.clientName,
          clientPhone: upcomingCandidate.clientPhone,
          district: upcomingCandidate.district || upcomingCandidate.city,
          startMinutes: upcomingCandidate.startMinutes,
          minutesUntilStart,
          estimatedTravelMinutes: travelMinutes,
        };
      }
    }
  }

  return {
    nextCheckIn,
    autoCompleteAppointment,
    delayAlert,
  };
}
