import React, { useMemo, useRef, useState } from 'react';
import { Banknote, Fuel, ParkingCircle } from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { AnalyticsPeriod, Appointment, UserSettings } from '../types';
import { ka } from '../locales/ka';
import {
  addDaysToIso,
  calculateFuelLiters,
  calculateHourlyParking,
  calculateTravelCost,
  daysBetweenIso,
} from '../utils/scheduling';
import { getNextSwipePeriod } from '../utils/uiHelpers';
import { getLocalIsoDate } from '../data/sampleData';

interface AnalyticsViewProps {
  appointments: Appointment[];
  settings: UserSettings;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ appointments, settings }) => {
  const [period, setPeriod] = useState<AnalyticsPeriod>('week');
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const todayIso = getLocalIsoDate(0);

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const touch = e.changedTouches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    const touch = e.changedTouches[0];
    if (!start || !touch) return;

    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    const nextPeriod = getNextSwipePeriod(period, deltaX, deltaY);
    if (nextPeriod) {
      setPeriod(nextPeriod);
    }
  };

  const periodAppointments = useMemo(() => {
    const horizonDays = period === 'week' ? 7 : period === 'month' ? 30 : 365;
    return appointments.filter((a) => {
      if (a.status === 'cancelled') return false;
      const diff = daysBetweenIso(a.date, todayIso);
      return diff >= -2 && diff <= horizonDays;
    });
  }, [appointments, period, todayIso]);

  const metrics = useMemo(() => {
    let grossRevenue = 0;
    let travelCost = 0;
    let parkingCost = 0;
    let totalKm = 0;

    for (const apt of periodAppointments) {
      grossRevenue += apt.price;
      const km = apt.travelKm || 0;
      totalKm += km;
      travelCost += calculateTravelCost(km, settings.transportMode, settings);
      parkingCost += calculateHourlyParking(
        apt.totalDurationMinutes,
        settings.parkingRatePerHour,
        settings.transportMode,
        apt.paidParking
      );
    }

    const netProfit = grossRevenue - travelCost - parkingCost;
    const fuelLiters = calculateFuelLiters(totalKm, settings);

    return {
      visits: periodAppointments.length,
      grossRevenue: Math.round(grossRevenue),
      travelCost: Math.round(travelCost),
      parkingCost: Math.round(parkingCost),
      netProfit: Math.round(netProfit),
      totalKm: Math.round(totalKm * 10) / 10,
      fuelLiters,
    };
  }, [periodAppointments, settings]);

  // Chart buckets matching Week (6-7 days), Month (4 weeks), or Year (6 recent months)
  const chartData = useMemo(() => {
    if (period === 'week') {
      const buckets: Array<{ name: string; revenue: number; expense: number }> = [];
      for (let i = -5; i <= 0; i++) {
        const iso = addDaysToIso(todayIso, i);
        const [y, m, d] = iso.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        const dayItems = periodAppointments.filter((a) => a.date === iso);
        const rev = dayItems.reduce((s, a) => s + a.price, 0);
        const exp = dayItems.reduce(
          (s, a) =>
            s +
            calculateTravelCost(a.travelKm || 0, settings.transportMode, settings) +
            calculateHourlyParking(
              a.totalDurationMinutes,
              settings.parkingRatePerHour,
              settings.transportMode,
              a.paidParking
            ),
          0
        );
        buckets.push({
          name: ka.days.weekdaysShort[dt.getDay()],
          revenue: Math.round(rev),
          expense: Math.round(exp),
        });
      }
      return buckets;
    }

    if (period === 'month') {
      return [3, 2, 1, 0].map((weekOffset, idx) => {
        const startDay = weekOffset * 7;
        const endDay = startDay + 7;
        const items = periodAppointments.filter((a) => {
          const diff = daysBetweenIso(a.date, todayIso);
          return diff >= startDay - 2 && diff < endDay;
        });
        const rev = items.reduce((s, a) => s + a.price, 0);
        const exp = items.reduce(
          (s, a) =>
            s +
            calculateTravelCost(a.travelKm || 0, settings.transportMode, settings) +
            calculateHourlyParking(
              a.totalDurationMinutes,
              settings.parkingRatePerHour,
              settings.transportMode,
              a.paidParking
            ),
          0
        );
        return {
          name: `კვ. ${idx + 1}`,
          revenue: Math.round(rev),
          expense: Math.round(exp),
        };
      });
    }

    // Year: last 6 months
    const now = new Date();
    const buckets: Array<{ name: string; revenue: number; expense: number }> = [];
    for (let i = 5; i >= 0; i--) {
      const dt = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const items = periodAppointments.filter((a) => a.date.startsWith(ym));
      const rev = items.reduce((s, a) => s + a.price, 0);
      const exp = items.reduce(
        (s, a) =>
          s +
          calculateTravelCost(a.travelKm || 0, settings.transportMode, settings) +
          calculateHourlyParking(
            a.totalDurationMinutes,
            settings.parkingRatePerHour,
            settings.transportMode,
            a.paidParking
          ),
        0
      );
      buckets.push({
        name: ka.days.monthsShort[dt.getMonth()],
        revenue: Math.round(rev),
        expense: Math.round(exp),
      });
    }
    return buckets;
  }, [period, periodAppointments, todayIso, settings]);

  // City / District revenue breakdown
  const districtBreakdown = useMemo(() => {
    const map = new Map<string, { label: string; revenue: number; isRegion: boolean }>();
    let total = 0;
    for (const apt of periodAppointments) {
      const isTbilisi = apt.city === 'თბილისი';
      const label = isTbilisi
        ? `${apt.city}${apt.district ? ` • ${apt.district}` : ''}`
        : `${apt.city} (${ka.districts.regionTag})`;
      const current = map.get(label) || { label, revenue: 0, isRegion: !isTbilisi };
      current.revenue += apt.price;
      total += apt.price;
      map.set(label, current);
    }

    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue)
      .map((item) => ({
        ...item,
        revenue: Math.round(item.revenue),
        pct: total > 0 ? Math.round((item.revenue / total) * 100) : 0,
      }));
  }, [periodAppointments]);

  const periods: Array<{ id: AnalyticsPeriod; label: string }> = [
    { id: 'week', label: ka.analytics.week },
    { id: 'month', label: ka.analytics.month },
    { id: 'year', label: ka.analytics.year },
  ];

  return (
    <div
      className="space-y-4 touch-pan-y"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Period Segmented Tabs */}
      <div
        role="tablist"
        aria-label="პერიოდის არჩევა"
        className="p-1 rounded-2xl bg-surface-variant border border-outline/60 grid grid-cols-3 gap-1"
      >
        {periods.map((p) => {
          const active = period === p.id;
          return (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setPeriod(p.id)}
              className={`h-10 rounded-xl text-sm font-semibold transition-all ${
                active
                  ? 'bg-surface-card text-on-surface shadow-xs'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {/* Dark Boutique Gradient Net Profit Hero Card */}
      <section className="eko-profit-hero rounded-3xl p-4 sm:p-5 text-[#FAF8F5] shadow-md space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-medium text-[#FAF8F5]/75">
              {ka.analytics.netProfitTitle}
            </div>
            <div className="text-3xl sm:text-4xl font-bold tabular-nums mt-1 tracking-tight">
              {metrics.netProfit.toLocaleString('ka-GE')} {ka.units.gel}
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-[#EAF5EE] text-[#1E4A33] text-xs font-bold tabular-nums shrink-0">
            {metrics.visits} {ka.schedule.kpiVisits}
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="min-w-0 rounded-2xl bg-white/[0.08] border border-white/10 p-2.5 flex flex-col justify-between gap-1.5">
            <div className="flex items-center gap-1 min-w-0 text-[#FAF8F5]/75">
              <Banknote className="w-3.5 h-3.5 text-[#E8B4A6] shrink-0" />
              <span className="text-[10.5px] font-medium leading-tight truncate">
                {ka.analytics.grossRevenue}
              </span>
            </div>
            <div className="text-sm sm:text-base font-bold tabular-nums leading-none truncate">
              {metrics.grossRevenue.toLocaleString('ka-GE')} {ka.units.gel}
            </div>
          </div>

          <div className="min-w-0 rounded-2xl bg-white/[0.08] border border-white/10 p-2.5 flex flex-col justify-between gap-1.5">
            <div className="flex items-center gap-1 min-w-0 text-[#FAF8F5]/75">
              <Fuel className="w-3.5 h-3.5 text-[#F2C79B] shrink-0" />
              <span className="text-[10.5px] font-medium leading-tight truncate">
                {ka.analytics.travelExpenses}
              </span>
            </div>
            <div className="text-sm sm:text-base font-bold tabular-nums leading-none truncate">
              {metrics.travelCost} {ka.units.gel}
            </div>
          </div>

          <div className="min-w-0 rounded-2xl bg-white/[0.08] border border-white/10 p-2.5 flex flex-col justify-between gap-1.5">
            <div className="flex items-center gap-1 min-w-0 text-[#FAF8F5]/75">
              <ParkingCircle className="w-3.5 h-3.5 text-[#B9D8F5] shrink-0" />
              <span className="text-[10.5px] font-medium leading-tight truncate">
                {ka.analytics.parkingExpenses}
              </span>
            </div>
            <div className="text-sm sm:text-base font-bold tabular-nums leading-none truncate">
              {metrics.parkingCost} {ka.units.gel}
            </div>
          </div>
        </div>
      </section>

      {/* Secondary Travel & Fuel KPI Strip */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-2xl bg-surface-card border border-outline p-3">
          <div className="text-[11px] text-on-surface-variant">{ka.analytics.totalVisits}</div>
          <div className="text-lg font-bold text-on-surface tabular-nums mt-0.5">
            {metrics.visits}
          </div>
        </div>
        <div className="rounded-2xl bg-surface-card border border-outline p-3">
          <div className="text-[11px] text-on-surface-variant">{ka.analytics.totalDistance}</div>
          <div className="text-lg font-bold text-on-surface tabular-nums mt-0.5">
            {metrics.totalKm} {ka.units.km}
          </div>
        </div>
        <div className="rounded-2xl bg-surface-card border border-outline p-3">
          <div className="text-[11px] text-on-surface-variant">{ka.analytics.totalFuel}</div>
          <div className="text-lg font-bold text-on-surface tabular-nums mt-0.5">
            {metrics.fuelLiters} {ka.units.liter}
          </div>
        </div>
      </div>

      {/* Recharts Revenue vs Expense Bar Chart */}
      <section className="rounded-3xl bg-surface-card border border-outline p-4 sm:p-5 space-y-4 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-on-surface">{ka.analytics.chartTitle}</h2>
          <div className="flex items-center gap-3 text-xs font-medium text-on-surface-variant">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-primary-deep" />
              {ka.analytics.legendRevenue}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-on-surface-variant/60" />
              {ka.analytics.legendExpense}
            </span>
          </div>
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} barGap={4} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--eko-outline)" />
              <XAxis
                dataKey="name"
                axisLine={false}
                tickLine={false}
                tick={{ fill: 'var(--eko-on-surface-variant)', fontSize: 12, fontWeight: 500 }}
              />
              <YAxis
                axisLine={false}
                tickLine={false}
                tick={{ fill: 'var(--eko-on-surface-variant)', fontSize: 11 }}
              />
              <Tooltip
                cursor={{ fill: 'var(--eko-surface-variant)', opacity: 0.5 }}
                contentStyle={{
                  backgroundColor: 'var(--eko-surface-card)',
                  borderColor: 'var(--eko-outline)',
                  borderRadius: '14px',
                  fontSize: '12px',
                  color: 'var(--eko-on-surface)',
                }}
                formatter={(value, name) => [
                  `${Number(value ?? 0)} ₾`,
                  name === 'revenue' ? ka.analytics.legendRevenue : ka.analytics.legendExpense,
                ]}
              />
              <Bar
                dataKey="revenue"
                fill="var(--eko-primary-deep)"
                radius={[8, 8, 2, 2]}
                maxBarSize={22}
              />
              <Bar
                dataKey="expense"
                fill="var(--eko-on-surface-variant)"
                fillOpacity={0.4}
                radius={[8, 8, 2, 2]}
                maxBarSize={14}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* City & District Revenue Breakdown */}
      <section className="rounded-3xl bg-surface-card border border-outline p-4 sm:p-5 space-y-3.5 shadow-[0_1px_2px_rgba(44,34,30,0.04)]">
        <h2 className="text-base font-bold text-on-surface">
          {ka.analytics.districtBreakdownTitle}
        </h2>

        {districtBreakdown.length === 0 ? (
          <p className="text-sm text-on-surface-variant">{ka.analytics.noDataPeriod}</p>
        ) : (
          <div className="space-y-3.5">
            {districtBreakdown.map((row) => (
              <div key={row.label} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-medium text-on-surface truncate">{row.label}</span>
                  <span className="font-bold text-on-surface tabular-nums shrink-0">
                    {row.revenue} {ka.units.gel} ({row.pct}%)
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-surface-variant overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      row.isRegion ? 'bg-tight' : 'bg-primary-deep'
                    }`}
                    style={{ width: `${Math.max(4, row.pct)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
