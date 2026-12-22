import React, { useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Loader2,
  LogOut,
  Mail,
  MapPin,
  MessageSquare,
  Phone,
  Trash2,
  User as UserIcon,
  X,
  XCircle,
} from 'lucide-react';
import { GEORGIA_CITIES, GEORGIA_DISTRICTS } from '../data/georgiaLocations';
import { CustomerProfile, PublicBooking, PublicBookingStatus } from '../types';
import {
  compressCustomerProfileAvatar,
  getClientInitials,
  resolveCustomerProfileAvatarSrc,
} from '../utils/avatarUtils';
import { normalizeGeorgianPhone } from '../utils/cmsUtils';
import { formatFriendlyFirestoreOrAuthErrorKa } from '../utils/firebaseConfig';

export interface SaveCustomerProfileInput {
  name: string;
  phone: string;
  city: string;
  district: string;
  address: string;
  note?: string;
  customAvatar?: string;
}

interface CustomerProfileModalProps {
  open: boolean;
  initialTab?: 'profile' | 'bookings';
  startInEditMode?: boolean;
  completionNotice?: string | null;
  firebaseUser: User;
  customerProfile: CustomerProfile | null;
  needsPhoneCompletion: boolean;
  showPricesOnPublicSite: boolean;
  myBookings: PublicBooking[];
  hiddenOrderIdsByCustomer?: string[];
  onClose: () => void;
  onSignOut: () => Promise<void>;
  onSaveProfile: (params: SaveCustomerProfileInput) => Promise<void>;
  onCancelBooking: (booking: PublicBooking) => Promise<void>;
  onHideOrdersFromCabinet?: (bookingIds: string[]) => Promise<void> | void;
  onGoToBooking: () => void;
}

const CITY_PRESETS = ['თბილისი', 'რუსთავი', 'ბათუმი'] as const;
const OTHER_CITY_VALUE = '__other_city__';
const OTHER_DISTRICT_VALUE = '__other_district__';

type CabinetOrderFilter = 'all' | 'active' | 'completed' | 'rejected';

const BOOKING_BADGE_META: Record<
  PublicBookingStatus,
  { label: string; className: string }
