import { Appointment, Client, RouteEstimate, UserSettings } from '../types';
import {
  hasAnyTbdFields,
  isDurationUnknown,
  isPriceUnknown,
  isTimeUnknown,
} from './flexibleBooking';
import {
  calculateHourlyParking,
  calculateTravelCost,
  estimateOfflineRoute,
  haversineKm,
  isGenericCityCenterCoords,
  minutesToTime,
  resolveLocationWithPrecision,
} from './scheduling';
import { extractHomeBaseFromSettings, hasConfiguredHomeBase } from './settingsSync';
import { normalizePhoneKey } from './phoneMatch';

export type WaypointPrecision =
  | 'exact_coords'
  | 'geocoded_address'
  | 'street_catalog'
  | 'district'
  | 'city_fallback';

export interface ResolvedWaypoint {
  lat: number;
  lng: number;
  precision: WaypointPrecision;
  matchedDistrict?: string;
}

export interface ScheduleMetricsOptions {
  clients?: Client[];
  resolvedStopCoords?: Record<string, ResolvedWaypoint>;
  resolvedHome?: ResolvedWaypoint | null;
  liveLegs?: Record<string, RouteEstimate>;
}

export interface EnrichedScheduleItem {
  apt: Appointment;
  waypoint: ResolvedWaypoint;
  leg: {
    distanceKm: number;
    durationMinutes: number;
    source: 'live' | 'offline';
  };
  legCost: number;
  parking: number;
  gapMinutes: number;
  gapStartMinutes: number;
  gapEndMinutes: number;
  gapSuggestedStart: number;
  isTight: boolean;
}

export interface BestFreeGapSummary {
  fromDistrict: string;
  toDistrict: string;
  gapMinutes: number;
  startLabel: string;
  endLabel: string;
  suggestedStartMinutes: number;
}

export interface DailyRouteSummary {
  visits: number;
  timedVisits: number;
  tbdCount: number;
  tbdTimeCount: number;
  tbdPriceCount: number;
  revenue: number;
  travelCost: number;
  parkingCost: number;
  netProfit: number;
  totalDistanceKm: number;
  totalTravelMinutes: number;
  bestGap: BestFreeGapSummary | null;
  hasHomeBase: boolean;
  includeReturnTripHome: boolean;
  returnLeg: {
    distanceKm: number;
    durationMinutes: number;
    cost: number;
  } | null;
  routeChainLabels: string[];
  hasApproximateAddress: boolean;
  approximateStopIds: string[];
  homePrecision: WaypointPrecision | null;
}

function isUsableCoordPair(lat?: number | null, lng?: number | null): boolean {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180 &&
    !(Math.abs(lat) < 0.0001 && Math.abs(lng) < 0.0001)
  );
}

export function makeScheduleLegKey(
  origin: { lat: number; lng: number },
  destination: { lat: number; lng: number },
  mode: UserSettings['transportMode']
): string {
  return `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}:${mode}`;
}

export function resolveHomeWaypoint(
  settings: UserSettings,
  resolvedHomeOverride?: ResolvedWaypoint | null
): ResolvedWaypoint | null {
  if (!hasConfiguredHomeBase(settings)) return null;
  const home = extractHomeBaseFromSettings(settings);
  const homeCity = home.city || 'თბილისი';

  // 1. Exact saved home coordinates (unless they are generic city-center fallback while a specific address/district is entered)
  if (isUsableCoordPair(home.lat, home.lng)) {
    const isGeneric = isGenericCityCenterCoords(home.lat!, home.lng!, homeCity);
    if (!isGeneric || (!home.address && !home.district)) {
      return {
        lat: home.lat!,
        lng: home.lng!,
        precision: isGeneric ? 'city_fallback' : 'exact_coords',
      };
    }
  }

  // 2. Async geocoded home address override (if provided and better than generic city center)
  if (
    resolvedHomeOverride &&
    isUsableCoordPair(resolvedHomeOverride.lat, resolvedHomeOverride.lng) &&
    resolvedHomeOverride.precision !== 'city_fallback'
  ) {
    return resolvedHomeOverride;
  }

  // 3. Local Georgian catalog street / district resolution
  const local = resolveLocationWithPrecision(homeCity, home.district, home.address);
  return {
    lat: local.lat,
    lng: local.lng,
    precision: local.precision,
    matchedDistrict: local.matchedDistrict,
  };
}

