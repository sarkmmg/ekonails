import {
  GEORGIA_CITIES,
  GEORGIA_DISTRICTS,
  GEORGIA_STREETS,
  TBILISI_CENTER,
} from '../data/georgiaLocations';
import {
  Appointment,
  CarProfile,
  CascadeShiftItem,
  GapAnalysisResult,
  RouteEstimate,
  TransportMode,
  UserSettings,
} from '../types';

import { isTimeUnknown } from './flexibleBooking';
import { matchGeorgianOrTranslitRank } from './georgianKeyboard';

export function minutesToTime(totalMinutes: number): string {
  const safe = Number.isFinite(totalMinutes) ? totalMinutes : 0;
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(safe)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function timeToMinutes(timeStr: string): number {
  const [hStr, mStr] = timeStr.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (Number.isNaN(h) || Number.isNaN(m)) return 600;
  return Math.max(0, Math.min(23 * 60 + 59, h * 60 + m));
}

export function roundUpTo5(minutes: number): number {
  return Math.ceil(minutes / 5) * 5;
}

export function formatDurationKa(minutes: number): string {
  const safe = Number.isFinite(minutes) ? Math.max(0, Math.round(minutes)) : 0;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h > 0 && m > 0) return `${h} სთ ${m} წთ`;
  if (h > 0) return `${h} სთ`;
  return `${m} წთ`;
}

export function addDaysToIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, '0');
  const dd = String(dt.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  if (!fromIso || !toIso) return 0;
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const utc1 = Date.UTC(y1, m1 - 1, d1);
  const utc2 = Date.UTC(y2, m2 - 1, d2);
  return Math.round((utc2 - utc1) / (1000 * 60 * 60 * 24));
}

/**
 * Live prefix + substring Georgian & Latin-translit filtering for City, District, and Street inputs.
 */
export function filterCities(query: string): typeof GEORGIA_CITIES {
  const q = query.trim();
  if (!q) return GEORGIA_CITIES.slice(0, 12);
  const ranked = GEORGIA_CITIES.map((c) => ({
    item: c,
    rank: Math.max(
      matchGeorgianOrTranslitRank(c.name, q),
      matchGeorgianOrTranslitRank(c.region, q) === 2 ? 1 : matchGeorgianOrTranslitRank(c.region, q)
    ),
  }))
    .filter((entry) => entry.rank > 0)
    .sort((a, b) => b.rank - a.rank);
  return ranked.map((r) => r.item).slice(0, 12);
}

export function filterDistricts(city: string, query: string): typeof GEORGIA_DISTRICTS {
  const cityClean = city.trim().toLowerCase();
  const q = query.trim();
  const scoped = cityClean
    ? GEORGIA_DISTRICTS.filter((d) => d.city.toLowerCase() === cityClean)
    : GEORGIA_DISTRICTS;
  if (!q) return scoped.slice(0, 15);
  const ranked = scoped
    .map((d) => ({ item: d, rank: matchGeorgianOrTranslitRank(d.name, q) }))
    .filter((entry) => entry.rank > 0)
    .sort((a, b) => b.rank - a.rank);
  return ranked.map((r) => r.item).slice(0, 15);
}

export function filterStreets(city: string, district: string, query: string): typeof GEORGIA_STREETS {
  const cityClean = city.trim().toLowerCase();
  const distClean = district.trim().toLowerCase();
  const q = query.trim();

  let scoped = GEORGIA_STREETS;
  if (cityClean) {
    scoped = scoped.filter((s) => s.city.toLowerCase() === cityClean);
  }
  if (distClean) {
    const inDist = scoped.filter((s) => s.district.toLowerCase() === distClean);
    const otherInCity = scoped.filter((s) => s.district.toLowerCase() !== distClean);
    scoped = [...inDist, ...otherInCity];
  }

  if (!q) return scoped.slice(0, 12);
  const ranked = scoped
    .map((s) => ({ item: s, rank: matchGeorgianOrTranslitRank(s.name, q) }))
    .filter((entry) => entry.rank > 0)
    .sort((a, b) => b.rank - a.rank);
  return ranked.map((r) => r.item).slice(0, 12);
}