> = {
  pending: {
    label: '⏳ მოლოდინშია',
    className: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  confirmed: {
    label: '✅ დადასტურებულია',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  modified: {
    label: '✏️ კორექტირებულია',
    className: 'bg-violet-50 text-violet-800 border-violet-200',
  },
  completed: {
    label: '💅 დასრულებულია',
    className: 'bg-rose-50 text-[#9E2A4A] border-rose-200',
  },
  rejected: {
    label: '✕ უარყოფილია',
    className: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  cancelled: {
    label: '✕ გაუქმებულია',
    className: 'bg-stone-100 text-stone-600 border-stone-200',
  },
};

export const CustomerProfileModal: React.FC<CustomerProfileModalProps> = ({
  open,
  initialTab = 'profile',
  startInEditMode = false,
  completionNotice = null,
  firebaseUser,
  customerProfile,
  needsPhoneCompletion,
  showPricesOnPublicSite,
  myBookings,
  hiddenOrderIdsByCustomer = [],
  onClose,
  onSignOut,
  onSaveProfile,
  onCancelBooking,
  onHideOrdersFromCabinet,
  onGoToBooking,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<'profile' | 'bookings'>(initialTab);
  const [isEditing, setIsEditing] = useState<boolean>(needsPhoneCompletion || startInEditMode);

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [citySelect, setCitySelect] = useState('თბილისი');
  const [customCity, setCustomCity] = useState('');
  const [districtSelect, setDistrictSelect] = useState('');
  const [customDistrict, setCustomDistrict] = useState('');
  const [address, setAddress] = useState('');
  const [note, setNote] = useState('');
  const [avatarDraft, setAvatarDraft] = useState<string>('');
  const [googlePhotoBroken, setGooglePhotoBroken] = useState(false);

  const [busy, setBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  // Order history management (filters + soft delete)
  const [orderFilter, setOrderFilter] = useState<CabinetOrderFilter>('all');
  const [selectedOrderIds, setSelectedOrderIds] = useState<string[]>([]);
  const [pendingDeleteAction, setPendingDeleteAction] = useState<{
    ids: string[];
    label: string;
  } | null>(null);
  const [deletingOrders, setDeletingOrders] = useState(false);

  const allCityOptions = useMemo(() => {
    const rest = GEORGIA_CITIES.map((c) => c.name).filter(
      (c) => !(CITY_PRESETS as readonly string[]).includes(c)
    );
    return [...CITY_PRESETS, ...rest];
  }, []);

  const matchedProfile =
    customerProfile && customerProfile.uid === firebaseUser.uid ? customerProfile : null;

  const hydrateFromProfile = () => {
    const savedName = matchedProfile?.name || firebaseUser.displayName || '';
    const savedPhone = matchedProfile?.phone || '';
    const savedCity = (matchedProfile?.city || 'თბილისი').trim() || 'თბილისი';
    const savedDistrict = (matchedProfile?.district || '').trim();
    const savedAddress = matchedProfile?.address || '';
    const savedNote = matchedProfile?.note || '';
    const savedAvatar = matchedProfile?.customAvatar || '';

    setName(savedName);
    setPhone(savedPhone);
    if (allCityOptions.includes(savedCity)) {
      setCitySelect(savedCity);
      setCustomCity('');
    } else {
      setCitySelect(OTHER_CITY_VALUE);
      setCustomCity(savedCity);
    }

    const cityDistricts = GEORGIA_DISTRICTS.filter((d) => d.city === savedCity).map((d) => d.name);
    if (cityDistricts.length > 0) {
      if (!savedDistrict || cityDistricts.includes(savedDistrict)) {
        setDistrictSelect(savedDistrict);
        setCustomDistrict('');
      } else {
        setDistrictSelect(OTHER_DISTRICT_VALUE);
        setCustomDistrict(savedDistrict);
      }
    } else {
      setDistrictSelect('');
      setCustomDistrict(savedDistrict);
    }

    setAddress(savedAddress);
    setNote(savedNote);
    setAvatarDraft(savedAvatar);
    setError(null);
  };

  useEffect(() => {
    if (!open) return;
    setActiveTab(needsPhoneCompletion || startInEditMode ? 'profile' : initialTab);
    setIsEditing(needsPhoneCompletion || startInEditMode);
    setSuccessMsg(null);
    setGooglePhotoBroken(false);
    setSelectedOrderIds([]);
    setPendingDeleteAction(null);
    hydrateFromProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialTab, needsPhoneCompletion, startInEditMode, matchedProfile, firebaseUser.uid]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !needsPhoneCompletion) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, needsPhoneCompletion, onClose]);

  const resolvedCity = useMemo(
    () => (citySelect === OTHER_CITY_VALUE ? customCity.trim() || 'სხვა' : citySelect),
    [citySelect, customCity]
  );

  const cityDistrictOptions = useMemo(
    () => GEORGIA_DISTRICTS.filter((d) => d.city === resolvedCity),
    [resolvedCity]
  );

  const resolvedDistrict = useMemo(() => {
    if (cityDistrictOptions.length > 0) {
      return districtSelect === OTHER_DISTRICT_VALUE ? customDistrict.trim() : districtSelect;
    }
    return customDistrict.trim();
  }, [cityDistrictOptions, districtSelect, customDistrict]);

  const hasSavedValidPhone = Boolean(
    matchedProfile && normalizeGeorgianPhone(matchedProfile.phone).valid
  );

  const displayName = name.trim() || matchedProfile?.name || firebaseUser.displayName || 'მომხმარებელი';
  const effectiveAvatarSrc = resolveCustomerProfileAvatarSrc(
    {
      customAvatar: avatarDraft,
      whatsappAvatar: matchedProfile?.whatsappAvatar,
      photoURL: matchedProfile?.photoURL,
    },
    firebaseUser.photoURL,
    googlePhotoBroken
  );
  const initials = getClientInitials(displayName);

  const hiddenByCustomerSet = useMemo(
    () => new Set(hiddenOrderIdsByCustomer),
    [hiddenOrderIdsByCustomer]
  );

  const visibleCabinetBookings = useMemo(
    () => myBookings.filter((b) => !hiddenByCustomerSet.has(b.id)),
    [myBookings, hiddenByCustomerSet]
  );

  const orderCategoryCounts = useMemo(() => {
    let active = 0;
    let completed = 0;
    let rejected = 0;
    for (const b of visibleCabinetBookings) {
      if (b.status === 'pending' || b.status === 'confirmed' || b.status === 'modified') {
        active += 1;
      } else if (b.status === 'completed') {
        completed += 1;
      } else if (b.status === 'rejected' || b.status === 'cancelled') {
        rejected += 1;
      }
    }
    return {
      all: visibleCabinetBookings.length,
      active,
      completed,
      rejected,
    };
  }, [visibleCabinetBookings]);

  const filteredCabinetBookings = useMemo(() => {
    return visibleCabinetBookings.filter((b) => {
      if (orderFilter === 'all') return true;
      if (orderFilter === 'active') {
        return b.status === 'pending' || b.status === 'confirmed' || b.status === 'modified';
      }
      if (orderFilter === 'completed') {
        return b.status === 'completed';
      }
      return b.status === 'rejected' || b.status === 'cancelled';
    });
  }, [visibleCabinetBookings, orderFilter]);

  const selectedInViewIds = useMemo(() => {
    const viewSet = new Set(filteredCabinetBookings.map((b) => b.id));
    return selectedOrderIds.filter((id) => viewSet.has(id));
  }, [filteredCabinetBookings, selectedOrderIds]);

  const allInViewSelected =
    filteredCabinetBookings.length > 0 &&
    selectedInViewIds.length === filteredCabinetBookings.length;

  if (!open) return null;

  const handleAvatarFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setError(null);
    setSuccessMsg(null);
    setAvatarBusy(true);
    try {
      const compressedDataUrl = await compressCustomerProfileAvatar(file);
      setAvatarDraft(compressedDataUrl);

      if (hasSavedValidPhone && matchedProfile) {
        await onSaveProfile({
          name: matchedProfile.name || firebaseUser.displayName || 'მომხმარებელი',
          phone: matchedProfile.phone,
          city: matchedProfile.city || 'თბილისი',
          district: matchedProfile.district || '',
          address: matchedProfile.address || '',
          note: matchedProfile.note || '',
          customAvatar: compressedDataUrl,
        });
        setSuccessMsg('პროფილის ფოტო წარმატებით განახლდა.');
      } else {
        setSuccessMsg('ფოტო მზადაა — შეავსეთ ნომერი და დააჭირეთ „შენახვას“.');
      }
    } catch (err) {
      setError(formatFriendlyFirestoreOrAuthErrorKa(err, 'ფოტოს ატვირთვა ვერ მოხერხდა.'));
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setError(null);
    setSuccessMsg(null);
    setAvatarDraft('');

    if (hasSavedValidPhone && matchedProfile) {
      setAvatarBusy(true);
      try {
        await onSaveProfile({
          name: matchedProfile.name || firebaseUser.displayName || 'მომხმარებელი',
          phone: matchedProfile.phone,
          city: matchedProfile.city || 'თბილისი',
          district: matchedProfile.district || '',
          address: matchedProfile.address || '',
          note: matchedProfile.note || '',
          customAvatar: '',
        });
        setSuccessMsg('ფოტო წაიშალა და დაბრუნდა საწყისი ავატარი.');
      } catch (err) {
        setError(formatFriendlyFirestoreOrAuthErrorKa(err, 'ფოტოს წაშლა ვერ მოხერხდა.'));
      } finally {
        setAvatarBusy(false);
      }
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!name.trim()) {
      setError('გთხოვთ მიუთითოთ თქვენი სახელი და გვარი.');
      return;
    }
    const normalized = normalizeGeorgianPhone(phone);
    if (!normalized.valid) {
      setError('შეიყვანეთ სწორი ქართული მობილურის ნომერი (მაგ: 599 12 34 56).');
      return;
    }

    setBusy(true);
    try {
      await onSaveProfile({
        name: name.trim(),
        phone: normalized.formatted,
        city: resolvedCity || 'თბილისი',
        district: resolvedDistrict,
        address: address.trim(),
        note: note.trim(),
        customAvatar: avatarDraft,
      });
      setIsEditing(false);
      setSuccessMsg('პირადი მონაცემები შენახულია და ავტომატურად შეივსო ჩაწერის ფორმაში.');
      if (needsPhoneCompletion) {
        onClose();
      }
    } catch (err) {
      setError(
        formatFriendlyFirestoreOrAuthErrorKa(
          err,
          'მონაცემების შენახვა ვერ მოხერხდა. გთხოვთ სცადოთ კიდევ ერთხელ.'
        )
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCancelEdit = () => {
    hydrateFromProfile();
    setSuccessMsg(null);
    if (!needsPhoneCompletion) {
      setIsEditing(false);
    }
  };

  const handleConfirmCancelBooking = async (booking: PublicBooking) => {
    setCancellingId(booking.id);
    setError(null);
    try {
      await onCancelBooking(booking);
      setConfirmCancelId(null);
    } catch (err) {
      setError(
        formatFriendlyFirestoreOrAuthErrorKa(
          err,
          'შეკვეთის გაუქმება ვერ მოხერხდა. სცადეთ კიდევ ერთხელ.'
        )
      );
    } finally {
      setCancellingId(null);
    }
  };

  const toggleSelectOrderId = (bookingId: string) => {
    setSelectedOrderIds((prev) =>
      prev.includes(bookingId) ? prev.filter((id) => id !== bookingId) : [...prev, bookingId]
    );
  };

  const toggleSelectAllInView = () => {
    if (allInViewSelected) {
      const viewSet = new Set(filteredCabinetBookings.map((b) => b.id));
      setSelectedOrderIds((prev) => prev.filter((id) => !viewSet.has(id)));
    } else {
      const merged = new Set([...selectedOrderIds, ...filteredCabinetBookings.map((b) => b.id)]);
      setSelectedOrderIds(Array.from(merged));
    }
  };

  const handleConfirmHideOrders = async () => {
    if (!pendingDeleteAction || !onHideOrdersFromCabinet || pendingDeleteAction.ids.length === 0) {
      return;
    }
    setDeletingOrders(true);
    setError(null);
    try {
      await onHideOrdersFromCabinet(pendingDeleteAction.ids);
      const removedSet = new Set(pendingDeleteAction.ids);
      setSelectedOrderIds((prev) => prev.filter((id) => !removedSet.has(id)));
      setPendingDeleteAction(null);
      setSuccessMsg(
        pendingDeleteAction.ids.length === 1
          ? 'შეკვეთა წაიშალა თქვენი ისტორიიდან.'
          : `${pendingDeleteAction.ids.length} შეკვეთა წაიშალა თქვენი ისტორიიდან.`
      );
    } catch (err) {
      setError(
        formatFriendlyFirestoreOrAuthErrorKa(
          err,
          'შეკვეთების წაშლა ვერ მოხერხდა. გთხოვთ სცადოთ ხელახლა.'
        )
      );
    } finally {
      setDeletingOrders(false);
    }
  };

  const activeCategoryLabel: Record<CabinetOrderFilter, string> = {
    all: 'ყველა',
    active: 'აქტიური',
    completed: 'დასრულებული',
    rejected: 'უარყოფილი',
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
      onClick={() => {
        if (!needsPhoneCompletion) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="ჩემი კაბინეტი"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl border border-[#EAE3DF] bg-[#FAF8F6] text-[#1E1B1E] shadow-2xl sm:max-w-xl sm:rounded-3xl"
      >
        {/* Top Modal Header */}
        <div className="shrink-0 border-b border-[#EAE3DF] bg-white px-5 pb-4 pt-5 sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {effectiveAvatarSrc ? (
                <img
                  src={effectiveAvatarSrc}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  onError={() => {
                    if (!avatarDraft && !matchedProfile?.whatsappAvatar) {
                      setGooglePhotoBroken(true);
                    }
                  }}
                  className="h-10 w-10 shrink-0 rounded-full border border-[#9E2A4A]/25 bg-[#F5F0ED] object-cover"
                />
              ) : (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#9E2A4A]/25 bg-gradient-to-br from-[#F7E8EC] to-[#EFE1D9] text-sm font-bold text-[#9E2A4A]">
                  {initials}
                </span>
              )}
              <div className="min-w-0">
                <h2 className="text-lg font-bold tracking-tight text-[#1E1B1E]">ჩემი კაბინეტი</h2>
                <p className="mt-0.5 truncate text-xs text-[#756A6F]">
                  {firebaseUser.email || customerProfile?.email || 'პირადი სივრცე'}
                </p>
              </div>
            </div>
            {!needsPhoneCompletion && (
              <button
                type="button"
                onClick={onClose}
                aria-label="დახურვა"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#756A6F] transition-colors hover:bg-[#F5F0ED] hover:text-[#1E1B1E]"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>

          {/* 2 Clean Tabs */}
          <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-[#F3ECE8] p-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('profile');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap ${
                activeTab === 'profile'
                  ? 'bg-white text-[#9E2A4A] shadow-xs'
                  : 'text-[#574E52] hover:text-[#1E1B1E]'
              }`}
            >
              <UserIcon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">პირადი მონაცემები</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (needsPhoneCompletion) return;
                setActiveTab('bookings');
                setError(null);
              }}
              disabled={needsPhoneCompletion}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap disabled:opacity-50 ${
                activeTab === 'bookings'
                  ? 'bg-white text-[#9E2A4A] shadow-xs'
                  : 'text-[#574E52] hover:text-[#1E1B1E]'
              }`}
            >
              <Calendar className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">
                ჩემი შეკვეთები
                {visibleCabinetBookings.length > 0 ? ` (${visibleCabinetBookings.length})` : ''}
              </span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
          {error && (
            <div
              role="alert"
              className="mb-4 w-full max-w-full whitespace-normal rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium leading-relaxed text-rose-700 [overflow-wrap:anywhere] [word-break:break-word]"
            >
              {error}
            </div>
          )}

          {successMsg && (
            <div className="mb-4 flex w-full max-w-full items-start gap-2 whitespace-normal rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium leading-relaxed text-emerald-800 [overflow-wrap:anywhere] [word-break:break-word]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* ================= TAB 1: PERSONAL PROFILE ================= */}
          {activeTab === 'profile' && (
            <div className="space-y-5">
              {(needsPhoneCompletion || completionNotice) && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium leading-relaxed text-amber-900">
                  {completionNotice ||
                    'ონლაინ ჩაწერის დასადასტურებლად გთხოვთ მიუთითოთ თქვენი სახელი და მოქმედი მობილურის ნომერი (5XX XX XX XX).'}
                </div>
              )}

              {/* Avatar Uploader Section */}
              <div className="flex flex-col items-center gap-4 rounded-2xl border border-[#EAE3DF] bg-white p-5 sm:flex-row sm:items-center">
                <div className="relative shrink-0">
                  {effectiveAvatarSrc ? (
                    <img
                      src={effectiveAvatarSrc}
                      alt={displayName}
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (!avatarDraft && !matchedProfile?.whatsappAvatar) {
                          setGooglePhotoBroken(true);
                        }
                      }}
                      className="h-[88px] w-[88px] rounded-full border-2 border-[#9E2A4A]/25 bg-[#F5F0ED] object-cover shadow-xs"
                    />
                  ) : (
                    <div className="flex h-[88px] w-[88px] items-center justify-center rounded-full border-2 border-[#9E2A4A]/25 bg-gradient-to-br from-[#F7E8EC] to-[#EFE1D9] text-2xl font-bold text-[#9E2A4A] shadow-xs">
                      {initials}
                    </div>
                  )}
                  {avatarBusy && (
                    <div className="absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </div>
                  )}
                </div>

                <div className="min-w-0 flex-1 text-center sm:text-left">
                  <p className="truncate text-base font-bold text-[#1E1B1E]">{displayName}</p>
                  <p className="mt-0.5 text-xs text-[#756A6F]">
                    ფოტო ავტომატურად მუშავდება კვადრატულ ფორმატში (300×300px).
                  </p>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleAvatarFileSelected(e)}
                    className="hidden"
                  />

                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#9E2A4A] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#84203C] disabled:opacity-60"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      <span>ფოტოს შეცვლა</span>
                    </button>

                    {avatarDraft && (
                      <button
                        type="button"
                        disabled={avatarBusy}
                        onClick={() => void handleRemoveAvatar()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#DED5D0] bg-[#FAF8F6] px-3 py-2 text-xs font-semibold text-[#574E52] transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-60"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>წაშლა</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Editable Form Protected by Edit / Save / Cancel */}
              <form
                onSubmit={(e) => void handleSaveForm(e)}
                className="rounded-2xl border border-[#EAE3DF] bg-white p-5"
              >
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE9E5] pb-3.5">
                  <div>
                    <h3 className="text-sm font-bold text-[#1E1B1E]">საკონტაქტო და მისამართის მონაცემები</h3>
                    <p className="mt-0.5 text-[11px] text-[#756A6F]">
                      შენახვის შემდეგ ავტომატურად ივსება „ონლაინ ჩაწერის“ ფორმაში.
                    </p>
                  </div>

                  {!isEditing && (
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditing(true);
                        setSuccessMsg(null);
                        setError(null);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#D9CFC9] bg-[#FAF8F6] px-3 py-1.5 text-xs font-semibold text-[#1E1B1E] transition-colors hover:border-[#9E2A4A] hover:text-[#9E2A4A]"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>რედაქტირება</span>
                    </button>
                  )}
                </div>

                <div className="space-y-4">
                  {/* Name + Phone */}
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                        სახელი და გვარი *
                      </label>
                      <input
                        type="text"
                        required
                        autoComplete="off"
                        disabled={!isEditing}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="მაგ: გიორგი გიორგაძე"
                        className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none transition-colors focus:border-[#9E2A4A] disabled:bg-[#FAF8F6] disabled:text-[#3F373B]"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                        მობილურის ნომერი (5XX XX XX XX) *
                      </label>
                      <input
                        type="tel"
                        required
                        disabled={!isEditing}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="599 12 34 56"
                        className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none transition-colors focus:border-[#9E2A4A] disabled:bg-[#FAF8F6] disabled:text-[#3F373B]"
                      />
                    </div>
                  </div>

                  {/* Read-Only Email */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                      ელფოსტა
                    </label>
                    <div className="flex items-center gap-2 rounded-xl border border-[#EAE3DF] bg-[#FAF8F6] px-3.5 py-2.5 text-sm text-[#6B6166]">
                      <Mail className="h-4 w-4 shrink-0 text-[#9A8E93]" />
                      <span className="truncate">
                        {firebaseUser.email || customerProfile?.email || '—'}
                      </span>
                    </div>
                  </div>

                  {/* City + District */}
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                        ქალაქი
                      </label>
                      <select
                        disabled={!isEditing}
                        value={citySelect}
                        onChange={(e) => {
                          const next = e.target.value;
                          setCitySelect(next);
                          if (next !== OTHER_CITY_VALUE) {
                            setCustomCity('');
                            const firstDist = GEORGIA_DISTRICTS.find((d) => d.city === next);
                            setDistrictSelect(firstDist?.name || '');
                            setCustomDistrict('');
                          } else {
                            setDistrictSelect('');
                            setCustomDistrict('');
                          }
                        }}
                        className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none transition-colors focus:border-[#9E2A4A] disabled:bg-[#FAF8F6] disabled:text-[#3F373B]"
                      >
                        {allCityOptions.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                        <option value={OTHER_CITY_VALUE}>სხვა</option>
                      </select>
                      {citySelect === OTHER_CITY_VALUE && (
                        <input
                          type="text"
                          disabled={!isEditing}
                          value={customCity}
                          onChange={(e) => setCustomCity(e.target.value)}
                          placeholder="ჩაწერეთ ქალაქი / დაბა"
                          className="mt-2 w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2 text-sm text-[#1E1B1E] outline-none focus:border-[#9E2A4A] disabled:bg-[#FAF8F6]"
                        />
                      )}
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                        უბანი
                      </label>
                      {cityDistrictOptions.length > 0 ? (
                        <>
                          <select
                            disabled={!isEditing}
                            value={districtSelect}
                            onChange={(e) => {
                              setDistrictSelect(e.target.value);
                              if (e.target.value !== OTHER_DISTRICT_VALUE) {
                                setCustomDistrict('');
                              }
                            }}
                            className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none transition-colors focus:border-[#9E2A4A] disabled:bg-[#FAF8F6] disabled:text-[#3F373B]"
                          >
                            <option value="">აირჩიეთ უბანი</option>
                            {cityDistrictOptions.map((d) => (
                              <option key={`${d.city}-${d.name}`} value={d.name}>
                                {d.name}
                              </option>
                            ))}
                            <option value={OTHER_DISTRICT_VALUE}>სხვა უბანი...</option>
                          </select>
                          {districtSelect === OTHER_DISTRICT_VALUE && (
                            <input
                              type="text"
                              disabled={!isEditing}
                              value={customDistrict}
                              onChange={(e) => setCustomDistrict(e.target.value)}
                              placeholder="ჩაწერეთ უბანი"
                              className="mt-2 w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2 text-sm text-[#1E1B1E] outline-none focus:border-[#9E2A4A] disabled:bg-[#FAF8F6]"
                            />
                          )}
                        </>
                      ) : (
                        <input
                          type="text"
                          disabled={!isEditing}
                          value={customDistrict}
                          onChange={(e) => setCustomDistrict(e.target.value)}
                          placeholder="უბანი / დასახლება"
                          className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none transition-colors focus:border-[#9E2A4A] disabled:bg-[#FAF8F6] disabled:text-[#3F373B]"
                        />
                      )}
                    </div>
                  </div>

                  {/* Exact Address */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                      ზუსტი მისამართი
                    </label>
                    <input
                      type="text"
                      disabled={!isEditing}
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      placeholder="ქუჩა, კორპუსი, სადარბაზო / კოდი, ბინა"
                      className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none transition-colors focus:border-[#9E2A4A] disabled:bg-[#FAF8F6] disabled:text-[#3F373B]"
                    />
                  </div>

                  {/* Note for Eko */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                      შენიშვნა ეკოსთვის (არასავალდებულო)
                    </label>
                    <textarea
                      rows={3}
                      disabled={!isEditing}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="მაგ: საყვარელი ფორმა/ფერი, პარკინგი, ალერგია..."
                      className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none transition-colors focus:border-[#9E2A4A] disabled:bg-[#FAF8F6] disabled:text-[#3F373B]"
                    />
                  </div>
                </div>

                {/* Action Bar */}
                {isEditing && (
                  <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[#EFE9E5] pt-4">
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#9E2A4A] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#84203C] disabled:opacity-60"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      <span>{busy ? 'ინახება...' : 'შენახვა'}</span>
                    </button>

                    {!needsPhoneCompletion ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleCancelEdit}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DED5D0] bg-white px-4 py-2.5 text-xs font-semibold text-[#574E52] transition-colors hover:bg-[#F5F0ED]"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>გაუქმება</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void onSignOut()}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DED5D0] bg-white px-4 py-2.5 text-xs font-semibold text-[#574E52] transition-colors hover:bg-[#F5F0ED]"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        <span>გასვლა</span>
                      </button>
                    )}
                  </div>
                )}
              </form>
            </div>
          )}

          {/* ================= TAB 2: MY BOOKINGS ================= */}
          {activeTab === 'bookings' && (
            <div className="space-y-3.5">
              {/* Status Filter Pills with Counts */}
              {visibleCabinetBookings.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: 'all', label: 'ყველა', count: orderCategoryCounts.all },
                      { key: 'active', label: 'აქტიური', count: orderCategoryCounts.active },
                      { key: 'completed', label: 'დასრულებული', count: orderCategoryCounts.completed },
                      { key: 'rejected', label: 'უარყოფილი', count: orderCategoryCounts.rejected },
                    ] as const
                  ).map((pill) => {
                    const active = orderFilter === pill.key;
                    return (
                      <button
                        key={pill.key}
                        type="button"
                        onClick={() => {
                          setOrderFilter(pill.key);
                          setPendingDeleteAction(null);
                        }}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'border-[#9E2A4A] bg-[#9E2A4A] text-white'
                            : 'border-[#E5DDD8] bg-white text-[#574E52] hover:border-[#9E2A4A]/50 hover:text-[#1E1B1E]'
                        }`}
                      >
                        {pill.label} ({pill.count})
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Selection & Category Clear Toolbar */}
              {filteredCabinetBookings.length > 0 && onHideOrdersFromCabinet && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#EAE3DF] bg-white px-3.5 py-2.5">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#574E52] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allInViewSelected}
                      onChange={toggleSelectAllInView}
                      className="h-4 w-4 rounded border-[#CFC4BE] accent-[#9E2A4A]"
                    />
                    <span>ყველას მონიშვნა</span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedInViewIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingDeleteAction({
                            ids: selectedInViewIds,
                            label: `წავშალოთ ${selectedInViewIds.length} მონიშნული შეკვეთა თქვენი ისტორიიდან?`,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-700 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>მონიშნულების წაშლა ({selectedInViewIds.length})</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setPendingDeleteAction({
                          ids: filteredCabinetBookings.map((b) => b.id),
                          label: `გავასუფთაოთ „${activeCategoryLabel[orderFilter]}“ კატეგორიის ${filteredCabinetBookings.length} შეკვეთა თქვენი ისტორიიდან?`,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-[#DED5D0] bg-[#FAF8F6] px-3 py-1.5 text-xs font-semibold text-[#574E52] transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>გასუფთავება</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Inline Delete Confirmation Banner */}
              {pendingDeleteAction && (
                <div
                  role="alertdialog"
                  aria-label="ისტორიიდან წაშლის დადასტურება"
                  className="rounded-2xl border border-rose-200 bg-rose-50 p-3.5 space-y-2.5"
                >
                  <p className="text-xs font-bold text-rose-900">
                    {pendingDeleteAction.label}
                  </p>
                  <p className="text-[11px] text-rose-700">
                    შეკვეთა დაიმალება მხოლოდ თქვენი კაბინეტის ისტორიიდან.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={deletingOrders}
                      onClick={() => void handleConfirmHideOrders()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                    >
                      {deletingOrders ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      <span>{deletingOrders ? 'იშლება...' : '✓ დიახ, წაშლა'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={deletingOrders}
                      onClick={() => setPendingDeleteAction(null)}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#DED5D0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#574E52] hover:bg-[#FAF8F6] cursor-pointer"
                    >
                      <span>✕ გაუქმება</span>
                    </button>
                  </div>
                </div>
              )}

              {visibleCabinetBookings.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DED5D0] bg-white p-8 text-center">
                  <Calendar className="mx-auto h-8 w-8 text-[#B7A9A2]" />
                  <p className="mt-3 text-sm font-bold text-[#1E1B1E]">
                    ჯერ გაგზავნილი შეკვეთები არ გაქვთ
                  </p>
                  <p className="mt-1 text-xs text-[#756A6F]">
                    დაჯავშნეთ ვიზიტი ონლაინ და აქვე აკონტროლეთ სტატუსი.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onGoToBooking();
                    }}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#9E2A4A] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#84203C]"
                  >
                    <Calendar className="h-3.5 w-3.5" />
                    <span>ონლაინ ჩაწერა</span>
                  </button>
                </div>
              ) : filteredCabinetBookings.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DED5D0] bg-white p-6 text-center text-xs font-medium text-[#756A6F]">
                  ამ კატეგორიაში შეკვეთები არ არის.
                </div>
              ) : (
                filteredCabinetBookings.map((booking) => {
                  const badge = BOOKING_BADGE_META[booking.status] || BOOKING_BADGE_META.pending;
                  const isSelected = selectedOrderIds.includes(booking.id);
                  const canCancel = booking.status === 'pending' || booking.status === 'modified';

                  return (
                    <div
                      key={booking.id}
                      className={`rounded-2xl border bg-white p-4 shadow-xs transition-colors ${
                        isSelected ? 'border-[#9E2A4A] bg-[#FFF9FB]' : 'border-[#EAE3DF]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 items-start gap-2.5">
                          {onHideOrdersFromCabinet && (
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectOrderId(booking.id)}
                              aria-label={`შეკვეთის მონიშვნა: ${booking.serviceName}`}
                              className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#CFC4BE] accent-[#9E2A4A] cursor-pointer"
                            />
                          )}
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold text-[#1E1B1E] break-words">
                              {booking.serviceName}
                            </h4>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2">
                              {showPricesOnPublicSite && booking.servicePrice > 0 && (
                                <p className="text-xs font-semibold text-[#9E2A4A] tabular-nums">
                                  {booking.servicePrice} ₾
                                </p>
                              )}
                              {booking.durationMinutes && booking.durationMinutes > 0 && (
                                <span className="text-[11px] font-medium text-[#756A6F]">
                                  ~{booking.durationMinutes} წთ
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`inline-flex items-center rounded-xl border px-2.5 py-1 text-[11px] font-semibold ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          {onHideOrdersFromCabinet && (
                            <button
                              type="button"
                              onClick={() =>
                                setPendingDeleteAction({
                                  ids: [booking.id],
                                  label: `წავშალოთ „${booking.serviceName}“-ის შეკვეთა თქვენი ისტორიიდან?`,
                                })
                              }
                              title="წაშლა ისტორიიდან"
                              aria-label="წაშლა ისტორიიდან"
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#8D7F85] hover:bg-rose-50 hover:text-rose-600 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 space-y-1.5 text-xs text-[#574E52]">
                        <p className="flex items-center gap-1.5 tabular-nums">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-[#9E2A4A]" />
                          <span>
                            {booking.date} ·{' '}
                            {booking.timeUnknown || !booking.time
                              ? 'დრო დასაზუსტებელია'
                              : booking.time}
                          </span>
                        </p>
                        <p className="flex items-start gap-1.5">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9E2A4A]" />
                          <span className="break-words">
                            {[booking.city, booking.district, booking.address]
                              .filter(Boolean)
                              .join(', ')}
                          </span>
                        </p>
                        {booking.customerPhone && (
                          <p className="flex items-center gap-1.5 tabular-nums">
                            <Phone className="h-3.5 w-3.5 shrink-0 text-[#9E2A4A]" />
                            <span>{booking.customerPhone}</span>
                          </p>
                        )}
                        {booking.note && (
                          <p className="rounded-xl bg-[#FAF8F6] px-3 py-2 text-xs text-[#574E52] break-words [overflow-wrap:anywhere]">
                            შენიშვნა: {booking.note}
                          </p>
                        )}
                        {booking.adminComment && (
                          <div className="flex items-start gap-1.5 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-900 break-words [overflow-wrap:anywhere]">
                            <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-600" />
                            <span>
                              <strong className="font-bold">ეკოს კომენტარი:</strong>{' '}
                              {booking.adminComment}
                            </span>
                          </div>
                        )}
                      </div>

                      {canCancel && (
                        <div className="mt-3 border-t border-[#EFE9E5] pt-3">
                          {confirmCancelId === booking.id ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-[#574E52]">
                                ნამდვილად გავაუქმოთ შეკვეთა?
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={cancellingId === booking.id}
                                  onClick={() => void handleConfirmCancelBooking(booking)}
                                  className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                                >
                                  {cancellingId === booking.id ? 'უქმდება...' : 'დიახ, გაუქმება'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCancelId(null)}
                                  className="rounded-lg border border-[#DED5D0] bg-white px-3 py-1.5 font-medium text-[#574E52]"
                                >
                                  არა
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmCancelId(booking.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline"
                            >
                              <XCircle className="h-3.5 w-3.5" />
                              <span>შეკვეთის გაუქმება</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
