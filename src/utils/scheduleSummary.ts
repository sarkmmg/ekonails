import { Appointment, UserSettings } from '../types';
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
  minutesToTime,
} from './scheduling';
import { hasConfiguredHomeBase, resolveHomeBaseCoords } from './settingsSync';

export interface EnrichedScheduleItem {
  apt: Appointment;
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
}

export function formatDistrictShort(apt: Pick<Appointment, 'city' | 'district'>): string {
  if (apt.city === 'თბილისი' && apt.district) return apt.district;
  return apt.district || apt.city || 'თბილისი';
}

export function buildDailyScheduleMetrics(
  dayAppointments: Appointment[],
  settings: UserSettings
): {
  enriched: EnrichedScheduleItem[];
  tbdTimeItems: Appointment[];
  summary: DailyRouteSummary;
} {
  const timedSorted = dayAppointments
    .filter((a) => !isTimeUnknown(a))
    .sort((a, b) => a.startMinutes - b.startMinutes);

  const tbdTimeItems = dayAppointments.filter((a) => isTimeUnknown(a));

  const homeCoords = resolveHomeBaseCoords(settings);
  const hasHomeBase = Boolean(homeCoords && hasConfiguredHomeBase(settings));
  const includeReturnTripHome = settings.includeReturnTripHome !== false;

  const enriched: EnrichedScheduleItem[] = timedSorted.map((apt, idx) => {
    const prev = idx > 0 ? timedSorted[idx - 1] : null;
    const leg = prev
      ? estimateOfflineRoute(
          { lat: prev.lat, lng: prev.lng },
          { lat: apt.lat, lng: apt.lng },
          settings.transportMode
        )
      : hasHomeBase && homeCoords
        ? estimateOfflineRoute(
            homeCoords,
            { lat: apt.lat, lng: apt.lng },
            settings.transportMode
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
    const knownDuration = isDurationUnknown(apt) ? 0 : Math.max(0, Number(apt.totalDurationMinutes) || 0);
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
      gapMinutes = apt.startMinutes - prevEnd - leg.durationMinutes - settings.setupBufferMinutes;
      gapStartMinutes = earliestAfterTravel;
      gapEndMinutes = apt.startMinutes;
      gapSuggestedStart = Math.ceil((earliestAfterTravel + settings.setupBufferMinutes) / 5) * 5;
      isTight = rawFreeMinutes < 20;
    }

    return {
      apt,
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
  if (hasHomeBase && homeCoords && includeReturnTripHome && timedSorted.length > 0) {
    const lastApt = timedSorted[timedSorted.length - 1];
    const est = estimateOfflineRoute(
      { lat: lastApt.lat, lng: lastApt.lng },
      homeCoords,
      settings.transportMode
    );
    const cost = calculateTravelCost(est.distanceKm, settings.transportMode, settings);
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
    },
  };
}

export function calculateProfitMarginPct(grossRevenue: number, netProfit: number): number {
  if (!Number.isFinite(grossRevenue) || grossRevenue <= 0) return 0;
  if (!Number.isFinite(netProfit)) return 0;
  return Math.max(0, Math.min(100, Math.round((netProfit / grossRevenue) * 100)));
}
