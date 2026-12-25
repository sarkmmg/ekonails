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
  RefreshCw,
  Trash2,
  User as UserIcon,
  X,
  XCircle,
} from 'lucide-react';
import { CustomerProfile, PublicBooking, PublicBookingStatus } from '../types';
import {
  compressCustomerProfileAvatar,
  getClientInitials,
  resolveCustomerProfileAvatarSrc,
} from '../utils/avatarUtils';
import { normalizeGeorgianPhone } from '../utils/cmsUtils';
import { formatFriendlyFirestoreOrAuthErrorKa } from '../utils/firebaseConfig';
import { RecentAccount } from '../services/qrLogin';
import { SmartAddressPicker } from './SmartAddressPicker';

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
  enableOnlineBooking?: boolean;
  myBookings: PublicBooking[];
  hiddenOrderIdsByCustomer?: string[];
  onClose: () => void;
  onSignOut: () => Promise<void>;
  onSwitchAccount?: (loginHint?: string) => Promise<void>;
  recentAccounts?: RecentAccount[];
  onSaveProfile: (params: SaveCustomerProfileInput) => Promise<void>;
  onCancelBooking: (booking: PublicBooking) => Promise<void>;
  onHideOrdersFromCabinet?: (bookingIds: string[]) => Promise<void> | void;
  onGoToBooking: () => void;
}

type CabinetOrderFilter = 'all' | 'active' | 'completed' | 'rejected';

const BOOKING_BADGE_META: Record<
  PublicBookingStatus,
  { label: string; className: string }
> = {
  pending: {
    label: '⏳ მოლოდინშია',
    className: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-200 dark:border-amber-800/70',
  },
  confirmed: {
    label: '✅ დადასტურებულია',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800/70',
  },
  modified: {
    label: '✏️ კორექტირებულია',
    className: 'bg-violet-50 text-violet-800 border-violet-200 dark:bg-violet-950/50 dark:text-violet-200 dark:border-violet-800/70',
  },
  completed: {
    label: '💅 დასრულებულია',
    className: 'bg-rose-50 text-[#9E2A4A] border-rose-200 dark:bg-[#3A202B] dark:text-[#F4B6C9] dark:border-[#5D3443]',
  },
  rejected: {
    label: '✕ უარყოფილია',
    className: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-800/70',
  },
  cancelled: {
    label: '✕ გაუქმებულია',
    className: 'bg-stone-100 text-stone-600 border-stone-200 dark:bg-stone-800/80 dark:text-stone-300 dark:border-stone-700',
  },
};

const APARTMENT_NOTE_PREFIX = 'ბინა / სართული:';
const ACCESS_NOTE_PREFIX = 'სადარბაზო / კოდი / პარკინგი:';

function parseStructuredProfileNote(rawNote: string): {
  apartment: string;
  accessNotes: string;
  freeNote: string;
} {
  let apartment = '';
  let accessNotes = '';
  const remaining: string[] = [];

  for (const line of (rawNote || '').split('\n')) {
    const trimmed = line.trim();
    if (!apartment && trimmed.startsWith(APARTMENT_NOTE_PREFIX)) {
      apartment = trimmed.slice(APARTMENT_NOTE_PREFIX.length).trim();
    } else if (!accessNotes && trimmed.startsWith(ACCESS_NOTE_PREFIX)) {
      accessNotes = trimmed.slice(ACCESS_NOTE_PREFIX.length).trim();
    } else {
      remaining.push(line);
    }
  }

  return {
    apartment,
    accessNotes,
    freeNote: remaining.join('\n').trim(),
  };
}

function composeStructuredProfileNote(fields: {
  apartment: string;
  accessNotes: string;
  freeNote: string;
}): string {
  const lines: string[] = [];
  if (fields.apartment.trim()) {
    lines.push(`${APARTMENT_NOTE_PREFIX} ${fields.apartment.trim()}`);
  }
  if (fields.accessNotes.trim()) {
    lines.push(`${ACCESS_NOTE_PREFIX} ${fields.accessNotes.trim()}`);
  }
  if (fields.freeNote.trim()) {
    lines.push(fields.freeNote.trim());
  }
  return lines.join('\n');
}

