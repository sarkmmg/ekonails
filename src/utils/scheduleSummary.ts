import { Appointment, UserSettings } from '../types';
import {
  calculateHourlyParking,
  calculateTravelCost,
  estimateOfflineRoute,
  minutesToTime,
} from './scheduling';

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
  revenue: number;
  travelCost: number;
  parkingCost: number;
  netProfit: number;
  totalDistanceKm: number;
  totalTravelMinutes: number;
  bestGap: BestFreeGapSummary | null;
}

export function formatDistrictShort(apt: Pick<Appointment, 'city' | 'district'>): string {
  if (apt.city === 'თბილისი' && apt.district) return apt.district;
  return apt.district || apt.city;
}

export function buildDailyScheduleMetrics(
  dayAppointments: Appointment[],
  settings: UserSettings
): { enriched: EnrichedScheduleItem[]; summary: DailyRouteSummary } {
  const sorted = [...dayAppointments].sort((a, b) => a.startMinutes - b.startMinutes);

  const enriched: EnrichedScheduleItem[] = sorted.map((apt, idx) => {
    const prev = idx > 0 ? sorted[idx - 1] : null;
    const leg = prev
      ? estimateOfflineRoute(
          { lat: prev.lat, lng: prev.lng },
          { lat: apt.lat, lng: apt.lng },
          settings.transportMode
        )
      : {
          distanceKm: apt.travelKm || 4.0,
          durationMinutes: apt.travelMinutes || 14,
          source: apt.travelSource || 'offline',
        };

    const legCost = calculateTravelCost(leg.distanceKm, settings.transportMode, settings);
    const parking = calculateHourlyParking(
      apt.totalDurationMinutes,
      settings.parkingRatePerHour,
      settings.transportMode,
      apt.paidParking
    );

    let gapMinutes = 0;
    let gapStartMinutes = 0;
    let gapEndMinutes = 0;
    let gapSuggestedStart = 0;
    let isTight = false;

    if (prev) {
      const prevEnd = prev.startMinutes + prev.totalDurationMinutes;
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
      legCost,
      parking,
      gapMinutes,
      gapStartMinutes,
      gapEndMinutes,
      gapSuggestedStart,
      isTight,
    };
  });

  const revenue = enriched.reduce((sum, item) => sum + item.apt.price, 0);
  const travelCost = enriched.reduce((sum, item) => sum + item.legCost, 0);
  const parkingCost = enriched.reduce((sum, item) => sum + item.parking, 0);
  const totalDistanceKm = enriched.reduce((sum, item) => sum + item.leg.distanceKm, 0);
  const totalTravelMinutes = enriched.reduce((sum, item) => sum + item.leg.durationMinutes, 0);
  const netProfit = revenue - travelCost - parkingCost;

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

  return {
    enriched,
    summary: {
      visits: enriched.length,
      revenue: Math.round(revenue),
      travelCost: Math.round(travelCost * 10) / 10,
      parkingCost: Math.round(parkingCost * 10) / 10,
      netProfit: Math.round(netProfit),
      totalDistanceKm: Math.round(totalDistanceKm * 10) / 10,
      totalTravelMinutes: Math.round(totalTravelMinutes),
      bestGap,
    },
  };
}

export function calculateProfitMarginPct(grossRevenue: number, netProfit: number): number {
  if (grossRevenue <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((netProfit / grossRevenue) * 100)));
}