export function resolveAppointmentWaypoint(
  apt: Appointment,
  options?: {
    matchedClient?: Client;
    geocodedOverride?: ResolvedWaypoint;
  }
): ResolvedWaypoint {
  const city = (apt.city || 'თბილისი').trim();
  const district = (apt.district || '').trim();
  const street = (apt.street || '').trim();
  const hasSpecificText = Boolean(street || district);

  // (a) Exact saved lat/lng on appointment (ignoring generic city-center fallback coords)
  if (isUsableCoordPair(apt.lat, apt.lng) && !isGenericCityCenterCoords(apt.lat, apt.lng, city)) {
    return { lat: apt.lat, lng: apt.lng, precision: 'exact_coords' };
  }

  // (a2) Exact saved lat/lng on linked client profile (only if appointment didn't override with a different street)
  const cli = options?.matchedClient;
  if (cli && isUsableCoordPair(cli.lat, cli.lng) && !isGenericCityCenterCoords(cli.lat, cli.lng, city || cli.city)) {
    const sameOrEmptyStreet =
      !street ||
      !cli.street?.trim() ||
      street.toLowerCase() === cli.street.trim().toLowerCase();
    if (sameOrEmptyStreet) {
      return { lat: cli.lat, lng: cli.lng, precision: 'exact_coords' };
    }
  }

  // (b) Async geocoded full address (city + district + street) from Nominatim/Places
  if (
    options?.geocodedOverride &&
    isUsableCoordPair(options.geocodedOverride.lat, options.geocodedOverride.lng) &&
    options.geocodedOverride.precision === 'geocoded_address'
  ) {
    return options.geocodedOverride;
  }

  // (b2/c) Local Georgian catalog street stem matcher or city + district lookup
  const local = resolveLocationWithPrecision(city, district, street);
  if (local.precision === 'street_catalog') {
    return {
      lat: local.lat,
      lng: local.lng,
      precision: 'street_catalog',
      matchedDistrict: local.matchedDistrict,
    };
  }

  if (
    options?.geocodedOverride &&
    isUsableCoordPair(options.geocodedOverride.lat, options.geocodedOverride.lng) &&
    options.geocodedOverride.precision !== 'city_fallback'
  ) {
    return options.geocodedOverride;
  }

  if (local.precision === 'district') {
    return {
      lat: local.lat,
      lng: local.lng,
      precision: 'district',
      matchedDistrict: local.matchedDistrict,
    };
  }

  // (d) Last resort: generic city fallback
  if (!hasSpecificText && isUsableCoordPair(apt.lat, apt.lng)) {
    return { lat: apt.lat, lng: apt.lng, precision: 'city_fallback' };
  }
  return {
    lat: local.lat,
    lng: local.lng,
    precision: 'city_fallback',
  };
}

export function formatDistrictShort(
  apt: Pick<Appointment, 'city' | 'district'> & { street?: string }
): string {
  const district = (apt.district || '').trim();
  const street = (apt.street || '').trim();
  const city = (apt.city || '').trim();
  if (district) return district;
  if (street) return street;
  return city || 'თბილისი';
}

function estimateLegBetweenWaypoints(
  from: ResolvedWaypoint,
  to: ResolvedWaypoint,
  mode: UserSettings['transportMode'],
  liveLegs?: Record<string, RouteEstimate>
): RouteEstimate {
  // Never fabricate fake 0.4 km / 5 min loops when both endpoints fell back to the same generic city center
  const straightKm = haversineKm(from.lat, from.lng, to.lat, to.lng);
  if (
    straightKm < 0.05 &&
    (from.precision === 'city_fallback' || to.precision === 'city_fallback')
  ) {
    return {
      distanceKm: 0,
      durationMinutes: 0,
      source: 'offline',
    };
  }

  const key = makeScheduleLegKey(from, to, mode);
  const live = liveLegs?.[key];
  if (live && Number.isFinite(live.distanceKm) && Number.isFinite(live.durationMinutes)) {
    return live;
  }

  return estimateOfflineRoute(
    { lat: from.lat, lng: from.lng },
    { lat: to.lat, lng: to.lng },
    mode
  );
}

