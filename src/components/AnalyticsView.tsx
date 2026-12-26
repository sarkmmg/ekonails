import React, { useMemo, useRef, useState } from 'react';
import { Banknote, Fuel, ParkingCircle, Plus, Receipt, Trash2, X } from 'lucide-react';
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
import { SharedExpenseRecord } from '../services/firebase';
import { ka } from '../locales/ka';
import {
  addDaysToIso,
  calculateFuelLiters,
  daysBetweenIso,
} from '../utils/scheduling';
import {
  buildDailyScheduleMetrics,
  calculateProfitMarginPct,
} from '../utils/scheduleSummary';
import { getNextSwipePeriod } from '../utils/uiHelpers';
import { getLocalIsoDate } from '../data/sampleData';
import { isPriceUnknown } from '../utils/flexibleBooking';

type ExpenseCategory = SharedExpenseRecord['category'];

const EXPENSE_CATEGORY_OPTIONS: Array<{ id: ExpenseCategory; label: string }> = [
  { id: 'supplies', label: 'მასალები' },
  { id: 'fuel', label: 'საწვავი' },
  { id: 'parking', label: 'პარკინგი' },
  { id: 'taxi', label: 'ტაქსი' },
  { id: 'transit', label: 'ტრანსპორტი' },
  { id: 'other', label: 'სხვა' },
];

const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  supplies: 'მასალები',
  fuel: 'საწვავი',
  parking: 'პარკინგი',
  taxi: 'ტაქსი',
  transit: 'ტრანსპორტი',
  other: 'სხვა',
};