export type LocationMatchPrecision = 'street_catalog' | 'district' | 'city_fallback';

/**
 * Replaces an existing appointment in-place by `id` (deduplicating any stale duplicates)
 * or appends it if new. Guarantees an edited/rescheduled appointment never leaves a copy
 * on its previous date.
 */
export function upsertAppointmentInList(
  list: Appointment[],
  incoming: Appointment
): Appointment[] {
  const seen = new Set<string>();
  let replaced = false;
  const result: Appointment[] = [];

  for (const item of list) {
    if (!item?.id) continue;
    if (item.id === incoming.id) {
      if (!replaced) {
        result.push(incoming);
        seen.add(incoming.id);
        replaced = true;
      }
      continue;
    }
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    result.push(item);
  }

  if (!replaced) {
    result.push(incoming);
  }
  return result;
}

function normalizeStreetCoreTokens(raw: string): string[] {
  const cleaned = (raw || '')
    .toLowerCase()
    .replace(/[.,/#№()\-]+/g, ' ')
    .replace(/\b\d+[a-zა-ჰ]*\b/gi, ' ')
    .replace(
      /\b(ქუჩა|ქ|გამზირი|გამზ|ჩიხი|შესახვევი|შეს|ხეივანი|მოედანი|კორპუსი|კორპ|ბინა|სართული|სადარბაზო|st|str|street|ave|avenue|blvd)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return [];
  return cleaned
    .split(' ')
    .map((tok) => tok.trim())
    .filter((tok) => tok.length >= 3);
}

function stripGeorgianGenitive(word: string): string {
  // e.g. "ლუბლიანას" -> "ლუბლიანა", "პეკინის" -> "პეკინ"
  if (word.length >= 5 && word.endsWith('ის')) return word.slice(0, -2);
  if (word.length >= 5 && word.endsWith('ს')) return word.slice(0, -1);
  return word;
}

export function matchCatalogStreet(
  city: string,
  district?: string,
  street?: string
): (typeof GEORGIA_STREETS)[number] | null {
  const cClean = (city || '').trim().toLowerCase();
  const dClean = (district || '').trim().toLowerCase();
  const sClean = (street || '').trim().toLowerCase();
  if (!sClean) return null;

  const scoped = cClean
    ? GEORGIA_STREETS.filter((s) => s.city.toLowerCase() === cClean)
    : GEORGIA_STREETS;
  const pool = scoped.length > 0 ? scoped : GEORGIA_STREETS;

  // 1. Direct substring match (existing fast path)
  const direct = pool.find(
    (s) => sClean.includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(sClean)
  );
  if (direct) return direct;

  // 2. Normalized core-token + Georgian genitive stem match (handles "ლუბლიანა 12" -> "ლუბლიანას ქუჩა")
  const inputTokens = normalizeStreetCoreTokens(sClean);
  if (inputTokens.length === 0) return null;

  let bestMatch: { item: (typeof GEORGIA_STREETS)[number]; score: number } | null = null;
  for (const candidate of pool) {
    const candTokens = normalizeStreetCoreTokens(candidate.name);
    if (candTokens.length === 0) continue;

    let matchedScore = 0;
    for (const inTok of inputTokens) {
      const inStem = stripGeorgianGenitive(inTok);
      for (const cTok of candTokens) {
        const cStem = stripGeorgianGenitive(cTok);
        if (inTok === cTok || (inStem.length >= 4 && inStem === cStem)) {
          matchedScore += 4;
        } else if (
          inStem.length >= 4 &&
          cStem.length >= 4 &&
          (cTok.startsWith(inStem) || inTok.startsWith(cStem))
        ) {
          matchedScore += 3;
        } else if (matchGeorgianOrTranslitRank(cTok, inTok) > 0) {
          matchedScore += 2;
        }
      }
    }

    if (matchedScore > 0) {
      if (dClean && candidate.district.toLowerCase() === dClean) {
        matchedScore += 2;
      }
      if (!bestMatch || matchedScore > bestMatch.score) {
        bestMatch = { item: candidate, score: matchedScore };
      }
    }
  }

  return bestMatch && bestMatch.score >= 3 ? bestMatch.item : null;
}

/**
 * Checks whether coordinates are strictly identical to a generic city center fallback
 * (e.g., default TBILISI_CENTER 41.7151, 44.8271) within ~60 meters.
 */
export function isGenericCityCenterCoords(
  lat: number | null | undefined,
  lng: number | null | undefined,
  city?: string
): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) {
    return true;
  }
  if (lat === 0 && lng === 0) return true;
  if (Math.abs(lat - TBILISI_CENTER.lat) < 0.0006 && Math.abs(lng - TBILISI_CENTER.lng) < 0.0006) {
    return true;
  }
  const cClean = (city || '').trim().toLowerCase();
  if (cClean) {
    const cityEntry = GEORGIA_CITIES.find((c) => c.name.toLowerCase() === cClean);
    if (
      cityEntry &&
      Math.abs(lat - cityEntry.lat) < 0.0006 &&
      Math.abs(lng - cityEntry.lng) < 0.0006
    ) {
      return true;
    }
  }
  return false;
}

export function resolveLocationWithPrecision(
  city: string,
  district?: string,
  street?: string
): { lat: number; lng: number; precision: LocationMatchPrecision; matchedDistrict?: string } {
  const cClean = (city || '').trim().toLowerCase();
  const dClean = (district || '').trim().toLowerCase();
  const sClean = (street || '').trim().toLowerCase();

  if (sClean) {
    const matchedStreet = matchCatalogStreet(city, district, street);
    if (matchedStreet) {
      return {
        lat: matchedStreet.lat,
        lng: matchedStreet.lng,
        precision: 'street_catalog',
        matchedDistrict: matchedStreet.district,
      };
    }
  }

  if (dClean) {
    const matchedDistrict = GEORGIA_DISTRICTS.find(
      (d) =>
        (!cClean || d.city.toLowerCase() === cClean) &&
        (d.name.toLowerCase() === dClean ||
          d.name.toLowerCase().includes(dClean) ||
          dClean.includes(d.name.toLowerCase()))
    );
    if (matchedDistrict) {
      return {
        lat: matchedDistrict.lat,
        lng: matchedDistrict.lng,
        precision: 'district',
        matchedDistrict: matchedDistrict.name,
      };
    }
  }

  if (cClean) {
    const matchedCity = GEORGIA_CITIES.find((c) => c.name.toLowerCase() === cClean);
    if (matchedCity) {
      return { lat: matchedCity.lat, lng: matchedCity.lng, precision: 'city_fallback' };
    }
  }

  return { lat: TBILISI_CENTER.lat, lng: TBILISI_CENTER.lng, precision: 'city_fallback' };
}

export function resolveLocationCoords(city: string, district?: string, street?: string): { lat: number; lng: number } {
  const res = resolveLocationWithPrecision(city, district, street);
  return { lat: res.lat, lng: res.lng };
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Offline road-distance & travel-time estimator across Georgia.
 * Adapts to driving ('car' | 'taxi') vs public transit ('transit', ~1.45x duration).
 */
export function estimateOfflineRoute(
  from: { lat: number; lng: number },
  to: { lat: number; lng: number },
  mode: TransportMode
): RouteEstimate {
  const straightKm = haversineKm(from.lat, from.lng, to.lat, to.lng);
  if (straightKm < 0.15) {
    return {
      distanceKm: 0.4,
      durationMinutes: mode === 'transit' ? 8 : 5,
      source: 'offline',
    };
  }

  const roadFactor = straightKm > 15 ? 1.24 : 1.34;
  const distanceKm = Math.round(straightKm * roadFactor * 10) / 10;

  // Urban Tbilisi traffic avg ~22 km/h; highway/inter-city avg ~58 km/h
  let driveMinutes: number;
  if (distanceKm <= 12) {
    driveMinutes = Math.round((distanceKm / 21) * 60 + 4);
  } else {
    const urbanPart = 10;
    const highwayPart = distanceKm - urbanPart;
    driveMinutes = Math.round((urbanPart / 22) * 60 + (highwayPart / 58) * 60);
  }

  const durationMinutes =
    mode === 'transit' ? Math.max(10, Math.round(driveMinutes * 1.45)) : Math.max(6, driveMinutes);

  return {
    distanceKm,
    durationMinutes,
    source: 'offline',
  };
}

export function getActiveCar(settings: UserSettings): CarProfile {
  return (
    settings.cars.find((c) => c.id === settings.activeCarId) ||
    settings.cars[0] || {
      id: 'default',
      name: 'Toyota Prius (2008)',
      consumptionPer100Km: 5.5,
      fuelPricePerLiter: 3.2,
    }
  );
}

/**
 * Hourly parking rule:
 * Only when using own car AND paidParking is checked:
 * Math.ceil(totalMins / 60) * parkingRatePerHour.
 * Taxi and public transit always incur 0 ₾ parking.
 */
export function calculateHourlyParking(
  totalDurationMinutes: number,
  parkingRatePerHour: number,
  transportMode: TransportMode,
  paidParking: boolean
): number {
  if (transportMode !== 'car' || !paidParking || totalDurationMinutes <= 0 || parkingRatePerHour <= 0) {
    return 0;
  }
  const billedHours = Math.ceil(totalDurationMinutes / 60);
  return Math.round(billedHours * parkingRatePerHour * 100) / 100;
}

export function calculateTravelCost(
  distanceKm: number,
  transportMode: TransportMode,
  settings: UserSettings
): number {
  if (transportMode === 'taxi') {
    return Math.round(settings.taxiAvgFare * 100) / 100;
  }
  if (transportMode === 'transit') {
    return Math.round(settings.transitFare * 100) / 100;
  }
  const car = getActiveCar(settings);
  const liters = (distanceKm * car.consumptionPer100Km) / 100;
  return Math.round(liters * car.fuelPricePerLiter * 100) / 100;
}

export function calculateFuelLiters(distanceKm: number, settings: UserSettings): number {
  if (settings.transportMode !== 'car') return 0;
  const car = getActiveCar(settings);
  return Math.round(((distanceKm * car.consumptionPer100Km) / 100) * 100) / 100;
}

export interface AnalyzeFitInput {
  date: string;
  proposedStartMinutes: number;
  totalDurationMinutes: number;
  targetCoords: { lat: number; lng: number };
  dayAppointments: Appointment[];
  settings: UserSettings;
  editingAppointmentId?: string | null;
  routeOverrideFromPrev?: RouteEstimate | null;
  routeOverrideToNext?: RouteEstimate | null;
}

/**
 * Bidirectional Smart Squeeze-In Feasibility Engine.
 * Evaluates BOTH Previous Client (A) -> New and New -> Next Client (B).
 * Excludes editingAppointmentId so editing an appointment never conflicts with itself.
 */
export function analyzeBidirectionalFit(input: AnalyzeFitInput): GapAnalysisResult {
  const {
    date,
    proposedStartMinutes,
    totalDurationMinutes,
    targetCoords,
    dayAppointments,
    settings,
    editingAppointmentId,
    routeOverrideFromPrev,
    routeOverrideToNext,
  } = input;

  const setupBuf = Math.max(0, settings.setupBufferMinutes);
  const proposedEndMinutes = proposedStartMinutes + totalDurationMinutes;

  const peers = dayAppointments
    .filter(
      (a) =>
        a.date === date &&
        a.status !== 'cancelled' &&
        a.id !== editingAppointmentId &&
        !isTimeUnknown(a)
    )
    .sort((a, b) => a.startMinutes - b.startMinutes);

  // Previous Client (A): latest peer whose startMinutes <= proposedStartMinutes
  let prevAppointment: Appointment | null = null;
  // Next Client (B): earliest peer whose startMinutes > proposedStartMinutes
  let nextAppointment: Appointment | null = null;

  for (const apt of peers) {
    if (apt.startMinutes <= proposedStartMinutes) {
      prevAppointment = apt;
    } else if (!nextAppointment) {
      nextAppointment = apt;
    }
  }

  const mathSteps: string[] = [];

  // Backward Check: A -> New
  let travelFromPrev: RouteEstimate | null = null;
  let earliestValidStartMinutes: number | null = null;
  let suggestedStartMinutes: number | null = null;
  let prevConflict = false;
  let prevSlackMinutes: number | null = null;

  if (prevAppointment) {
    const prevEnd = prevAppointment.startMinutes + prevAppointment.totalDurationMinutes;
    travelFromPrev =
      routeOverrideFromPrev ||
      estimateOfflineRoute(
        { lat: prevAppointment.lat, lng: prevAppointment.lng },
        targetCoords,
        settings.transportMode
      );
    earliestValidStartMinutes = prevEnd + travelFromPrev.durationMinutes + setupBuf;
    prevSlackMinutes = proposedStartMinutes - earliestValidStartMinutes;

    mathSteps.push(
      `წინა ვიზიტი (${prevAppointment.clientName}) სრულდება ${minutesToTime(prevEnd)}-ზე + ${travelFromPrev.durationMinutes} წთ გზა (${travelFromPrev.distanceKm} კმ) + ${setupBuf} წთ ბუფერი = მზად ხარ ${minutesToTime(earliestValidStartMinutes)}-ზე.`
    );

    if (prevSlackMinutes < 0) {
      prevConflict = true;
      suggestedStartMinutes = roundUpTo5(earliestValidStartMinutes);
    }
  }

  mathSteps.push(
    `ახალი ვიზიტი: ${minutesToTime(proposedStartMinutes)} – ${minutesToTime(proposedEndMinutes)} (${formatDurationKa(totalDurationMinutes)}).`
  );

  // Forward Check: New -> B
  let travelToNext: RouteEstimate | null = null;
  let arrivalAtNextMinutes: number | null = null;
  let nextSlackMinutes: number | null = null;
  let requiredShiftBMinutes = 0;

  if (nextAppointment) {
    travelToNext =
      routeOverrideToNext ||
      estimateOfflineRoute(
        targetCoords,
        { lat: nextAppointment.lat, lng: nextAppointment.lng },
        settings.transportMode
      );
    arrivalAtNextMinutes = proposedEndMinutes + travelToNext.durationMinutes + setupBuf;
    nextSlackMinutes = nextAppointment.startMinutes - arrivalAtNextMinutes;

    mathSteps.push(
      `მომდევნო ვიზიტამდე (${nextAppointment.clientName}, ${minutesToTime(nextAppointment.startMinutes)}): დასრულება ${minutesToTime(proposedEndMinutes)} + ${travelToNext.durationMinutes} წთ გზა (${travelToNext.distanceKm} კმ) + ${setupBuf} წთ ბუფერი = მისვლა ${minutesToTime(arrivalAtNextMinutes)}-ზე.`
    );

    if (nextSlackMinutes < 0) {
      // Strictly > 0 only when there is an actual overlap/deficit
      requiredShiftBMinutes = Math.max(5, roundUpTo5(Math.abs(nextSlackMinutes)));
    }
  }

  // Determine overall verdict
  let verdict: GapAnalysisResult['verdict'] = 'fits';
  if (prevConflict || requiredShiftBMinutes > 0) {
    verdict = 'conflict';
  } else if (
    (prevSlackMinutes !== null && prevSlackMinutes <= 10) ||
    (nextSlackMinutes !== null && nextSlackMinutes <= 10)
  ) {
    verdict = 'tight';
  }

  // Natural Georgian recommendation
  let recommendation = 'დრო სრულად თავისუფალია — შეგიძლია უპრობლემოდ ჩაწერო.';
  if (prevConflict && requiredShiftBMinutes > 0 && suggestedStartMinutes !== null && nextAppointment) {
    recommendation = `კვეთა ორივე მხრიდან: გადაწიე დაწყება ${minutesToTime(suggestedStartMinutes)}-ზე და გადაწიე ${nextAppointment.clientName} მინიმუმ ${formatDurationKa(requiredShiftBMinutes)}-ით.`;
  } else if (prevConflict && suggestedStartMinutes !== null && prevAppointment) {
    recommendation = `წინა ვიზიტთან (${prevAppointment.clientName}) გადაფარვაა — რეკომენდებულია დაწყების გადაწევა ${minutesToTime(suggestedStartMinutes)}-ზე.`;
  } else if (requiredShiftBMinutes > 0 && nextAppointment) {
    recommendation = `${nextAppointment.clientName}-თან მისვლაზე გაკლია ${formatDurationKa(Math.abs(nextSlackMinutes || 0))} — გადაწიე მომდევნო ვიზიტი ${formatDurationKa(requiredShiftBMinutes)}-ით ან გადაიტანე სხვა დღეს.`;
  } else if (verdict === 'tight') {
    const minMargin = Math.min(
      prevSlackMinutes !== null ? prevSlackMinutes : 999,
      nextSlackMinutes !== null ? nextSlackMinutes : 999
    );
    recommendation = `ჩაეტევა, თუმცა მარაგი მჭიდროა (მხოლოდ ${minMargin} წთ თავისუფალი ბუფერი) — საცობის შემთხვევაში გააფრთხილე მომხმარებელი.`;
  } else if (prevSlackMinutes !== null || nextSlackMinutes !== null) {
    const minMargin = Math.min(
      prevSlackMinutes !== null ? prevSlackMinutes : 999,
      nextSlackMinutes !== null ? nextSlackMinutes : 999
    );
    recommendation = `იდეალურად ჩაეტევა — გრჩება ${formatDurationKa(minMargin)} თავისუფალი მარაგი.`;
  }

  return {
    verdict,
    proposedStartMinutes,
    proposedEndMinutes,
    prevAppointment,
    nextAppointment,
    travelFromPrev,
    travelToNext,
    earliestValidStartMinutes,
    suggestedStartMinutes,
    prevConflict,
    prevSlackMinutes,
    arrivalAtNextMinutes,
    nextSlackMinutes,
    requiredShiftBMinutes,
    mathSteps,
    recommendation,
  };
}

/**
 * Cascade Detection Engine:
 * When shifting appointment B by shiftBMinutes, checks B -> C -> D ...
 * and calculates exact cascaded shifts for every subsequent colliding appointment.
 */
export function computeCascadeShifts(
  nextAppointment: Appointment,
  shiftBMinutes: number,
  dayAppointments: Appointment[],
  settings: UserSettings,
  editingAppointmentId?: string | null
): CascadeShiftItem[] {
  if (shiftBMinutes <= 0) return [];

  const setupBuf = Math.max(0, settings.setupBufferMinutes);
  const peers = dayAppointments
    .filter(
      (a) =>
        a.date === nextAppointment.date &&
        a.status !== 'cancelled' &&
        a.id !== editingAppointmentId &&
        !isTimeUnknown(a) &&
        a.startMinutes >= nextAppointment.startMinutes
    )
    .sort((a, b) => a.startMinutes - b.startMinutes);

  const shifts: CascadeShiftItem[] = [];
  const startIndex = peers.findIndex((a) => a.id === nextAppointment.id);
  if (startIndex === -1) return [];

  let currentEnd = nextAppointment.startMinutes + shiftBMinutes + nextAppointment.totalDurationMinutes;
  let currentCoords = { lat: nextAppointment.lat, lng: nextAppointment.lng };

  shifts.push({
    appointmentId: nextAppointment.id,
    clientName: nextAppointment.clientName,
    oldStartMinutes: nextAppointment.startMinutes,
    newStartMinutes: nextAppointment.startMinutes + shiftBMinutes,
    shiftMinutes: shiftBMinutes,
  });

  for (let i = startIndex + 1; i < peers.length; i++) {
    const candidate = peers[i];
    const leg = estimateOfflineRoute(
      currentCoords,
      { lat: candidate.lat, lng: candidate.lng },
      settings.transportMode
    );
    const earliestCandidateStart = currentEnd + leg.durationMinutes + setupBuf;

    if (earliestCandidateStart > candidate.startMinutes) {
      const neededStart = roundUpTo5(earliestCandidateStart);
      const delta = neededStart - candidate.startMinutes;
      shifts.push({
        appointmentId: candidate.id,
        clientName: candidate.clientName,
        oldStartMinutes: candidate.startMinutes,
        newStartMinutes: neededStart,
        shiftMinutes: delta,
      });
      currentEnd = neededStart + candidate.totalDurationMinutes;
      currentCoords = { lat: candidate.lat, lng: candidate.lng };
    } else {
      break;
    }
  }

  return shifts;
}
