import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  MessageSquare,
  Minus,
  Pencil,
  Phone,
  Plus,
  ShoppingBag,
  Sparkles,
  Trash2,
  User as UserIcon,
  X,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { CustomerProfile, PublicBooking, PublicBookingStatus, PublicSiteSettings } from '../types';
import { getLocalIsoDate } from '../data/sampleData';
import { normalizeGeorgianPhone, sanitizePublicSitePermissions } from '../utils/cmsUtils';
import { formatDurationKa } from '../utils/scheduling';
import {
  PublicAvailabilityState,
  PublicCartItem,
  PublicVisitScheduleChoice,
  checkCustomerProfileBookingReadiness,
  computeFreeSlotsForDuration,
  findNextAvailableIsoDate,
  groupCartItemsIntoVisits,
} from '../utils/publicAvailability';
import { TouchDatePicker, TouchTimePicker, formatGeorgianDateShort } from './TouchDateTimePickers';
import { SmartAddressPicker } from './SmartAddressPicker';

const BOOKING_STATUS_META: Record<
  PublicBookingStatus,
  { label: string; cls: string }
> = {
  pending: {
    label: 'მოლოდინშია',
    cls: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800',
  },
  confirmed: {
    label: 'დადასტურებულია',
    cls: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800',
  },
  modified: {
    label: '✏️ კორექტირებულია',
    cls: 'bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-950/50 dark:text-violet-200 dark:border-violet-800',
  },
  completed: {
    label: 'შესრულებულია',
    cls: 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-800',
  },
  rejected: {
    label: 'უარყოფილია',
    cls: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-800',
  },
  cancelled: {
    label: 'გაუქმებულია',
    cls: 'bg-stone-200 text-stone-700 border-stone-300 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700',
  },
};

export interface PublicSmartOrdersSectionProps {
  firebaseUser: User | null;
  customerProfile: CustomerProfile | null;
  siteSettings: PublicSiteSettings;
  publicAvailability: PublicAvailabilityState;
  cartItems: PublicCartItem[];
  step: 'cart' | 'schedule';
  onStepChange: (step: 'cart' | 'schedule') => void;
  onUpdateItemQty: (serviceId: string, visitGroupId: string, delta: number) => void;
  onRemoveItem: (serviceId: string, visitGroupId: string) => void;
  onSplitItemToNewDay: (serviceId: string, visitGroupId: string) => void;
  onMergeItemToFirstGroup: (serviceId: string, visitGroupId: string) => void;
  onClearCart: () => void;
  myBookings: PublicBooking[];
  hiddenOrderIdsOnMain?: string[];
  hiddenOrderIdsByCustomer?: string[];
  onDismissOrderFromMain?: (bookingId: string) => void;
  onOpenCabinetOrders?: () => void;
  onSubmitPublicBooking: (params: {
    serviceId: string;
    serviceName: string;
    servicePrice: number;
    durationMinutes?: number;
    date: string;
    time: string;
    timeUnknown: boolean;
    city: string;
    district: string;
    address: string;
    note: string;
    guestName?: string;
    guestPhone?: string;
  }) => Promise<void>;
  onCancelPublicBooking: (bookingId: string) => Promise<void>;
  onOpenAuthModal: () => void;
  onRequestProfileCompletion: (reasonMessage?: string) => void;
}

