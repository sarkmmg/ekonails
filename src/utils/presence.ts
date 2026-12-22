export const CUSTOMER_ONLINE_THRESHOLD_MS = 150_000; // 2.5 minutes
export const CUSTOMER_PRESENCE_HEARTBEAT_MS = 60_000; // 60 seconds

export interface PresenceLike {
  isOnline?: boolean;
  lastSeenAt?: number | null;
}

/**
 * Returns true if the customer has an active presence heartbeat within the last 2.5 minutes
 * and has not explicitly marked themselves offline (`isOnline === false`).
 */
export function isCustomerOnline(
  subject: PresenceLike | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!subject) return false;
  if (subject.isOnline === false) return false;
  if (typeof subject.lastSeenAt !== 'number' || !Number.isFinite(subject.lastSeenAt)) {
    return false;
  }
  if (subject.lastSeenAt <= 0) return false;
  const ageMs = nowMs - subject.lastSeenAt;
  // Allow up to 60s of forward clock skew across devices, expire at 150s (2.5 min)
  return ageMs < CUSTOMER_ONLINE_THRESHOLD_MS && ageMs > -60_000;
}
