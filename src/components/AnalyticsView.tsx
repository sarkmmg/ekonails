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
import { calculateProfitMarginPct } from '../utils/scheduleSummary';
import { getNextSwipePeriod } from '../utils/uiHelpers';
import { getLocalIsoDate } from '../data/sampleData';
import { isDurationUnknown, isPriceUnknown, isTimeUnknown } from '../utils/flexibleBooking';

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
    let tbdPriceVisits = 0;

    for (const apt of periodAppointments) {
      if (isPriceUnknown(apt)) {
        tbdPriceVisits += 1;
      } else {
        grossRevenue += Number(apt.price) || 0;
      }
      if (!isTimeUnknown(apt) && Number.isFinite(apt.travelKm) && apt.travelKm > 0) {
        totalKm += apt.travelKm;
        travelCost += calculateTravelCost(apt.travelKm, settings.transportMode, settings);
      }
      if (!isTimeUnknown(apt) && !isDurationUnknown(apt)) {
        parkingCost += calculateHourlyParking(
          apt.totalDurationMinutes,
          settings.parkingRatePerHour,
          settings.transportMode,
          apt.paidParking
        );
      }
    }

    const netProfit = grossRevenue > 0 ? grossRevenue - travelCost - parkingCost : 0;
    const fuelLiters = calculateFuelLiters(totalKm, settings);

    return {
      visits: periodAppointments.length,
      tbdPriceVisits,
      grossRevenue: Math.round(grossRevenue),
      travelCost: Math.round(travelCost),
      parkingCost: Math.round(parkingCost),
      netProfit: Math.round(netProfit),
      totalKm: Math.round(totalKm * 10) / 10,
      fuelLiters,
    };
  }, [periodAppointments, settings]);

  const sumSafeRevenue = (items: Appointment[]) =>
    items.reduce((s, a) => s + (isPriceUnknown(a) ? 0 : Number(a.price) || 0), 0);

  const sumSafeExpense = (items: Appointment[]) =>
    items.reduce((s, a) => {
      if (isTimeUnknown(a)) return s;
      const travel =
        Number.isFinite(a.travelKm) && a.travelKm > 0
          ? calculateTravelCost(a.travelKm, settings.transportMode, settings)
          : 0;
      const park = isDurationUnknown(a)
        ? 0
        : calculateHourlyParking(
            a.totalDurationMinutes,
            settings.parkingRatePerHour,
            settings.transportMode,
            a.paidParking
          );
      return s + travel + park;
    }, 0);

  // Chart buckets matching Week (6-7 days), Month (4 weeks), or Year (6 recent months)
  const chartData = useMemo(() => {
    if (period === 'week') {
      const buckets: Array<{ name: string; revenue: number; expense: number }> = [];
      for (let i = -5; i <= 0; i++) {
        const iso = addDaysToIso(todayIso, i);
        const [y, m, d] = iso.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        const dayItems = periodAppointments.filter((a) => a.date === iso);
        buckets.push({
          name: ka.days.weekdaysShort[dt.getDay()],
          revenue: Math.round(sumSafeRevenue(dayItems)),
          expense: Math.round(sumSafeExpense(dayItems)),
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
        return {
          name: `კვ. ${idx + 1}`,
          revenue: Math.round(sumSafeRevenue(items)),
          expense: Math.round(sumSafeExpense(items)),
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
      buckets.push({
        name: ka.days.monthsShort[dt.getMonth()],
        revenue: Math.round(sumSafeRevenue(items)),
        expense: Math.round(sumSafeExpense(items)),
      });
    }
    return buckets;
  }, [period, periodAppointments, todayIso, settings]);

  const profitMarginPct = useMemo(
    () => calculateProfitMarginPct(metrics.grossRevenue, metrics.netProfit),
    [metrics.grossRevenue, metrics.netProfit]
  );

  // City / District revenue breakdown
  const districtBreakdown = useMemo(() => {
    const map = new Map<string, { label: string; revenue: number; visits: number; isRegion: boolean }>();
    let total = 0;
    for (const apt of periodAppointments) {
      const isTbilisi = apt.city === 'თბილისი';
      const label = isTbilisi
        ? `${apt.city}${apt.district ? ` · ${apt.district}` : ''}`
        : `${apt.city} (${ka.districts.regionTag})`;
      const current = map.get(label) || { label, revenue: 0, visits: 0, isRegion: !isTbilisi };
      current.visits += 1;
      if (!isPriceUnknown(apt)) {
        const p = Number(apt.price) || 0;
        current.revenue += p;
        total += p;
      }
      map.set(label, current);
    }

    return Array.from(map.values())
      .sort((a, b) => b.revenue - a.revenue || b.visits - a.visits)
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
      className="space-y-4 md:space-y-5 touch-pan-y"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Desktop Header + Period Selector (md+ ONLY) */}
      <div className="hidden md:flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-bold tracking-tight text-on-surface leading-tight">
            ფინანსური სტატისტიკა
          </h1>
          <p className="text-[13px] text-on-surface-variant mt-0.5 tabular-nums">
            {metrics.visits} {ka.schedule.kpiVisits}
            {metrics.tbdPriceVisits > 0 ? ` (+${metrics.tbdPriceVisits} დასაზუსტებელი)` : ''} •{' '}
            {metrics.totalKm} {ka.units.km} • {metrics.fuelLiters} {ka.units.liter}
          </p>
        </div>
        <div
          role="tablist"
          aria-label="პერიოდის არჩევა"
          className="p-1 rounded-xl bg-surface-card border border-outline grid grid-cols-3 gap-1 w-60 lg:w-64"
        >
          {periods.map((p) => {
            const active = period === p.id;
            return (
              <button
                key={`desk-${p.id}`}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setPeriod(p.id)}
                className={`h-8 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-[#9E5242] text-white shadow-xs'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mobile Period Segmented Tabs (< md only — unchanged) */}
      <div
        role="tablist"
        aria-label="პერიოდის არჩევა"
        className="md:hidden p-1 rounded-2xl bg-surface-variant border border-outline/60 grid grid-cols-3 gap-1"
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

      {/* DESKTOP Full-Width Dark Espresso Hero Card (md+ ONLY) */}
      <section
        aria-label="ანალიტიკის მთავარი მაჩვენებლები"
        className="hidden md:flex flex-wrap lg:flex-nowrap items-center justify-between gap-5 lg:gap-8 rounded-2xl bg-[#33221C] text-white p-5 lg:p-6 shadow-sm"
      >
        {/* Left: სუფთა მოგება ₾ + soft green % profit-margin pill */}
        <div className="min-w-0">
          <div className="text-xs font-medium text-white/70">{ka.analytics.netProfitTitle}</div>
          <div className="flex flex-wrap items-baseline gap-3 mt-1.5">
            <span className="text-3xl lg:text-4xl font-bold tabular-nums tracking-tight leading-none">
              {metrics.netProfit.toLocaleString('ka-GE')} {ka.units.gel}
            </span>
            <span className="px-2.5 py-1 rounded-full bg-[#EAF5EE] text-[#1E4A33] text-xs font-bold tabular-nums">
              {profitMarginPct}% მარჟა
            </span>
            {metrics.tbdPriceVisits > 0 && (
              <span className="px-2.5 py-1 rounded-full bg-white/15 text-white/90 text-xs font-semibold tabular-nums">
                +{metrics.tbdPriceVisits} დასაზუსტებელი
              </span>
            )}
          </div>
        </div>

        {/* Right: 3 crisp columns (შემოსავალი | საწვავი/გზა | პარკინგი) */}
        <div className="grid grid-cols-3 gap-5 lg:gap-8 shrink-0 lg:border-l lg:border-white/15 lg:pl-8">
          <div>
            <div className="flex items-center gap-1.5 text-xs text-white/70">
              <Banknote className="w-3.5 h-3.5 text-[#E8B4A6]" />
              <span>{ka.analytics.grossRevenue}</span>
            </div>
            <div className="text-xl font-bold tabular-nums mt-1">
              {metrics.grossRevenue.toLocaleString('ka-GE')} {ka.units.gel}
            </div>
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-xs text-white/70">
              <Fuel className="w-3.5 h-3.5 text-[#F2C79B]" />
              <span>{ka.analytics.travelExpenses}</span>
            </div>
            <div className="text-xl font-bold tabular-nums mt-1">
              {metrics.travelCost} {ka.units.gel}
            </div>
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-xs text-white/70">
              <ParkingCircle className="w-3.5 h-3.5 text-[#B9D8F5]" />
              <span>{ka.analytics.parkingExpenses}</span>
            </div>
            <div className="text-xl font-bold tabular-nums mt-1">
              {metrics.parkingCost} {ka.units.gel}
            </div>
          </div>
        </div>
      </section>

      {/* Mobile Dark Boutique Gradient Net Profit Hero Card (< md only — unchanged) */}
      <section className="md:hidden eko-profit-hero rounded-3xl p-4 sm:p-5 text-[#FAF8F5] shadow-md space-y-4">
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

      {/* Mobile Secondary Travel & Fuel KPI Strip (< md only — unchanged) */}
      <div className="md:hidden grid grid-cols-3 gap-2.5">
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

      {/* 2-Column Grid Below on Desktop (md:grid-cols-2): Left Revenue vs Expense Chart | Right District Progress Bars */}
      <div className="space-y-4 md:space-y-0 md:grid md:grid-cols-2 md:gap-4 lg:gap-5 md:items-stretch">
        {/* Left: Recharts Revenue vs Expense Bar Chart */}
        <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 space-y-4 flex flex-col min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-on-surface">{ka.analytics.chartTitle}</h2>
            <div className="flex items-center gap-3 text-xs font-medium text-on-surface-variant">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#9E5242]" />
                {ka.analytics.legendRevenue}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-on-surface-variant/60" />
                {ka.analytics.legendExpense}
              </span>
            </div>
          </div>

          <div className="h-56 md:h-[280px] lg:h-[300px] w-full flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                barGap={6}
                margin={{ top: 8, right: 8, left: -18, bottom: 0 }}
              >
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
                  maxBarSize={28}
                />
                <Bar
                  dataKey="expense"
                  fill="var(--eko-on-surface-variant)"
                  fillOpacity={0.4}
                  radius={[8, 8, 2, 2]}
                  maxBarSize={18}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Right: City & District Revenue Breakdown */}
        <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 space-y-4 min-w-0">
          <h2 className="text-base font-bold text-on-surface">
            {ka.analytics.districtBreakdownTitle}
          </h2>

          {districtBreakdown.length === 0 ? (
            <p className="text-sm text-on-surface-variant">{ka.analytics.noDataPeriod}</p>
          ) : (
            <div className="space-y-3.5">
              {districtBreakdown.map((row) => (
                <div key={row.label} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                    <span className="font-medium text-on-surface truncate">{row.label}</span>
                    <span className="font-bold text-on-surface tabular-nums shrink-0">
                      {row.revenue > 0 ? (
                        <>
                          {row.revenue} {ka.units.gel}{' '}
                          <span className="text-on-surface-variant font-semibold">({row.pct}%)</span>
                        </>
                      ) : (
                        <span className="text-on-surface-variant font-semibold">
                          {row.visits} ვიზიტი · დასაზუსტებელი
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-surface-variant overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        row.isRegion ? 'bg-tight' : 'bg-[#9E5242] dark:bg-[#C46F5C]'
                      }`}
                      style={{ width: `${Math.max(5, row.pct)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