interface AnalyticsViewProps {
  appointments: Appointment[];
  settings: UserSettings;
  expenses?: SharedExpenseRecord[];
  onSaveExpense?: (expense: {
    date: string;
    category: ExpenseCategory;
    amount: number;
    note: string;
  }) => Promise<void> | void;
  onDeleteExpense?: (expenseId: string) => Promise<void> | void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  appointments,
  settings,
  expenses = [],
  onSaveExpense,
  onDeleteExpense,
}) => {
  const [period, setPeriod] = useState<AnalyticsPeriod>('week');
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const todayIso = getLocalIsoDate(0);

  // Studio Expense form state
  const [isExpenseFormOpen, setIsExpenseFormOpen] = useState(false);
  const [expDate, setExpDate] = useState(todayIso);
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('supplies');
  const [expAmount, setExpAmount] = useState('');
  const [expNote, setExpNote] = useState('');
  const [savingExpense, setSavingExpense] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(null);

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

  // Unified non-overlapping date range shared by KPIs, charts, district breakdown, and studio expenses
  const yearWindowMonths = useMemo(() => {
    const [y, m] = todayIso.split('-').map(Number);
    const months: Array<{ ym: string; label: string }> = [];
    for (let i = 11; i >= 0; i--) {
      const dt = new Date(y, m - 1 - i, 1);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      months.push({ ym, label: ka.days.monthsShort[dt.getMonth()] });
    }
    return months;
  }, [todayIso]);

  const isDateInPeriod = useMemo(() => {
    const yearStartIso = `${yearWindowMonths[0]?.ym || todayIso.slice(0, 7)}-01`;
    return (isoDate: string): boolean => {
      if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return false;
      if (period === 'week') {
        const diff = daysBetweenIso(isoDate, todayIso);
        return diff >= 0 && diff <= 6;
      }
      if (period === 'month') {
        const diff = daysBetweenIso(isoDate, todayIso);
        return diff >= 0 && diff <= 27;
      }
      return isoDate >= yearStartIso && isoDate <= todayIso;
    };
  }, [period, todayIso, yearWindowMonths]);

  const periodAppointments = useMemo(
    () => appointments.filter((a) => a.status !== 'cancelled' && isDateInPeriod(a.date)),
    [appointments, isDateInPeriod]
  );

  const periodExpenses = useMemo(
    () =>
      expenses
        .filter((e) => isDateInPeriod(e.date))
        .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)),
    [expenses, isDateInPeriod]
  );

  const metrics = useMemo(() => {
    let grossRevenue = 0;
    let travelCost = 0;
    let parkingCost = 0;
    let totalKm = 0;
    let tbdPriceVisits = 0;

    const byDate = new Map<string, Appointment[]>();
    for (const apt of periodAppointments) {
      if (isPriceUnknown(apt)) {
        tbdPriceVisits += 1;
      } else {
        grossRevenue += Number(apt.price) || 0;
      }
      const list = byDate.get(apt.date) || [];
      list.push(apt);
      byDate.set(apt.date, list);
    }

    byDate.forEach((dayApts) => {
      const { summary } = buildDailyScheduleMetrics(dayApts, settings);
      totalKm += summary.totalDistanceKm;
      travelCost += summary.travelCost;
      parkingCost += summary.parkingCost;
    });

    const studioExpenses = periodExpenses.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const totalExpenses = travelCost + parkingCost + studioExpenses;
    const netProfit = grossRevenue - totalExpenses;
    const fuelLiters = calculateFuelLiters(totalKm, settings);

    return {
      visits: periodAppointments.length,
      tbdPriceVisits,
      grossRevenue: Math.round(grossRevenue),
      travelCost: Math.round(travelCost),
      parkingCost: Math.round(parkingCost),
      studioExpenses: Math.round(studioExpenses),
      netProfit: Math.round(netProfit),
      totalKm: Math.round(totalKm * 10) / 10,
      fuelLiters,
    };
  }, [periodAppointments, periodExpenses, settings]);

  const sumSafeRevenue = (items: Appointment[]) =>
    items.reduce((s, a) => s + (isPriceUnknown(a) ? 0 : Number(a.price) || 0), 0);

  const sumSafeVisitExpense = (items: Appointment[]) => {
    const byDate = new Map<string, Appointment[]>();
    for (const a of items) {
      const list = byDate.get(a.date) || [];
      list.push(a);
      byDate.set(a.date, list);
    }
    let total = 0;
    byDate.forEach((dayApts) => {
      const { summary } = buildDailyScheduleMetrics(dayApts, settings);
      total += summary.travelCost + summary.parkingCost;
    });
    return total;
  };

  const sumStudioExpense = (items: SharedExpenseRecord[]) =>
    items.reduce((s, e) => s + (Number(e.amount) || 0), 0);

  // Chart buckets aligned 1:1 with KPI period: Week (7 days), Month (4 non-overlapping 7-day weeks), Year (12 months)
  const chartData = useMemo(() => {
    if (period === 'week') {
      const buckets: Array<{ name: string; revenue: number; expense: number }> = [];
      for (let i = -6; i <= 0; i++) {
        const iso = addDaysToIso(todayIso, i);
        const [y, m, d] = iso.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        const dayItems = periodAppointments.filter((a) => a.date === iso);
        const dayStudioExp = periodExpenses.filter((e) => e.date === iso);
        buckets.push({
          name: ka.days.weekdaysShort[dt.getDay()],
          revenue: Math.round(sumSafeRevenue(dayItems)),
          expense: Math.round(sumSafeVisitExpense(dayItems) + sumStudioExpense(dayStudioExp)),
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
          return diff >= startDay && diff < endDay;
        });
        const expItems = periodExpenses.filter((e) => {
          const diff = daysBetweenIso(e.date, todayIso);
          return diff >= startDay && diff < endDay;
        });
        return {
          name: `კვ. ${idx + 1}`,
          revenue: Math.round(sumSafeRevenue(items)),
          expense: Math.round(sumSafeVisitExpense(items) + sumStudioExpense(expItems)),
        };
      });
    }

    return yearWindowMonths.map(({ ym, label }) => {
      const items = periodAppointments.filter((a) => a.date.startsWith(ym));
      const expItems = periodExpenses.filter((e) => e.date.startsWith(ym));
      return {
        name: label,
        revenue: Math.round(sumSafeRevenue(items)),
        expense: Math.round(sumSafeVisitExpense(items) + sumStudioExpense(expItems)),
      };
    });
  }, [period, periodAppointments, periodExpenses, todayIso, settings, yearWindowMonths]);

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

  const handleSubmitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveExpense || savingExpense) return;
    const numericAmount = Number(expAmount.replace(',', '.').trim());
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 100000) return;
    const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(expDate) ? expDate : todayIso;
    setSavingExpense(true);
    try {
      await onSaveExpense({
        date: cleanDate,
        category: expCategory,
        amount: Math.round(numericAmount * 100) / 100,
        note: expNote.trim().slice(0, 300),
      });
      setExpAmount('');
      setExpNote('');
      setExpDate(todayIso);
      setIsExpenseFormOpen(false);
    } finally {
      setSavingExpense(false);
    }
  };

  const handleConfirmDeleteExpense = async (expenseId: string) => {
    if (!onDeleteExpense || deletingExpenseId) return;
    setDeletingExpenseId(expenseId);
    try {
      await onDeleteExpense(expenseId);
      setConfirmDeleteId(null);
    } finally {
      setDeletingExpenseId(null);
    }
  };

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

      {/* Mobile Period Segmented Tabs (< md only) */}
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

        {/* Right: 4 crisp columns (შემოსავალი | საწვავი/გზა | პარკინგი | სტუდიის ხარჯი) */}
        <div className="grid grid-cols-4 gap-5 lg:gap-7 shrink-0 lg:border-l lg:border-white/15 lg:pl-7">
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

          <div>
            <div className="flex items-center gap-1.5 text-xs text-white/70">
              <Receipt className="w-3.5 h-3.5 text-[#F5C6D6]" />
              <span>სტუდიის ხარჯი</span>
            </div>
            <div className="text-xl font-bold tabular-nums mt-1">
              {metrics.studioExpenses.toLocaleString('ka-GE')} {ka.units.gel}
            </div>
          </div>
        </div>
      </section>

      {/* Mobile Dark Boutique Gradient Net Profit Hero Card (< md only) */}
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

        <div className="grid grid-cols-2 gap-2">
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
              <Receipt className="w-3.5 h-3.5 text-[#F5C6D6] shrink-0" />
              <span className="text-[10.5px] font-medium leading-tight truncate">
                სტუდიის ხარჯი
              </span>
            </div>
            <div className="text-sm sm:text-base font-bold tabular-nums leading-none truncate">
              {metrics.studioExpenses.toLocaleString('ka-GE')} {ka.units.gel}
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

      {/* Mobile Secondary Travel & Fuel KPI Strip (< md only) */}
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
                  tick={{ fill: 'var(--eko-on-surface-variant)', fontSize: 11, fontWeight: 500 }}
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

      {/* Shared Studio Expenses (Firestore `expenses` collection — live sync across Admin & Super Admin) */}
      <section className="rounded-3xl md:rounded-2xl bg-surface-card border border-outline p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-on-surface flex items-center gap-2">
              <Receipt className="w-4 h-4 text-primary-deep shrink-0" />
              <span>სტუდიის ხარჯები</span>
              <span className="px-2 py-0.5 rounded-full bg-surface-variant text-on-surface-variant text-xs font-semibold tabular-nums">
                {metrics.studioExpenses.toLocaleString('ka-GE')} {ka.units.gel}
              </span>
            </h2>
            <p className="text-xs text-on-surface-variant mt-0.5">
              მასალები, საწვავი, პარკინგი და სხვა ხარჯები — სინქრონულია ყველა ადმინისთვის და აკლდება წმინდა მოგებას
            </p>
          </div>
          {onSaveExpense && (
            <button
              type="button"
              onClick={() => setIsExpenseFormOpen((prev) => !prev)}
              className="h-9 px-3.5 rounded-xl bg-primary-deep text-on-primary-deep text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 hover:opacity-95 transition-opacity shrink-0"
            >
              {isExpenseFormOpen ? (
                <>
                  <X className="w-4 h-4" />
                  <span>დახურვა</span>
                </>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>ხარჯის დამატება</span>
                </>
              )}
            </button>
          )}
        </div>

        {isExpenseFormOpen && onSaveExpense && (
          <form
            onSubmit={handleSubmitExpense}
            className="rounded-2xl bg-surface-variant/60 border border-outline/70 p-3.5 sm:p-4 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-on-surface-variant">თარიღი</span>
                <input
                  type="date"
                  required
                  value={expDate}
                  onChange={(e) => setExpDate(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-surface-card border border-outline text-sm text-on-surface"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-on-surface-variant">კატეგორია</span>
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                  className="w-full h-10 px-3 rounded-xl bg-surface-card border border-outline text-sm text-on-surface"
                >
                  {EXPENSE_CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-on-surface-variant">თანხა (₾)</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min="0.1"
                  max="100000"
                  step="0.5"
                  required
                  placeholder="მაგ. 45"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-surface-card border border-outline text-sm text-on-surface tabular-nums"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-on-surface-variant">
                შენიშვნა (არასავალდებულო)
              </span>
              <input
                type="text"
                maxLength={300}
                placeholder="მაგ. გელ-ლაქები, ბაზა, ფილები..."
                value={expNote}
                onChange={(e) => setExpNote(e.target.value)}
                className="w-full h-10 px-3 rounded-xl bg-surface-card border border-outline text-sm text-on-surface"
              />
            </label>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingExpense}
                onClick={() => setIsExpenseFormOpen(false)}
                className="h-9 px-3.5 rounded-xl bg-surface-card border border-outline text-xs sm:text-sm font-semibold text-on-surface"
              >
                {ka.common.cancel}
              </button>
              <button
                type="submit"
                disabled={savingExpense || !expAmount.trim() || Number(expAmount) <= 0}
                className="h-9 px-4 rounded-xl bg-primary-deep text-on-primary-deep text-xs sm:text-sm font-semibold disabled:opacity-50"
              >
                {savingExpense ? ka.common.loading : 'შენახვა'}
              </button>
            </div>
          </form>
        )}

        {periodExpenses.length === 0 ? (
          <p className="text-sm text-on-surface-variant">
            არჩეულ პერიოდში სტუდიის დამატებითი ხარჯი არ არის დაფიქსირებული.
          </p>
        ) : (
          <div className="divide-y divide-outline/60">
            {periodExpenses.map((exp) => {
              const isConfirming = confirmDeleteId === exp.id;
              const isDeleting = deletingExpenseId === exp.id;
              return (
                <div
                  key={exp.id}
                  className="py-2.5 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-lg bg-surface-variant text-on-surface text-xs font-semibold">
                        {EXPENSE_CATEGORY_LABELS[exp.category] || exp.category}
                      </span>
                      <span className="text-xs text-on-surface-variant tabular-nums">
                        {exp.date}
                      </span>
                    </div>
                    {exp.note && (
                      <p className="text-xs sm:text-sm text-on-surface mt-1 break-words">
                        {exp.note}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-bold text-on-surface tabular-nums">
                      -{Math.round(Number(exp.amount) || 0).toLocaleString('ka-GE')} {ka.units.gel}
                    </span>

                    {onDeleteExpense &&
                      (isConfirming ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => handleConfirmDeleteExpense(exp.id)}
                            className="h-8 px-2.5 rounded-lg bg-conflict text-white text-xs font-semibold"
                          >
                            {isDeleting ? '...' : 'წაშლა'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-8 px-2 rounded-lg bg-surface-variant text-on-surface text-xs font-semibold"
                          >
                            არა
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(exp.id)}
                          aria-label="ხარჯის წაშლა"
                          className="p-2 rounded-lg text-on-surface-variant hover:text-conflict hover:bg-conflict-container/40 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