export function buildDailyScheduleMetrics(
  dayAppointments: Appointment[],
  settings: UserSettings,
  options?: ScheduleMetricsOptions
): {
  enriched: EnrichedScheduleItem[];
  tbdTimeItems: Appointment[];
  summary: DailyRouteSummary;
} {
  const timedSorted = dayAppointments
    .filter((a) => !isTimeUnknown(a))
    .sort((a, b) => a.startMinutes - b.startMinutes);

  const tbdTimeItems = dayAppointments.filter((a) => isTimeUnknown(a));

  const clientById = new Map<string, Client>();
  const clientByPhone = new Map<string, Client>();
  if (options?.clients) {
    for (const c of options.clients) {
      clientById.set(c.id, c);
      const pk = normalizePhoneKey(c.phone);
      if (pk) clientByPhone.set(pk, c);
    }
  }

  const homeWaypoint = resolveHomeWaypoint(settings, options?.resolvedHome);
  const hasHomeBase = Boolean(homeWaypoint && hasConfiguredHomeBase(settings));
  const includeReturnTripHome = settings.includeReturnTripHome !== false;

  const resolvedWaypoints: ResolvedWaypoint[] = timedSorted.map((apt) => {
    const matchedClient =
      (apt.clientId ? clientById.get(apt.clientId) : undefined) ||
      clientByPhone.get(normalizePhoneKey(apt.clientPhone));
    return resolveAppointmentWaypoint(apt, {
      matchedClient,
      geocodedOverride: options?.resolvedStopCoords?.[apt.id],
    });
  });

  const approximateStopIds: string[] = [];
  timedSorted.forEach((apt, idx) => {
    if (resolvedWaypoints[idx].precision === 'city_fallback') {
      approximateStopIds.push(apt.id);
    }
  });

  const enriched: EnrichedScheduleItem[] = timedSorted.map((apt, idx) => {
    const prev = idx > 0 ? timedSorted[idx - 1] : null;
    const prevWaypoint = idx > 0 ? resolvedWaypoints[idx - 1] : null;
    const currWaypoint = resolvedWaypoints[idx];

    const leg =
      prev && prevWaypoint
        ? estimateLegBetweenWaypoints(
            prevWaypoint,
            currWaypoint,
            settings.transportMode,
            options?.liveLegs
          )
        : hasHomeBase && homeWaypoint
          ? estimateLegBetweenWaypoints(
              homeWaypoint,
              currWaypoint,
              settings.transportMode,
              options?.liveLegs
            )
          : {
              distanceKm: 0,
              durationMinutes: 0,
              source: 'offline' as const,
            };

    const legCost =
      leg.distanceKm > 0
        ? calculateTravelCost(leg.distanceKm, settings.transportMode, settings)
        : 0;
    const knownDuration = isDurationUnknown(apt)
      ? 0
      : Math.max(0, Number(apt.totalDurationMinutes) || 0);
    const parking =
      knownDuration > 0
        ? calculateHourlyParking(
            knownDuration,
            settings.parkingRatePerHour,
            settings.transportMode,
            apt.paidParking
          )
        : 0;

    let gapMinutes = 0;
    let gapStartMinutes = 0;
    let gapEndMinutes = 0;
    let gapSuggestedStart = 0;
    let isTight = false;

    if (prev && !isDurationUnknown(prev)) {
      const prevDur = Math.max(0, Number(prev.totalDurationMinutes) || 0);
      const prevEnd = prev.startMinutes + prevDur;
      const earliestAfterTravel = prevEnd + leg.durationMinutes;
      const rawFreeMinutes = apt.startMinutes - earliestAfterTravel;
      gapMinutes =
        apt.startMinutes - prevEnd - leg.durationMinutes - settings.setupBufferMinutes;
      gapStartMinutes = earliestAfterTravel;
      gapEndMinutes = apt.startMinutes;
      gapSuggestedStart = Math.ceil((earliestAfterTravel + settings.setupBufferMinutes) / 5) * 5;
      isTight = rawFreeMinutes < 20;
    }

    return {
      apt,
      waypoint: currWaypoint,
      leg,
      legCost: Number.isFinite(legCost) ? legCost : 0,
      parking: Number.isFinite(parking) ? parking : 0,
      gapMinutes: Number.isFinite(gapMinutes) ? gapMinutes : 0,
      gapStartMinutes,
      gapEndMinutes,
      gapSuggestedStart,
      isTight,
    };
  });

  // Optional return leg: Last Visit -> Home (only when Home Address is configured AND toggle is ON)
  let returnLeg: { distanceKm: number; durationMinutes: number; cost: number } | null = null;
  if (hasHomeBase && homeWaypoint && includeReturnTripHome && timedSorted.length > 0) {
    const lastWaypoint = resolvedWaypoints[resolvedWaypoints.length - 1];
    const est = estimateLegBetweenWaypoints(
      lastWaypoint,
      homeWaypoint,
      settings.transportMode,
      options?.liveLegs
    );
    const cost =
      est.distanceKm > 0
        ? calculateTravelCost(est.distanceKm, settings.transportMode, settings)
        : 0;
    returnLeg = {
      distanceKm: est.distanceKm,
      durationMinutes: est.durationMinutes,
      cost: Number.isFinite(cost) ? cost : 0,
    };
  }

  // Revenue sums ONLY known-price visits (both timed and TBD-time if price is entered)
  const knownRevenue = dayAppointments.reduce((sum, apt) => {
    if (isPriceUnknown(apt)) return sum;
    const price = Number(apt.price);
    return sum + (Number.isFinite(price) && price > 0 ? price : 0);
  }, 0);

  const travelCost =
    enriched.reduce((sum, item) => sum + item.legCost, 0) + (returnLeg?.cost ?? 0);
  const parkingCost = enriched.reduce((sum, item) => sum + item.parking, 0);
  const totalDistanceKm =
    enriched.reduce((sum, item) => sum + item.leg.distanceKm, 0) + (returnLeg?.distanceKm ?? 0);
  const totalTravelMinutes =
    enriched.reduce((sum, item) => sum + item.leg.durationMinutes, 0) +
    (returnLeg?.durationMinutes ?? 0);
  const netProfit = knownRevenue > 0 ? knownRevenue - travelCost - parkingCost : 0;

  const tbdCount = dayAppointments.filter((a) => hasAnyTbdFields(a)).length;
  const tbdPriceCount = dayAppointments.filter((a) => isPriceUnknown(a)).length;

  let bestGap: BestFreeGapSummary | null = null;
  for (let i = 1; i < enriched.length; i++) {
    const prevItem = enriched[i - 1];
    const currItem = enriched[i];
    if (currItem.gapMinutes >= 35) {
      if (!bestGap || currItem.gapMinutes > bestGap.gapMinutes) {
        bestGap = {
          fromDistrict: formatDistrictShort(prevItem.apt),
          toDistrict: formatDistrictShort(currItem.apt),
          gapMinutes: currItem.gapMinutes,
          startLabel: minutesToTime(currItem.gapStartMinutes),
          endLabel: minutesToTime(currItem.gapEndMinutes),
          suggestedStartMinutes: currItem.gapSuggestedStart,
        };
      }
    }
  }

  const visitStops = timedSorted.map((apt) => formatDistrictShort(apt));
  const routeChainLabels: string[] =
    visitStops.length === 0
      ? []
      : hasHomeBase
        ? includeReturnTripHome
          ? ['🏠 სახლი', ...visitStops, '🏠 სახლი']
          : ['🏠 სახლი', ...visitStops]
        : visitStops;

  const hasApproximateAddress =
    timedSorted.length > 0 &&
    (approximateStopIds.length > 0 ||
      Boolean(hasHomeBase && homeWaypoint?.precision === 'city_fallback'));

  return {
    enriched,
    tbdTimeItems,
    summary: {
      visits: dayAppointments.length,
      timedVisits: enriched.length,
      tbdCount,
      tbdTimeCount: tbdTimeItems.length,
      tbdPriceCount,
      revenue: Math.round(knownRevenue),
      travelCost: Math.round(travelCost * 10) / 10,
      parkingCost: Math.round(parkingCost * 10) / 10,
      netProfit: Math.round(netProfit),
      totalDistanceKm: Math.round(totalDistanceKm * 10) / 10,
      totalTravelMinutes: Math.round(totalTravelMinutes),
      bestGap,
      hasHomeBase,
      includeReturnTripHome,
      returnLeg,
      routeChainLabels,
      hasApproximateAddress,
      approximateStopIds,
      homePrecision: homeWaypoint?.precision ?? null,
    },
  };
}

export function calculateProfitMarginPct(grossRevenue: number, netProfit: number): number {
  if (!Number.isFinite(grossRevenue) || grossRevenue <= 0) return 0;
  if (!Number.isFinite(netProfit)) return 0;
  return Math.max(0, Math.min(100, Math.round((netProfit / grossRevenue) * 100)));
}