export const CustomerProfileModal: React.FC<CustomerProfileModalProps> = ({
  open,
  initialTab = 'profile',
  startInEditMode = false,
  completionNotice = null,
  firebaseUser,
  customerProfile,
  needsPhoneCompletion,
  showPricesOnPublicSite,
  enableOnlineBooking = true,
  myBookings,
  hiddenOrderIdsByCustomer = [],
  onClose,
  onSignOut,
  onSwitchAccount,
  recentAccounts = [],
  onSaveProfile,
  onCancelBooking,
  onHideOrdersFromCabinet,
  onGoToBooking,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [activeTab, setActiveTab] = useState<'profile' | 'bookings'>(initialTab);
  const [isEditing, setIsEditing] = useState<boolean>(needsPhoneCompletion || startInEditMode);
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [switchingAccount, setSwitchingAccount] = useState(false);
  const [switchingEmail, setSwitchingEmail] = useState<string | null>(null);
  const [brokenRecentPhotos, setBrokenRecentPhotos] = useState<Record<string, boolean>>({});

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('თბილისი');
  const [district, setDistrict] = useState('');
  const [address, setAddress] = useState('');
  const [apartment, setApartment] = useState('');
  const [accessNotes, setAccessNotes] = useState('');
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

  const matchedProfile =
    customerProfile && customerProfile.uid === firebaseUser.uid ? customerProfile : null;

  const profileContentKey = matchedProfile
    ? JSON.stringify([
        matchedProfile.uid,
        matchedProfile.name || '',
        matchedProfile.phone || '',
        matchedProfile.city || '',
        matchedProfile.district || '',
        matchedProfile.address || '',
        matchedProfile.note || '',
        matchedProfile.customAvatar || '',
      ])
    : `none:${firebaseUser.uid}:${firebaseUser.displayName || ''}`;

  const wasOpenRef = useRef(false);
  const lastHydratedUidRef = useRef<string | null>(null);
  const lastHydratedContentKeyRef = useRef<string>('');

  const hydrateFromProfile = () => {
    const savedName = matchedProfile?.name || firebaseUser.displayName || '';
    const savedPhone = matchedProfile?.phone || '';
    const savedCity = (matchedProfile?.city || 'თბილისი').trim() || 'თბილისი';
    const savedDistrict = (matchedProfile?.district || '').trim();
    const savedAddress = matchedProfile?.address || '';
    const parsedNote = parseStructuredProfileNote(matchedProfile?.note || '');
    const savedAvatar = matchedProfile?.customAvatar || '';

    setName(savedName);
    setPhone(savedPhone);
    setCity(savedCity);
    setDistrict(savedDistrict);
    setAddress(savedAddress);
    setApartment(parsedNote.apartment);
    setAccessNotes(parsedNote.accessNotes);
    setNote(parsedNote.freeNote);
    setAvatarDraft(savedAvatar);
    setError(null);
  };

  // Reset modal tabs/selection/edit mode ONLY when transitioning to open === true or switching user
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    const isFreshOpen = !wasOpenRef.current || lastHydratedUidRef.current !== firebaseUser.uid;
    if (!isFreshOpen) return;

    wasOpenRef.current = true;
    lastHydratedUidRef.current = firebaseUser.uid;
    lastHydratedContentKeyRef.current = profileContentKey;
    setActiveTab(needsPhoneCompletion || startInEditMode ? 'profile' : initialTab);
    setIsEditing(needsPhoneCompletion || startInEditMode);
    setSuccessMsg(null);
    setGooglePhotoBroken(false);
    setSelectedOrderIds([]);
    setPendingDeleteAction(null);
    hydrateFromProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, firebaseUser.uid, initialTab, needsPhoneCompletion, startInEditMode]);

  // If mandatory phone completion becomes active while modal is open, keep user in profile edit mode
  useEffect(() => {
    if (open && needsPhoneCompletion && !isEditing) {
      setActiveTab('profile');
      setIsEditing(true);
    }
  }, [open, needsPhoneCompletion, isEditing]);

  // Re-hydrate ONLY when NOT editing and actual profile content fields changed (completely ignores isOnline/lastSeenAt)
  useEffect(() => {
    if (!open || !wasOpenRef.current || isEditing) return;
    if (lastHydratedContentKeyRef.current === profileContentKey) return;
    lastHydratedContentKeyRef.current = profileContentKey;
    hydrateFromProfile();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isEditing, profileContentKey]);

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
        city: city.trim() || 'თბილისი',
        district: district.trim(),
        address: address.trim(),
        note: composeStructuredProfileNote({
          apartment,
          accessNotes,
          freeNote: note,
        }),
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
        className="flex max-h-[90dvh] w-full flex-col overflow-hidden rounded-t-3xl border border-[#EAE3DF] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#110E0D] text-[#1E1B1E] dark:text-[#F5EFEA] shadow-2xl sm:max-w-xl sm:rounded-3xl"
      >
        {/* Top Modal Header */}
        <div className="shrink-0 border-b border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] px-5 pb-4 pt-5 sm:px-6">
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
                  className="h-10 w-10 shrink-0 rounded-full border border-[#9E2A4A]/25 dark:border-[#D68A77]/35 bg-[#F5F0ED] dark:bg-[#251F1C] object-cover"
                />
              ) : (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#9E2A4A]/25 dark:border-[#5D3443] bg-gradient-to-br from-[#F7E8EC] to-[#EFE1D9] dark:from-[#3A202B] dark:to-[#2A1D1B] text-sm font-bold text-[#9E2A4A] dark:text-[#F4B6C9]">
                  {initials}
                </span>
              )}
              <div className="min-w-0">
                <h2 className="text-lg font-bold tracking-tight text-[#1E1B1E] dark:text-[#F5EFEA]">ჩემი კაბინეტი</h2>
                <p className="mt-0.5 truncate text-xs text-[#756A6F] dark:text-[#C2B3AA]">
                  {firebaseUser.email || customerProfile?.email || 'პირადი სივრცე'}
                </p>
              </div>
            </div>
            {!needsPhoneCompletion && (
              <button
                type="button"
                onClick={onClose}
                aria-label="დახურვა"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#756A6F] dark:text-[#C2B3AA] transition-colors hover:bg-[#F5F0ED] dark:hover:bg-[#251F1C] hover:text-[#1E1B1E] dark:hover:text-[#F5EFEA] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            )}
          </div>

          {/* 2 Clean Tabs */}
          <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-2xl bg-[#F3ECE8] dark:bg-[#251F1C] p-1">
            <button
              type="button"
              onClick={() => {
                setActiveTab('profile');
                setError(null);
              }}
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                activeTab === 'profile'
                  ? 'bg-white dark:bg-[#322A26] text-[#9E2A4A] dark:text-[#F4B6C9] shadow-xs'
                  : 'text-[#574E52] dark:text-[#C2B3AA] hover:text-[#1E1B1E] dark:hover:text-[#F5EFEA]'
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
              className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap disabled:opacity-50 cursor-pointer ${
                activeTab === 'bookings'
                  ? 'bg-white dark:bg-[#322A26] text-[#9E2A4A] dark:text-[#F4B6C9] shadow-xs'
                  : 'text-[#574E52] dark:text-[#C2B3AA] hover:text-[#1E1B1E] dark:hover:text-[#F5EFEA]'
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
        <div className="flex-1 min-h-0 overflow-y-auto px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:px-6">
          {error && (
            <div
              role="alert"
              className="mb-4 w-full max-w-full whitespace-normal rounded-2xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/50 px-4 py-3 text-xs font-medium leading-relaxed text-rose-700 dark:text-rose-200 [overflow-wrap:anywhere] [word-break:break-word]"
            >
              {error}
            </div>
          )}

          {successMsg && (
            <div className="mb-4 flex w-full max-w-full items-start gap-2 whitespace-normal rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-4 py-3 text-xs font-medium leading-relaxed text-emerald-800 dark:text-emerald-200 [overflow-wrap:anywhere] [word-break:break-word]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* ================= TAB 1: PERSONAL PROFILE ================= */}
          {activeTab === 'profile' && (
            <div className="space-y-5">
              {(needsPhoneCompletion || completionNotice) && (
                <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs font-medium leading-relaxed text-amber-900 dark:text-amber-200">
                  {completionNotice ||
                    'ონლაინ ჩაწერის დასადასტურებლად გთხოვთ მიუთითოთ თქვენი სახელი და მოქმედი მობილურის ნომერი (5XX XX XX XX).'}
                </div>
              )}

              {/* Avatar Uploader Section */}
              <div className="flex flex-col items-center gap-4 rounded-2xl border border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] p-5 sm:flex-row sm:items-center">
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
                      className="h-[88px] w-[88px] rounded-full border-2 border-[#9E2A4A]/25 dark:border-[#D68A77]/35 bg-[#F5F0ED] dark:bg-[#251F1C] object-cover shadow-xs"
                    />
                  ) : (
                    <div className="flex h-[88px] w-[88px] items-center justify-center rounded-full border-2 border-[#9E2A4A]/25 dark:border-[#5D3443] bg-gradient-to-br from-[#F7E8EC] to-[#EFE1D9] dark:from-[#3A202B] dark:to-[#2A1D1B] text-2xl font-bold text-[#9E2A4A] dark:text-[#F4B6C9] shadow-xs">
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
                  <p className="truncate text-base font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">{displayName}</p>
                  <p className="mt-0.5 text-xs text-[#756A6F] dark:text-[#C2B3AA]">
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
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#9E2A4A] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#84203C] disabled:opacity-60 cursor-pointer"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      <span>ფოტოს შეცვლა</span>
                    </button>

                    {avatarDraft && (
                      <button
                        type="button"
                        disabled={avatarBusy}
                        onClick={() => void handleRemoveAvatar()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-[#FAF8F6] dark:bg-[#251F1C] px-3 py-2 text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA] transition-colors hover:border-rose-300 dark:hover:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-200 disabled:opacity-60 cursor-pointer"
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
                className="rounded-2xl border border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] p-5"
              >
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE9E5] dark:border-[#2C2420] pb-3.5">
                  <div>
                    <h3 className="text-sm font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">საკონტაქტო და მისამართის მონაცემები</h3>
                    <p className="mt-0.5 text-[11px] text-[#756A6F] dark:text-[#C2B3AA]">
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
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#D9CFC9] dark:border-[#3D332E] bg-[#FAF8F6] dark:bg-[#251F1C] px-3 py-1.5 text-xs font-semibold text-[#1E1B1E] dark:text-[#F5EFEA] transition-colors hover:border-[#9E2A4A] dark:hover:border-[#E598AC] hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9] cursor-pointer"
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
                      <label className="mb-1.5 block text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA]">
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
                        className="w-full rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3.5 py-2.5 text-sm text-[#1E1B1E] dark:text-[#F5EFEA] placeholder:text-[#9A8E93] dark:placeholder:text-[#8E7F78] outline-none transition-colors focus:border-[#9E2A4A] dark:focus:border-[#E598AC] disabled:bg-[#FAF8F6] dark:disabled:bg-[#171210] disabled:text-[#3F373B] dark:disabled:text-[#C2B3AA]"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                        მობილურის ნომერი (5XX XX XX XX) *
                      </label>
                      <input
                        type="tel"
                        required
                        disabled={!isEditing}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="599 12 34 56"
                        className="w-full rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3.5 py-2.5 text-sm text-[#1E1B1E] dark:text-[#F5EFEA] placeholder:text-[#9A8E93] dark:placeholder:text-[#8E7F78] outline-none transition-colors focus:border-[#9E2A4A] dark:focus:border-[#E598AC] disabled:bg-[#FAF8F6] dark:disabled:bg-[#171210] disabled:text-[#3F373B] dark:disabled:text-[#C2B3AA]"
                      />
                    </div>
                  </div>

                  {/* Read-Only Email */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                      ელფოსტა
                    </label>
                    <div className="flex items-center gap-2 rounded-xl border border-[#EAE3DF] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#171210] px-3.5 py-2.5 text-sm text-[#6B6166] dark:text-[#C2B3AA]">
                      <Mail className="h-4 w-4 shrink-0 text-[#9A8E93] dark:text-[#8E7F78]" />
                      <span className="truncate">
                        {firebaseUser.email || customerProfile?.email || '—'}
                      </span>
                    </div>
                  </div>

                  {/* 1. ქალაქი & უბანი  ->  2. ქუჩა / მისამართი (SmartAddressPicker ავტომატური შევსებით) */}
                  <SmartAddressPicker
                    variant="public"
                    disabled={!isEditing}
                    address={address}
                    city={city}
                    district={district}
                    addressLabel="ქუჩა / მისამართი"
                    addressPlaceholder="ჩაწერეთ ქუჩა და ნომერი (მაგ: წერეთლის 45)"
                    onChange={({ address: nextAddr, city: nextCity, district: nextDist }) => {
                      setAddress(nextAddr);
                      setCity(nextCity);
                      setDistrict(nextDist);
                    }}
                  />

                  {/* 3. ბინა / სართული & 4. სადარბაზო / კოდი / პარკინგი */}
                  <div className="grid gap-3.5 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                        ბინა / სართული
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        disabled={!isEditing}
                        value={apartment}
                        onChange={(e) => setApartment(e.target.value)}
                        placeholder="მაგ: ბინა 14, სართ. 5"
                        className="w-full rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3.5 py-2.5 text-sm text-[#1E1B1E] dark:text-[#F5EFEA] placeholder:text-[#9A8E93] dark:placeholder:text-[#8E7F78] outline-none transition-colors focus:border-[#9E2A4A] dark:focus:border-[#E598AC] disabled:bg-[#FAF8F6] dark:disabled:bg-[#171210] disabled:text-[#3F373B] dark:disabled:text-[#C2B3AA]"
                      />
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                        სადარბაზო / კოდი / პარკინგი
                      </label>
                      <input
                        type="text"
                        autoComplete="off"
                        disabled={!isEditing}
                        value={accessNotes}
                        onChange={(e) => setAccessNotes(e.target.value)}
                        placeholder="მაგ: სადარბაზო 2, კოდი 4560#, პარკინგი"
                        className="w-full rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3.5 py-2.5 text-sm text-[#1E1B1E] dark:text-[#F5EFEA] placeholder:text-[#9A8E93] dark:placeholder:text-[#8E7F78] outline-none transition-colors focus:border-[#9E2A4A] dark:focus:border-[#E598AC] disabled:bg-[#FAF8F6] dark:disabled:bg-[#171210] disabled:text-[#3F373B] dark:disabled:text-[#C2B3AA]"
                      />
                    </div>
                  </div>

                  {/* Note for Eko */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                      შენიშვნა ეკოსთვის (არასავალდებულო)
                    </label>
                    <textarea
                      rows={3}
                      disabled={!isEditing}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="მაგ: საყვარელი ფორმა/ფერი, ალერგია..."
                      className="w-full rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3.5 py-2.5 text-sm text-[#1E1B1E] dark:text-[#F5EFEA] placeholder:text-[#9A8E93] dark:placeholder:text-[#8E7F78] outline-none transition-colors focus:border-[#9E2A4A] dark:focus:border-[#E598AC] disabled:bg-[#FAF8F6] dark:disabled:bg-[#171210] disabled:text-[#3F373B] dark:disabled:text-[#C2B3AA]"
                    />
                  </div>
                </div>

                {/* Action Bar */}
                {isEditing && (
                  <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-[#EFE9E5] dark:border-[#2C2420] pt-4">
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#9E2A4A] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#84203C] disabled:opacity-60 cursor-pointer"
                    >
                      {busy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Check className="h-3.5 w-3.5" />
                      )}
                      <span>{busy ? 'ინახება...' : 'შენახვა'}</span>
                    </button>

                    {!needsPhoneCompletion && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleCancelEdit}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-4 py-2.5 text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA] transition-colors hover:bg-[#F5F0ED] dark:hover:bg-[#322A26] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>გაუქმება</span>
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
                            : 'border-[#E5DDD8] dark:border-[#322A26] bg-white dark:bg-[#1B1614] text-[#574E52] dark:text-[#C2B3AA] hover:border-[#9E2A4A]/50 dark:hover:border-[#E598AC]/60 hover:text-[#1E1B1E] dark:hover:text-[#F5EFEA]'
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
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] px-3.5 py-2.5">
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={allInViewSelected}
                      onChange={toggleSelectAllInView}
                      className="h-4 w-4 rounded border-[#CFC4BE] dark:border-[#4A3E38] accent-[#9E2A4A]"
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
                      className="inline-flex items-center gap-1 rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-[#FAF8F6] dark:bg-[#251F1C] px-3 py-1.5 text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA] transition-colors hover:border-rose-300 dark:hover:border-rose-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-700 dark:hover:text-rose-200 cursor-pointer"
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
                  className="rounded-2xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/45 p-3.5 space-y-2.5"
                >
                  <p className="text-xs font-bold text-rose-900 dark:text-rose-100">
                    {pendingDeleteAction.label}
                  </p>
                  <p className="text-[11px] text-rose-700 dark:text-rose-300">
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
                      className="inline-flex items-center gap-1 rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3.5 py-1.5 text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA] hover:bg-[#FAF8F6] dark:hover:bg-[#322A26] cursor-pointer"
                    >
                      <span>✕ გაუქმება</span>
                    </button>
                  </div>
                </div>
              )}

              {visibleCabinetBookings.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#1B1614] p-8 text-center">
                  <Calendar className="mx-auto h-8 w-8 text-[#B7A9A2] dark:text-[#6B5D56]" />
                  <p className="mt-3 text-sm font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
                    ჯერ გაგზავნილი შეკვეთები არ გაქვთ
                  </p>
                  <p className="mt-1 text-xs text-[#756A6F] dark:text-[#C2B3AA]">
                    დაჯავშნეთ ვიზიტი ონლაინ და აქვე აკონტროლეთ სტატუსი.
                  </p>
                  {enableOnlineBooking && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onGoToBooking();
                      }}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#9E2A4A] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#84203C] cursor-pointer"
                    >
                      <Calendar className="h-3.5 w-3.5" />
                      <span>ონლაინ ჩაწერა</span>
                    </button>
                  )}
                </div>
              ) : filteredCabinetBookings.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#1B1614] p-6 text-center text-xs font-medium text-[#756A6F] dark:text-[#C2B3AA]">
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
                      className={`rounded-2xl border p-4 shadow-xs transition-colors ${
                        isSelected
                          ? 'border-[#9E2A4A] bg-[#FFF9FB] dark:bg-[#2B1B22]'
                          : 'border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614]'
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
                              className="mt-0.5 h-4 w-4 shrink-0 rounded border-[#CFC4BE] dark:border-[#4A3E38] accent-[#9E2A4A] cursor-pointer"
                            />
                          )}
                          <div className="min-w-0">
                            <h4 className="text-sm font-bold text-[#1E1B1E] dark:text-[#F5EFEA] break-words">
                              {booking.serviceName}
                            </h4>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2">
                              {showPricesOnPublicSite && booking.servicePrice > 0 && (
                                <p className="text-xs font-semibold text-[#9E2A4A] dark:text-[#F4B6C9] tabular-nums">
                                  {booking.servicePrice} ₾
                                </p>
                              )}
                              {booking.durationMinutes && booking.durationMinutes > 0 && (
                                <span className="text-[11px] font-medium text-[#756A6F] dark:text-[#C2B3AA]">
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
                              className="flex h-7 w-7 items-center justify-center rounded-lg text-[#8D7F85] dark:text-[#A89990] hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-300 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 space-y-1.5 text-xs text-[#574E52] dark:text-[#C2B3AA]">
                        <p className="flex items-center gap-1.5 tabular-nums">
                          <Clock className="h-3.5 w-3.5 shrink-0 text-[#9E2A4A] dark:text-[#E598AC]" />
                          <span>
                            {booking.date} ·{' '}
                            {booking.timeUnknown || !booking.time
                              ? 'დრო დასაზუსტებელია'
                              : booking.time}
                          </span>
                        </p>
                        <p className="flex items-start gap-1.5">
                          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9E2A4A] dark:text-[#E598AC]" />
                          <span className="break-words">
                            {[booking.city, booking.district, booking.address]
                              .filter(Boolean)
                              .join(', ')}
                          </span>
                        </p>
                        {booking.customerPhone && (
                          <p className="flex items-center gap-1.5 tabular-nums">
                            <Phone className="h-3.5 w-3.5 shrink-0 text-[#9E2A4A] dark:text-[#E598AC]" />
                            <span>{booking.customerPhone}</span>
                          </p>
                        )}
                        {booking.note && (
                          <p className="rounded-xl bg-[#FAF8F6] dark:bg-[#251F1C] px-3 py-2 text-xs text-[#574E52] dark:text-[#C2B3AA] break-words [overflow-wrap:anywhere]">
                            შენიშვნა: {booking.note}
                          </p>
                        )}
                        {booking.adminComment && (
                          <div className="flex items-start gap-1.5 rounded-xl border border-violet-200 dark:border-violet-800/70 bg-violet-50 dark:bg-violet-950/40 px-3 py-2 text-xs text-violet-900 dark:text-violet-200 break-words [overflow-wrap:anywhere]">
                            <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-600 dark:text-violet-300" />
                            <span>
                              <strong className="font-bold">ეკოს კომენტარი:</strong>{' '}
                              {booking.adminComment}
                            </span>
                          </div>
                        )}
                      </div>

                      {canCancel && (
                        <div className="mt-3 border-t border-[#EFE9E5] dark:border-[#2C2420] pt-3">
                          {confirmCancelId === booking.id ? (
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-medium text-[#574E52] dark:text-[#C2B3AA]">
                                ნამდვილად გავაუქმოთ შეკვეთა?
                              </span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={cancellingId === booking.id}
                                  onClick={() => void handleConfirmCancelBooking(booking)}
                                  className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                                >
                                  {cancellingId === booking.id ? 'უქმდება...' : 'დიახ, გაუქმება'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmCancelId(null)}
                                  className="rounded-lg border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3 py-1.5 font-medium text-[#574E52] dark:text-[#C2B3AA] cursor-pointer"
                                >
                                  არა
                                </button>
                              </div>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmCancelId(booking.id)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:underline cursor-pointer"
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

        {/* Fixed Account Actions Footer: Recent Accounts + Switch Account + Logout with Confirmation */}
        <div className="shrink-0 border-t border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {confirmSignOut ? (
            <div
              role="alertdialog"
              aria-label="გასვლის დადასტურება"
              data-testid="profile-signout-confirm"
              className="rounded-2xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/90 dark:bg-rose-950/45 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <span className="text-xs font-bold text-rose-900 dark:text-rose-100">
                ნამდვილად გსურთ გასვლა?
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="profile-signout-confirm-yes"
                  disabled={signingOut}
                  onClick={async () => {
                    setSigningOut(true);
                    try {
                      await onSignOut();
                      setConfirmSignOut(false);
                      onClose();
                    } finally {
                      setSigningOut(false);
                    }
                  }}
                  className="inline-flex min-h-[36px] items-center justify-center gap-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 px-3.5 py-1.5 text-xs font-bold text-white transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {signingOut ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <LogOut className="h-3.5 w-3.5" />
                  )}
                  <span>{signingOut ? 'გამოდის...' : 'კი, გასვლა'}</span>
                </button>
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => setConfirmSignOut(false)}
                  className="inline-flex min-h-[36px] items-center justify-center rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3.5 py-1.5 text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA] hover:bg-[#FAF8F6] dark:hover:bg-[#322A26] transition-colors cursor-pointer"
                >
                  გაუქმება
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2.5">
              {onSwitchAccount &&
                recentAccounts.filter(
                  (acc) =>
                    acc.email.toLowerCase() !==
                    (firebaseUser.email || customerProfile?.email || '').trim().toLowerCase()
                ).length > 0 && (
                  <div className="space-y-1.5" data-testid="profile-recent-accounts">
                    <p className="text-[11px] font-semibold text-[#756A6F] dark:text-[#C2B3AA]">
                      სწრაფი გადართვა (ბოლო ანგარიშები)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {recentAccounts
                        .filter(
                          (acc) =>
                            acc.email.toLowerCase() !==
                            (firebaseUser.email || customerProfile?.email || '').trim().toLowerCase()
                        )
                        .slice(0, 3)
                        .map((acc) => {
                          const isBusyThis = switchingEmail === acc.email;
                          const showPhoto = Boolean(acc.photoURL && !brokenRecentPhotos[acc.email]);
                          return (
                            <button
                              key={acc.email}
                              type="button"
                              disabled={switchingAccount || signingOut}
                              onClick={async () => {
                                setSwitchingAccount(true);
                                setSwitchingEmail(acc.email);
                                try {
                                  await onSwitchAccount(acc.email);
                                } finally {
                                  setSwitchingAccount(false);
                                  setSwitchingEmail(null);
                                }
                              }}
                              title={acc.email}
                              className="inline-flex min-h-[38px] max-w-full items-center gap-2 rounded-xl border border-[#EAE3DF] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#251F1C] px-2.5 py-1.5 text-left transition-colors hover:border-[#9E2A4A]/50 dark:hover:border-[#E598AC]/60 disabled:opacity-60 cursor-pointer"
                            >
                              {isBusyThis ? (
                                <Loader2 className="h-5 w-5 shrink-0 animate-spin text-[#9E2A4A] dark:text-[#F4B6C9]" />
                              ) : showPhoto ? (
                                <img
                                  src={acc.photoURL}
                                  alt={acc.name}
                                  referrerPolicy="no-referrer"
                                  onError={() =>
                                    setBrokenRecentPhotos((prev) => ({
                                      ...prev,
                                      [acc.email]: true,
                                    }))
                                  }
                                  className="h-6 w-6 shrink-0 rounded-full object-cover"
                                />
                              ) : (
                                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#9E2A4A]/15 text-[10px] font-bold text-[#9E2A4A] dark:text-[#F4B6C9]">
                                  {getClientInitials(acc.name)}
                                </span>
                              )}
                              <span className="min-w-0 leading-tight">
                                <span className="block truncate max-w-[140px] text-[11px] font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
                                  {acc.name}
                                </span>
                                <span className="block truncate max-w-[140px] text-[10px] text-[#756A6F] dark:text-[#C2B3AA]">
                                  {acc.email}
                                </span>
                              </span>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}

              <div className="grid grid-cols-2 gap-2.5">
                {onSwitchAccount ? (
                  <button
                    type="button"
                    data-testid="profile-switch-account-btn"
                    disabled={switchingAccount || signingOut}
                    onClick={async () => {
                      setSwitchingAccount(true);
                      setSwitchingEmail(null);
                      try {
                        await onSwitchAccount();
                      } finally {
                        setSwitchingAccount(false);
                      }
                    }}
                    className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-[#FAF8F6] dark:bg-[#251F1C] px-3 py-2 text-xs font-bold text-[#1E1B1E] dark:text-[#F5EFEA] hover:border-[#9E2A4A]/50 dark:hover:border-[#E598AC]/60 hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9] transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {switchingAccount && !switchingEmail ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                    ) : (
                      <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                    )}
                    <span className="truncate">ანგარიშის შეცვლა</span>
                  </button>
                ) : (
                  <div />
                )}

                <button
                  type="button"
                  data-testid="profile-signout-btn"
                  disabled={switchingAccount || signingOut}
                  onClick={() => setConfirmSignOut(true)}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-3 py-2 text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-950/55 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" />
                  <span>გასვლა</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