export const PublicSmartOrdersSection: React.FC<PublicSmartOrdersSectionProps> = ({
  firebaseUser,
  customerProfile,
  siteSettings,
  publicAvailability,
  cartItems,
  step,
  onStepChange,
  onUpdateItemQty,
  onRemoveItem,
  onSplitItemToNewDay,
  onMergeItemToFirstGroup,
  onClearCart,
  myBookings,
  hiddenOrderIdsOnMain = [],
  hiddenOrderIdsByCustomer = [],
  onDismissOrderFromMain,
  onOpenCabinetOrders,
  onSubmitPublicBooking,
  onCancelPublicBooking,
  onOpenAuthModal,
  onRequestProfileCompletion,
}) => {
  const todayIso = useMemo(() => getLocalIsoDate(0), []);
  const restDaysSet = useMemo(
    () => new Set(publicAvailability.restDays || []),
    [publicAvailability.restDays]
  );
  const defaultOpenDate = useMemo(
    () => findNextAvailableIsoDate(getLocalIsoDate(1), publicAvailability.restDays || []),
    [publicAvailability.restDays]
  );
  const nowMinutes = useMemo(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  }, []);

  const visitGroups = useMemo(() => groupCartItemsIntoVisits(cartItems), [cartItems]);
  const totalCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );
  const totalDuration = useMemo(
    () => visitGroups.reduce((sum, g) => sum + g.totalDurationMinutes, 0),
    [visitGroups]
  );
  const totalPrice = useMemo(
    () => visitGroups.reduce((sum, g) => sum + g.totalPrice, 0),
    [visitGroups]
  );

  // Per-visit-group scheduling state
  const [groupSchedules, setGroupSchedules] = useState<Record<string, PublicVisitScheduleChoice>>({});
  const [selectedDayByGroup, setSelectedDayByGroup] = useState<Record<string, string>>({});
  const [customPickerOpenByGroup, setCustomPickerOpenByGroup] = useState<Record<string, boolean>>({});

  // Note + optional guest fields
  const [note, setNote] = useState('');
  const [guestName, setGuestName] = useState('');
  const [guestPhone, setGuestPhone] = useState('');
  const [guestCity, setGuestCity] = useState('თბილისი');
  const [guestDistrict, setGuestDistrict] = useState('');
  const [guestAddress, setGuestAddress] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const profileReadiness = useMemo(
    () => checkCustomerProfileBookingReadiness(customerProfile),
    [customerProfile]
  );

  // Precompute free-slot suggestions per visit group
  const freeDaysByGroup = useMemo(() => {
    const map: Record<string, ReturnType<typeof computeFreeSlotsForDuration>> = {};
    for (const group of visitGroups) {
      map[group.groupId] = computeFreeSlotsForDuration(
        publicAvailability,
        group.totalDurationMinutes,
        todayIso,
        {
          daysAhead: 14,
          stepMinutes: 30,
          travelBufferMinutes: 15,
          nowMinutes,
          maxSlotsPerDay: 8,
        }
      );
    }
    return map;
  }, [visitGroups, publicAvailability, todayIso, nowMinutes]);

  // Ensure every active visit group gets an initial smart default slot (preferring distinct days when split!)
  useEffect(() => {
    if (visitGroups.length === 0) return;
    setGroupSchedules((prev) => {
      let changed = false;
      const next = { ...prev };
      const usedDates = new Set<string>();

      for (const group of visitGroups) {
        const existing = next[group.groupId];
        if (existing && existing.date && !restDaysSet.has(existing.date)) {
          usedDates.add(existing.date);
          continue;
        }
        const days = freeDaysByGroup[group.groupId] || [];
        const preferredDay =
          days.find((d) => !usedDates.has(d.date) && !restDaysSet.has(d.date)) ||
          days.find((d) => !restDaysSet.has(d.date));
        if (preferredDay && preferredDay.slots[0]) {
          next[group.groupId] = {
            date: preferredDay.date,
            time: preferredDay.slots[0].time,
            timeUnknown: false,
          };
          usedDates.add(preferredDay.date);
        } else {
          next[group.groupId] = {
            date: defaultOpenDate,
            time: '',
            timeUnknown: true,
          };
          usedDates.add(defaultOpenDate);
        }
        changed = true;
      }

      return changed ? next : prev;
    });

    setSelectedDayByGroup((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const group of visitGroups) {
        const days = freeDaysByGroup[group.groupId] || [];
        if (!next[group.groupId] || !days.some((d) => d.date === next[group.groupId])) {
          if (days[0]) {
            next[group.groupId] = days[0].date;
            changed = true;
          }
        }
      }
      return changed ? next : prev;
    });
  }, [visitGroups, freeDaysByGroup, restDaysSet, defaultOpenDate]);

  const updateGroupSchedule = (groupId: string, patch: Partial<PublicVisitScheduleChoice>) => {
    setGroupSchedules((prev) => {
      const current = prev[groupId] || {
        date: defaultOpenDate,
        time: '',
        timeUnknown: true,
      };
      return {
        ...prev,
        [groupId]: { ...current, ...patch },
      };
    });
  };

  const handleSubmitOrders = async () => {
    setSubmitError(null);
    setSubmitSuccess(null);

    if (visitGroups.length === 0) {
      setSubmitError('კალათა ცარიელია — გთხოვთ აირჩიოთ პროცედურა.');
      return;
    }

    // Auth / Profile Completeness Gate
    if (!firebaseUser) {
      if (!siteSettings.allowGuestBooking) {
        onOpenAuthModal();
        return;
      }
      if (!guestName.trim()) {
        setSubmitError('გთხოვთ მიუთითოთ თქვენი სახელი და გვარი.');
        return;
      }
      if (!normalizeGeorgianPhone(guestPhone).valid) {
        setSubmitError('აუცილებელია ქართული მობილურის ნომერი (5XX XX XX XX).');
        return;
      }
      if (!guestCity.trim() || !guestAddress.trim()) {
        setSubmitError('გთხოვთ მიუთითოთ ქალაქი და მისამართი.');
        return;
      }
    } else if (!profileReadiness.complete) {
      const msg =
        'შეკვეთის გასაგზავნად აკლია მისამართი ან ტელეფონის ნომერი — გთხოვთ შეავსოთ პროფილში';
      setSubmitError(msg);
      onRequestProfileCompletion(msg);
      return;
    }

    // Enforce restDays block across all visit groups before submission
    for (const group of visitGroups) {
      const resolvedDate = (groupSchedules[group.groupId]?.date || defaultOpenDate).trim();
      if (restDaysSet.has(resolvedDate)) {
        setSubmitError(
          `არჩეული თარიღი (${formatGeorgianDateShort(resolvedDate)}) დასვენების დღეა — გთხოვთ აირჩიოთ სხვა სამუშაო დღე.`
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const cityVal = firebaseUser ? (customerProfile?.city || '').trim() : guestCity.trim();
      const districtVal = firebaseUser
        ? (customerProfile?.district || '').trim()
        : guestDistrict.trim();
      const addressVal = firebaseUser
        ? (customerProfile?.address || '').trim()
        : guestAddress.trim();
      const profileNote = firebaseUser ? (customerProfile?.note || '').trim() : '';

      for (let i = 0; i < visitGroups.length; i += 1) {
        const group = visitGroups[i];
        const sched = groupSchedules[group.groupId] || {
          date: defaultOpenDate,
          time: '',
          timeUnknown: true,
        };
        const durationNote = `ხანგრძლივობა: ~${group.totalDurationMinutes} წთ`;
        const splitTag =
          visitGroups.length > 1 ? `ვიზიტი ${i + 1}/${visitGroups.length}` : '';
        const combinedNote = [note.trim(), profileNote, durationNote, splitTag]
          .filter(Boolean)
          .join(' · ')
          .slice(0, 500);

        await onSubmitPublicBooking({
          serviceId: group.primaryServiceId,
          serviceName: group.serviceSummary,
          servicePrice: group.totalPrice,
          durationMinutes: group.totalDurationMinutes,
          date: sched.date || defaultOpenDate,
          time: sched.timeUnknown ? '' : sched.time,
          timeUnknown: sched.timeUnknown || !sched.time,
          city: cityVal || 'თბილისი',
          district: districtVal,
          address: addressVal,
          note: combinedNote,
          guestName: firebaseUser ? undefined : guestName.trim(),
          guestPhone: firebaseUser ? undefined : guestPhone.trim(),
        });
      }

      onClearCart();
      setNote('');
      onStepChange('cart');
      setSubmitSuccess(
        visitGroups.length > 1
          ? `${visitGroups.length} შეკვეთა წარმატებით გაიგზავნა! ეკო მალე დაგიკავშირდებათ დასადასტურებლად.`
          : 'თქვენი შეკვეთა წარმატებით გაიგზავნა! ეკო მალე დაგიკავშირდებათ დასადასტურებლად.'
      );
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'შეკვეთის გაგზავნა ვერ მოხერხდა. გთხოვთ სცადოთ ხელახლა.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelOrder = async (bookingId: string) => {
    setCancellingId(bookingId);
    try {
      await onCancelPublicBooking(bookingId);
    } finally {
      setCancellingId(null);
    }
  };

  const savedAddressSummary = useMemo(() => {
    if (!customerProfile) return '';
    return [customerProfile.city, customerProfile.district, customerProfile.address]
      .filter((v) => v && v.trim())
      .join(', ');
  }, [customerProfile]);

  const hiddenOnMainSet = useMemo(
    () => new Set([...hiddenOrderIdsOnMain, ...hiddenOrderIdsByCustomer]),
    [hiddenOrderIdsOnMain, hiddenOrderIdsByCustomer]
  );

  const hiddenByCustomerSet = useMemo(
    () => new Set(hiddenOrderIdsByCustomer),
    [hiddenOrderIdsByCustomer]
  );

  const visibleMainBookings = useMemo(
    () => myBookings.filter((b) => !hiddenOnMainSet.has(b.id)),
    [myBookings, hiddenOnMainSet]
  );

  const visibleCabinetCount = useMemo(
    () => myBookings.filter((b) => !hiddenByCustomerSet.has(b.id)).length,
    [myBookings, hiddenByCustomerSet]
  );

  return (
    <section
      id="my-orders"
      className="scroll-mt-24 py-12 sm:py-16 px-4 sm:px-6 lg:px-8 max-w-5xl mx-auto"
    >
      <div className="text-center mb-8">
        <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-[#F8EAEF] dark:bg-[#3A202B] text-[#6B1D3A] dark:text-[#F4B6C9] text-xs font-bold border border-[#E8CFD8] dark:border-[#5D3443]">
          <ShoppingBag className="w-3.5 h-3.5" />
          <span>სწრაფი ჩაწერა</span>
        </span>
        <h2 className="mt-3 text-2xl sm:text-3xl font-extrabold tracking-tight text-[#2A181F] dark:text-[#FAF2F4]">
          🛍️ ჩემი შეკვეთები
        </h2>
        <p className="mt-2 text-sm text-[#6E5660] dark:text-[#CBB5BD] max-w-xl mx-auto">
          აირჩიეთ პროცედურები, მონიშნეთ თავისუფალი დრო და გაგზავნეთ შეკვეთა ერთი შეხებით — შენახული მისამართის ხელახლა შევსების გარეშე.
        </p>
      </div>

      {submitSuccess && (
        <div
          role="status"
          className="mb-6 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-4 py-3.5 text-sm font-semibold text-emerald-800 dark:text-emerald-200 flex items-start gap-2.5 shadow-sm"
        >
          <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          <span>{submitSuccess}</span>
        </div>
      )}

      {/* AREA (A): CURRENT CART / NEW ORDER */}
      <div className="rounded-3xl bg-white dark:bg-[#23191D] border border-[#EEDCE2] dark:border-[#422832] shadow-[0_12px_40px_rgba(107,29,58,0.08)] overflow-hidden">
        {/* Card Header + Stepper */}
        <div className="px-5 sm:px-6 py-4 bg-gradient-to-r from-[#FDF7F9] to-[#FAF0F3] dark:from-[#2C1E24] dark:to-[#24181D] border-b border-[#EEDCE2] dark:border-[#422832] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#6B1D3A] text-white flex items-center justify-center shadow-sm">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-[#2A181F] dark:text-[#FAF2F4]">
                მიმდინარე კალათა / ახალი შეკვეთა
              </h3>
              <p className="text-xs text-[#7B616B] dark:text-[#C7B0B8]">
                {totalCount > 0
                  ? `არჩეულია ${totalCount} პროცედურა · ~${formatDurationKa(totalDuration)}`
                  : 'ჯერ პროცედურა არ არის არჩეული'}
              </p>
            </div>
          </div>

          {totalCount > 0 && (
            <div className="flex items-center gap-1.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => onStepChange('cart')}
                className={`px-3 py-1.5 rounded-full transition-colors cursor-pointer ${
                  step === 'cart'
                    ? 'bg-[#6B1D3A] text-white'
                    : 'bg-white/80 dark:bg-[#1B1216] text-[#6E5660] dark:text-[#CBB5BD] border border-[#E8D5DB] dark:border-[#4A2E38]'
                }`}
              >
                1. კალათა
              </button>
              <span className="text-[#B89AA4]">➔</span>
              <button
                type="button"
                onClick={() => onStepChange('schedule')}
                className={`px-3 py-1.5 rounded-full transition-colors cursor-pointer ${
                  step === 'schedule'
                    ? 'bg-[#6B1D3A] text-white'
                    : 'bg-white/80 dark:bg-[#1B1216] text-[#6E5660] dark:text-[#CBB5BD] border border-[#E8D5DB] dark:border-[#4A2E38]'
                }`}
              >
                {sanitizePublicSitePermissions(siteSettings.publicPermissions)
                  .showAvailabilityOnPublicSite
                  ? '2. თავისუფალი დრო'
                  : '2. თარიღი და დრო'}
              </button>
            </div>
          )}
        </div>

        <div className="p-5 sm:p-6">
          {cartItems.length === 0 ? (
            <div className="py-8 text-center space-y-3">
              <div className="mx-auto w-14 h-14 rounded-2xl bg-[#F8EAEF] dark:bg-[#3A202B] text-[#6B1D3A] dark:text-[#F4B6C9] flex items-center justify-center">
                <Sparkles className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-[#3C252E] dark:text-[#F4E6EB]">
                თქვენი კალათა ამჟამად ცარიელია
              </p>
              <p className="text-xs text-[#7B616B] dark:text-[#C7B0B8] max-w-sm mx-auto">
                აირჩიეთ სასურველი პროცედურები სერვისების სიიდან („არჩევა“) და ავტომატურად შეგირჩევთ უახლოეს თავისუფალ დროს.
              </p>
              <a
                href="#services"
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 rounded-2xl bg-[#6B1D3A] hover:bg-[#57152E] text-white text-sm font-bold shadow-md transition-colors"
              >
                <span>პროცედურების არჩევა</span>
                <ArrowRight className="w-4 h-4" />
              </a>
            </div>
          ) : step === 'cart' ? (
            /* STEP 1: CART REVIEW */
            <div className="space-y-4">
              <div className="divide-y divide-[#F0E2E7] dark:divide-[#3B242D]">
                {cartItems.map((item) => (
                  <div
                    key={`${item.serviceId}-${item.visitGroupId}`}
                    className="py-3.5 first:pt-0 last:pb-0 flex items-center gap-3.5"
                  >
                    {item.imageUrl ? (
                      <img
                        src={item.imageUrl}
                        alt={item.serviceName}
                        className="w-14 h-14 rounded-2xl object-cover border border-[#EEDCE2] dark:border-[#4A2E38] shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-2xl bg-[#F8EAEF] dark:bg-[#3A202B] text-[#6B1D3A] dark:text-[#F4B6C9] flex items-center justify-center shrink-0">
                        <Sparkles className="w-5 h-5" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-[#2A181F] dark:text-[#FAF2F4] truncate">
                        {item.serviceName}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-[#7B616B] dark:text-[#C7B0B8]">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />~{item.durationMinutes * item.quantity} წთ
                        </span>
                        {siteSettings.showPricesOnPublicSite && item.price > 0 && (
                          <span className="font-bold text-[#6B1D3A] dark:text-[#F4B6C9]">
                            {item.price * item.quantity} ₾
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Quantity Stepper */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onUpdateItemQty(item.serviceId, item.visitGroupId, -1)}
                        aria-label="რაოდენობის შემცირება"
                        className="w-9 h-9 rounded-xl border border-[#E8D5DB] dark:border-[#4A2E38] bg-[#FCF7F8] dark:bg-[#1B1216] flex items-center justify-center text-[#5C3A45] dark:text-[#E5C9D1] hover:border-[#6B1D3A] cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-7 text-center text-sm font-extrabold text-[#2A181F] dark:text-[#FAF2F4] tabular-nums">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateItemQty(item.serviceId, item.visitGroupId, 1)}
                        aria-label="რაოდენობის გაზრდა"
                        className="w-9 h-9 rounded-xl border border-[#E8D5DB] dark:border-[#4A2E38] bg-[#FCF7F8] dark:bg-[#1B1216] flex items-center justify-center text-[#5C3A45] dark:text-[#E5C9D1] hover:border-[#6B1D3A] cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.serviceId, item.visitGroupId)}
                        aria-label="ამოშლა კალათიდან"
                        className="w-9 h-9 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 flex items-center justify-center text-rose-600 dark:text-rose-300 hover:bg-rose-100 cursor-pointer ml-1"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Cart Totals + Next Button */}
              <div className="pt-4 border-t border-[#EEDCE2] dark:border-[#422832] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-sm font-extrabold text-[#2A181F] dark:text-[#FAF2F4]">
                    სულ დრო: ~{totalDuration} წთ ({formatDurationKa(totalDuration)})
                  </div>
                  {siteSettings.showPricesOnPublicSite && totalPrice > 0 && (
                    <div className="text-xs font-bold text-[#6B1D3A] dark:text-[#F4B6C9]">
                      სავარაუდო ჯამი: {totalPrice} ₾
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSubmitError(null);
                    onStepChange('schedule');
                  }}
                  className="min-h-[48px] px-6 py-3 rounded-2xl bg-[#6B1D3A] hover:bg-[#57152E] text-white text-sm font-extrabold shadow-lg transition-all inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>შემდეგი</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            /* STEP 2: FREE-SLOT SCHEDULING + DAY SPLIT + PROFILE AUTO-CHECK */
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onStepChange('cart')}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-[#6B1D3A] dark:text-[#F4B6C9] hover:underline cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>კალათაში დაბრუნება</span>
                </button>
                <span className="text-xs font-semibold text-[#7B616B] dark:text-[#C7B0B8]">
                  {visitGroups.length > 1
                    ? `${visitGroups.length} ცალკე ვიზიტი`
                    : `სულ დრო: ~${totalDuration} წთ`}
                </span>
              </div>

              {/* Visit Groups */}
              <div className="space-y-5">
                {visitGroups.map((group, groupIdx) => {
                  const sched = groupSchedules[group.groupId] || {
                    date: defaultOpenDate,
                    time: '',
                    timeUnknown: true,
                  };
                  const freeDays = freeDaysByGroup[group.groupId] || [];
                  const activeDayIso =
                    selectedDayByGroup[group.groupId] || freeDays[0]?.date || sched.date;
                  const activeDayObj = freeDays.find((d) => d.date === activeDayIso) || freeDays[0];
                  const customOpen = Boolean(customPickerOpenByGroup[group.groupId]);

                  return (
                    <div
                      key={group.groupId}
                      className="rounded-2xl border border-[#EEDCE2] dark:border-[#4A2E38] bg-[#FCF9FA] dark:bg-[#1B1216] p-4 sm:p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-extrabold text-[#2A181F] dark:text-[#FAF2F4]">
                          {visitGroups.length > 1 ? `ვიზიტი #${groupIdx + 1}` : 'არჩეული პროცედურები'} ·{' '}
                          <span className="text-[#6B1D3A] dark:text-[#F4B6C9]">
                            ~{group.totalDurationMinutes} წთ
                          </span>
                        </div>
                        <div className="text-xs font-semibold text-[#6E5660] dark:text-[#CBB5BD]">
                          {sched.timeUnknown
                            ? `${formatGeorgianDateShort(sched.date)} · დრო დასაზუსტებელია`
                            : `${formatGeorgianDateShort(sched.date)} · ${sched.time}`}
                        </div>
                      </div>

                      {/* Procedures in this visit group with Day-Split & Remove buttons */}
                      <div className="space-y-2">
                        {group.items.map((item) => {
                          const canSplit =
                            group.items.length > 1 || (visitGroups.length === 1 && cartItems.length > 1);
                          const canMergeBack = groupIdx > 0;
                          return (
                            <div
                              key={`${item.serviceId}-${item.visitGroupId}`}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white dark:bg-[#23191D] border border-[#EFE1E6] dark:border-[#3F2630] px-3 py-2"
                            >
                              <div className="min-w-0">
                                <span className="text-xs font-bold text-[#2A181F] dark:text-[#FAF2F4]">
                                  {item.serviceName}
                                  {item.quantity > 1 ? ` ×${item.quantity}` : ''}
                                </span>
                                <span className="ml-2 text-[11px] text-[#7B616B] dark:text-[#C7B0B8]">
                                  (~{item.durationMinutes * item.quantity} წთ)
                                </span>
                              </div>
                              <div className="flex items-center gap-1.5">
                                {canSplit && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSplitItemToNewDay(item.serviceId, item.visitGroupId)
                                    }
                                    className="min-h-[32px] px-2.5 py-1 rounded-lg bg-[#F8EAEF] dark:bg-[#3A202B] text-[#6B1D3A] dark:text-[#F4B6C9] text-[11px] font-bold hover:opacity-90 inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <CalendarPlus className="w-3.5 h-3.5" />
                                    <span>სხვა დღეზე გადატანა</span>
                                  </button>
                                )}
                                {canMergeBack && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onMergeItemToFirstGroup(item.serviceId, item.visitGroupId)
                                    }
                                    className="min-h-[32px] px-2.5 py-1 rounded-lg bg-surface-variant text-[11px] font-semibold text-[#5C3A45] dark:text-[#E5C9D1] hover:opacity-90 cursor-pointer"
                                  >
                                    პირველ ვიზიტში გაერთიანება
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => onRemoveItem(item.serviceId, item.visitGroupId)}
                                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-300 text-[11px] font-bold inline-flex items-center gap-1 hover:bg-rose-100 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>ამოგდება</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Suggested Free Days & Free Time Slots (or manual date/time when showAvailabilityOnPublicSite is OFF) */}
                      <div className="space-y-3">
                        {sanitizePublicSitePermissions(siteSettings.publicPermissions)
                          .showAvailabilityOnPublicSite ? (
                          <>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-bold text-[#3C252E] dark:text-[#F4E6EB] inline-flex items-center gap-1.5">
                                <Calendar className="w-3.5 h-3.5 text-[#6B1D3A] dark:text-[#F4B6C9]" />
                                <span>უახლოესი თავისუფალი დროები</span>
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setCustomPickerOpenByGroup((prev) => ({
                                    ...prev,
                                    [group.groupId]: !prev[group.groupId],
                                  }))
                                }
                                className="text-[11px] font-bold text-[#6B1D3A] dark:text-[#F4B6C9] hover:underline cursor-pointer"
                              >
                                {customOpen ? 'დახურვა' : 'სხვა თარიღი / დრო'}
                              </button>
                            </div>

                            {freeDays.length > 0 ? (
                              <>
                                {/* Day Strip */}
                                <div className="flex gap-1.5 overflow-x-auto pb-1">
                                  {freeDays.slice(0, 10).map((day) => {
                                    const isActiveDay = activeDayObj?.date === day.date;
                                    const isSelectedDate = sched.date === day.date;
                                    return (
                                      <button
                                        key={day.date}
                                        type="button"
                                        onClick={() => {
                                          setSelectedDayByGroup((prev) => ({
                                            ...prev,
                                            [group.groupId]: day.date,
                                          }));
                                          if (day.slots[0]) {
                                            updateGroupSchedule(group.groupId, {
                                              date: day.date,
                                              time: day.slots[0].time,
                                              timeUnknown: false,
                                            });
                                          }
                                        }}
                                        className={`shrink-0 min-h-[42px] px-3 py-1.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                                          isActiveDay
                                            ? 'bg-[#6B1D3A] text-white border-[#6B1D3A] shadow-sm'
                                            : isSelectedDate
                                              ? 'bg-[#F8EAEF] dark:bg-[#3A202B] text-[#6B1D3A] dark:text-[#F4B6C9] border-[#6B1D3A]/40'
                                              : 'bg-white dark:bg-[#23191D] text-[#3C252E] dark:text-[#F4E6EB] border-[#E8D5DB] dark:border-[#4A2E38] hover:border-[#6B1D3A]/50'
                                        }`}
                                      >
                                        <div>
                                          {formatGeorgianDateShort(day.date).replace(/, \d{4}$/, '')}
                                        </div>
                                        <div className="text-[10px] opacity-80 font-semibold">
                                          {day.slots.length} თავისუფალი
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>

                                {/* Time Chips for Selected Day */}
                                {activeDayObj && (
                                  <div className="flex flex-wrap gap-2">
                                    {activeDayObj.slots.map((slot) => {
                                      const picked =
                                        !sched.timeUnknown &&
                                        sched.date === slot.date &&
                                        sched.time === slot.time;
                                      return (
                                        <button
                                          key={`${slot.date}-${slot.time}`}
                                          type="button"
                                          onClick={() =>
                                            updateGroupSchedule(group.groupId, {
                                              date: slot.date,
                                              time: slot.time,
                                              timeUnknown: false,
                                            })
                                          }
                                          className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-bold tabular-nums transition-all cursor-pointer ${
                                            picked
                                              ? 'bg-[#6B1D3A] text-white border-[#6B1D3A] shadow-sm'
                                              : 'bg-white dark:bg-[#23191D] text-[#2A181F] dark:text-[#FAF2F4] border-[#E8D5DB] dark:border-[#4A2E38] hover:border-[#6B1D3A]'
                                          }`}
                                        >
                                          {slot.time}–{slot.endTime}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </>
                            ) : (
                              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-200">
                                ამ ხანგრძლივობისთვის ავტომატური შუალედი ვერ მოიძებნა — შეგიძლიათ გაყოთ პროცედურები სხვა დღეებზე ან აირჩიოთ „დრო დასაზუსტებელია“.
                              </div>
                            )}
                          </>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-[11px] font-bold text-[#6E5660] dark:text-[#CBB5BD] mb-1">
                                სასურველი თარიღი
                              </label>
                              <TouchDatePicker
                                value={sched.date}
                                minDate={todayIso}
                                onChange={(nextDate) =>
                                  updateGroupSchedule(group.groupId, { date: nextDate })
                                }
                                variant="public"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-[#6E5660] dark:text-[#CBB5BD] mb-1">
                                სასურველი დრო
                              </label>
                              <TouchTimePicker
                                value={sched.timeUnknown ? '' : sched.time}
                                selectedDate={sched.date}
                                isUnknown={sched.timeUnknown}
                                onClearUnknown={() =>
                                  updateGroupSchedule(group.groupId, { timeUnknown: false })
                                }
                                onChange={(nextTime) =>
                                  updateGroupSchedule(group.groupId, {
                                    time: nextTime,
                                    timeUnknown: !nextTime,
                                  })
                                }
                                variant="public"
                              />
                            </div>
                          </div>
                        )}

                        {/* Fallback: Time TBD Button */}
                        <button
                          type="button"
                          onClick={() =>
                            updateGroupSchedule(group.groupId, {
                              timeUnknown: !sched.timeUnknown,
                              time: !sched.timeUnknown ? '' : sched.time,
                            })
                          }
                          className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-bold transition-all cursor-pointer flex items-center justify-center gap-2 ${
                            sched.timeUnknown
                              ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                              : 'bg-white dark:bg-[#23191D] text-[#5C3A45] dark:text-[#E5C9D1] border-[#E8D5DB] dark:border-[#4A2E38] hover:border-amber-500'
                          }`}
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>დრო დასაზუსტებელია (ეკო დამიკავშირდეს)</span>
                        </button>

                        {/* Custom Touch Date & Time Pickers (optional override when availability strip is visible) */}
                        {customOpen &&
                          sanitizePublicSitePermissions(siteSettings.publicPermissions)
                            .showAvailabilityOnPublicSite && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#EEDCE2] dark:border-[#3F2630]">
                            <div>
                              <label className="block text-[11px] font-bold text-[#6E5660] dark:text-[#CBB5BD] mb-1">
                                სხვა თარიღი
                              </label>
                              <TouchDatePicker
                                value={sched.date}
                                minDate={todayIso}
                                disabledDates={publicAvailability.restDays}
                                onChange={(nextDate) =>
                                  updateGroupSchedule(group.groupId, { date: nextDate })
                                }
                                variant="public"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] font-bold text-[#6E5660] dark:text-[#CBB5BD] mb-1">
                                სხვა დრო
                              </label>
                              <TouchTimePicker
                                value={sched.timeUnknown ? '' : sched.time}
                                selectedDate={sched.date}
                                isUnknown={sched.timeUnknown}
                                onClearUnknown={() =>
                                  updateGroupSchedule(group.groupId, { timeUnknown: false })
                                }
                                onChange={(nextTime) =>
                                  updateGroupSchedule(group.groupId, {
                                    time: nextTime,
                                    timeUnknown: !nextTime,
                                  })
                                }
                                variant="public"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Optional note */}
              <div>
                <label className="block text-xs font-bold text-[#5C3A45] dark:text-[#E5C9D1] mb-1.5">
                  შენიშვნა ეკოსთვის (არასავალდებულო)
                </label>
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="მაგ.: ფრენჩის დიზაინი, სასურველი ფერი ან სადარბაზოს კოდი..."
                  className="w-full rounded-2xl border border-[#E8D5DB] dark:border-[#4A2E38] bg-[#FCF7F8] dark:bg-[#1B1216] px-3.5 py-2.5 text-sm text-[#2A181F] dark:text-[#FAF2F4] outline-none focus:border-[#6B1D3A]"
                />
              </div>

              {/* Profile Address & Phone Auto-Check OR Guest Fields */}
              {firebaseUser ? (
                profileReadiness.complete ? (
                  <div className="rounded-2xl bg-emerald-50/80 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/70 px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-emerald-900 dark:text-emerald-200 min-w-0">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span className="truncate">{savedAddressSummary}</span>
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span>{customerProfile?.phone}</span>
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRequestProfileCompletion()}
                      className="inline-flex items-center gap-1 text-xs font-bold text-[#6B1D3A] dark:text-[#F4B6C9] hover:underline cursor-pointer shrink-0"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>შეცვლა</span>
                    </button>
                  </div>
                ) : (
                  <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                      <span>
                        შეკვეთის გასაგზავნად აკლია მისამართი ან ტელეფონის ნომერი — გთხოვთ შეავსოთ პროფილში
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onRequestProfileCompletion(
                          'შეკვეთის გასაგზავნად აკლია მისამართი ან ტელეფონის ნომერი — გთხოვთ შეავსოთ პროფილში'
                        )
                      }
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#6B1D3A] text-white text-xs font-bold shrink-0 cursor-pointer hover:bg-[#57152E]"
                    >
                      👤 პროფილის შევსება
                    </button>
                  </div>
                )
              ) : siteSettings.allowGuestBooking ? (
                <div className="rounded-2xl border border-[#EEDCE2] dark:border-[#4A2E38] bg-[#FCF9FA] dark:bg-[#1B1216] p-4 space-y-3">
                  <div className="text-xs font-extrabold text-[#2A181F] dark:text-[#FAF2F4]">
                    საკონტაქტო მონაცემები და მისამართი
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="სახელი და გვარი *"
                      className="min-h-[44px] px-3.5 rounded-xl border border-[#E8D5DB] dark:border-[#4A2E38] bg-white dark:bg-[#23191D] text-sm text-[#2A181F] dark:text-[#FAF2F4] outline-none focus:border-[#6B1D3A]"
                    />
                    <input
                      type="tel"
                      value={guestPhone}
                      onChange={(e) => setGuestPhone(e.target.value)}
                      placeholder="ტელეფონი (5XX XX XX XX) *"
                      className="min-h-[44px] px-3.5 rounded-xl border border-[#E8D5DB] dark:border-[#4A2E38] bg-white dark:bg-[#23191D] text-sm text-[#2A181F] dark:text-[#FAF2F4] outline-none focus:border-[#6B1D3A]"
                    />
                  </div>
                  <SmartAddressPicker
                    variant="public"
                    required
                    address={guestAddress}
                    city={guestCity}
                    district={guestDistrict}
                    onChange={({ address, city, district }) => {
                      setGuestAddress(address);
                      setGuestCity(city);
                      setGuestDistrict(district);
                    }}
                  />
                </div>
              ) : (
                <div className="rounded-2xl bg-[#FDF4F7] dark:bg-[#311C25] border border-[#E8CFD8] dark:border-[#5D3443] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs font-semibold text-[#5C3A45] dark:text-[#E5C9D1]">
                    <UserIcon className="w-4 h-4 text-[#6B1D3A] dark:text-[#F4B6C9] shrink-0" />
                    <span>შეკვეთის გასაგზავნად გთხოვთ შეხვიდეთ თქვენს ანგარიშში.</span>
                  </div>
                  {sanitizePublicSitePermissions(siteSettings.publicPermissions)
                    .enableCustomerAuth && (
                    <button
                      type="button"
                      onClick={onOpenAuthModal}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#6B1D3A] text-white text-xs font-bold shrink-0 cursor-pointer hover:bg-[#57152E]"
                    >
                      შესვლა / რეგისტრაცია
                    </button>
                  )}
                </div>
              )}

              {submitError && (
                <div
                  role="alert"
                  className="rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 px-4 py-3 text-xs font-semibold text-rose-700 dark:text-rose-200 flex items-start gap-2 break-words"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{submitError}</span>
                </div>
              )}

              {/* Final 1-Click Submit Button */}
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmitOrders()}
                className="w-full min-h-[52px] px-6 py-3.5 rounded-2xl bg-gradient-to-r from-[#6B1D3A] to-[#9E2A4A] hover:from-[#57152E] hover:to-[#84203C] text-white text-sm font-extrabold shadow-xl transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>იგზავნება...</span>
                  </>
                ) : (
                  <>
                    <Check className="w-4 h-4" />
                    <span>
                      {visitGroups.length > 1
                        ? `${visitGroups.length} შეკვეთის გაგზავნა`
                        : 'შეკვეთის გაგზავნა'}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* AREA (B): SUBMITTED ORDERS */}
      {firebaseUser && (
        <div className="mt-8 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-extrabold text-[#2A181F] dark:text-[#FAF2F4]">
              გაგზავნილი შეკვეთები ({visibleMainBookings.length})
            </h3>
            {visibleCabinetCount > 0 && onOpenCabinetOrders && (
              <button
                type="button"
                onClick={onOpenCabinetOrders}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E8D5DB] dark:border-[#4A2E38] bg-white dark:bg-[#23191D] px-3 py-1.5 text-xs font-bold text-[#6B1D3A] dark:text-[#F4B6C9] hover:border-[#6B1D3A] transition-colors cursor-pointer"
              >
                <span>სრული ისტორია კაბინეტში ({visibleCabinetCount})</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {visibleMainBookings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#E8D5DB] dark:border-[#4A2E38] bg-white/70 dark:bg-[#23191D]/70 p-6 text-center space-y-2.5">
              <p className="text-xs font-medium text-[#7B616B] dark:text-[#C7B0B8]">
                {visibleCabinetCount > 0
                  ? 'მთავარ გვერდზე შეკვეთის ბარათები დამალულია — სრული ისტორია შენახულია თქვენს კაბინეტში.'
                  : 'გაგზავნილი შეკვეთები ჯერ არ გაქვთ.'}
              </p>
              {visibleCabinetCount > 0 && onOpenCabinetOrders && (
                <button
                  type="button"
                  onClick={onOpenCabinetOrders}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#F8EAEF] dark:bg-[#3A202B] px-3.5 py-2 text-xs font-bold text-[#6B1D3A] dark:text-[#F4B6C9] hover:opacity-90 cursor-pointer"
                >
                  <span>ყველა შეკვეთის ნახვა კაბინეტში</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {visibleMainBookings.map((booking) => {
                const st = BOOKING_STATUS_META[booking.status] || BOOKING_STATUS_META.pending;
                const canCancel = booking.status === 'pending' || booking.status === 'modified';
                return (
                  <div
                    key={booking.id}
                    className="relative rounded-2xl bg-white dark:bg-[#23191D] border border-[#EEDCE2] dark:border-[#422832] p-4 shadow-sm flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 text-sm font-extrabold text-[#2A181F] dark:text-[#FAF2F4] break-words">
                          {booking.serviceName}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${st.cls}`}
                          >
                            {st.label}
                          </span>
                          {onDismissOrderFromMain && (
                            <button
                              type="button"
                              onClick={() => onDismissOrderFromMain(booking.id)}
                              title="დამალვა მთავარი გვერდიდან (ისტორიაში დარჩება)"
                              aria-label="დამალვა მთავარი გვერდიდან"
                              className="flex h-7 w-7 items-center justify-center rounded-full text-[#9B828B] hover:bg-[#F8EAEF] hover:text-[#6B1D3A] dark:hover:bg-[#3A202B] dark:hover:text-[#F4B6C9] transition-colors cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-[#6E5660] dark:text-[#CBB5BD]">
                        <span className="inline-flex items-center gap-1 font-semibold">
                          <Calendar className="w-3.5 h-3.5" />
                          {formatGeorgianDateShort(booking.date)}
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold">
                          <Clock className="w-3.5 h-3.5" />
                          {booking.timeUnknown || !booking.time
                            ? 'დრო დასაზუსტებელია'
                            : booking.time}
                        </span>
                        {booking.durationMinutes && booking.durationMinutes > 0 && (
                          <span className="text-[11px] font-semibold text-[#8A6D77] dark:text-[#BDA3AC]">
                            ~{booking.durationMinutes} წთ
                          </span>
                        )}
                      </div>

                      <div className="text-xs text-[#7B616B] dark:text-[#C7B0B8] inline-flex items-start gap-1">
                        <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                        <span>
                          {[booking.city, booking.district, booking.address]
                            .filter(Boolean)
                            .join(', ')}
                        </span>
                      </div>

                      {siteSettings.showPricesOnPublicSite && booking.servicePrice > 0 && (
                        <div className="text-xs font-bold text-[#6B1D3A] dark:text-[#F4B6C9]">
                          {booking.servicePrice} ₾
                        </div>
                      )}

                      {booking.adminComment && (
                        <div className="mt-2 rounded-xl border border-violet-200 dark:border-violet-800/70 bg-violet-50/80 dark:bg-violet-950/30 px-3 py-2 text-xs text-violet-900 dark:text-violet-200 flex items-start gap-1.5">
                          <MessageSquare className="w-3.5 h-3.5 shrink-0 mt-0.5 text-violet-600 dark:text-violet-300" />
                          <span className="break-words [overflow-wrap:anywhere]">
                            <strong className="font-bold">ეკოს კომენტარი:</strong> {booking.adminComment}
                          </span>
                        </div>
                      )}
                    </div>

                    {canCancel && (
                      <button
                        type="button"
                        disabled={cancellingId === booking.id}
                        onClick={() => void handleCancelOrder(booking.id)}
                        className="self-start min-h-[36px] px-3 py-1.5 rounded-xl border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-300 text-xs font-bold hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer disabled:opacity-50"
                      >
                        {cancellingId === booking.id ? 'უქმდება...' : 'შეკვეთის გაუქმება'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
