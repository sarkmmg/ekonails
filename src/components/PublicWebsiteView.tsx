import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRight,
  Calendar,
  LogIn,
  LogOut,
  Newspaper,
  Settings,
  ShoppingBag,
  Sparkles,
  X,
} from 'lucide-react';
import { GEORGIA_CITIES, GEORGIA_DISTRICTS } from '../data/georgiaLocations';
import {
  HERO_STUDIO_IMAGE_URL,
  createStarterPortfolioItems,
  createStarterPublicPosts,
  getDefaultServiceThumbnail,
  resolveServiceThumbnail,
} from '../data/publicStarterData';
import { createDefaultServices } from '../data/sampleData';
import {
  CustomerProfile,
  PublicAiBookingDraft,
  PublicAiConfig,
  PublicBooking,
  PublicPortfolioCategory,
  PublicPortfolioItem,
  PublicPost,
  PublicSiteSettings,
} from '../types';
import {
  PORTFOLIO_CATEGORIES,
  SUPER_ADMIN_EMAIL,
  getPortfolioCategoryLabel,
  normalizeGeorgianPhone,
} from '../utils/cmsUtils';
import { formatFriendlyFirestoreOrAuthErrorKa } from '../utils/firebaseConfig';
import { PublicServiceCatalogItem } from '../services/publicSiteFirebase';
import { getClientInitials, resolveCustomerProfileAvatarSrc } from '../utils/avatarUtils';
import {
  DEFAULT_PUBLIC_AVAILABILITY,
  PublicAvailabilityState,
  PublicCartItem,
} from '../utils/publicAvailability';
import { CustomerProfileModal, SaveCustomerProfileInput } from './CustomerProfileModal';
import { EkoLogo } from './EkoLogo';
import { GeorgianKeyboardTogglePill } from './GeorgianKeyboardController';
import { PublicAiConsultantWidget } from './PublicAiConsultantWidget';
import { PublicSmartOrdersSection } from './PublicSmartOrdersSection';

interface PublicWebsiteViewProps {
  firebaseUser: User | null;
  isAdmin: boolean;
  adminAccessResolved?: boolean;
  onOpenAdminPanel: () => void;
  siteSettings: PublicSiteSettings;
  publicAiConfig: PublicAiConfig;
  publicAvailability?: PublicAvailabilityState;
  geminiModel?: string;
  portfolioItems: PublicPortfolioItem[];
  posts: PublicPost[];
  publicServices: PublicServiceCatalogItem[];
  customerProfile: CustomerProfile | null;
  customerProfileLoaded: boolean;
  myBookings: PublicBooking[];
  onSignInGoogle: () => Promise<void>;
  onSignInEmail: (email: string, password: string) => Promise<void>;
  onSignUpEmail: (params: {
    email: string;
    password: string;
    name: string;
    phone: string;
    city: string;
    district: string;
    address: string;
  }) => Promise<void>;
  onSignOut: () => Promise<void>;
  onSaveCustomerProfile: (params: SaveCustomerProfileInput) => Promise<void>;
  onUpdateCustomerHiddenOrders?: (patch: {
    hiddenOrderIdsOnMain?: string[];
    hiddenOrderIdsByCustomer?: string[];
  }) => Promise<void> | void;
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
  onSubmitAiChatBooking: (draft: PublicAiBookingDraft) => Promise<void>;
  onCancelPublicBooking: (booking: PublicBooking) => Promise<void>;
}

function formatPostDate(value: string | number): string {
  try {
    return new Date(value).toLocaleDateString('ka-GE', {
      year: 'numeric',
      month: 'long',
      day: 'numeric',
    });
  } catch {
    return '';
  }
}

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  if (code === 'auth/email-already-in-use') {
    return 'ეს ელ.ფოსტა უკვე რეგისტრირებულია — სცადეთ შესვლა.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'ელ.ფოსტა ან პაროლი არასწორია.';
  }
  if (code === 'auth/weak-password') {
    return 'პაროლი უნდა შეიცავდეს მინიმუმ 6 სიმბოლოს.';
  }
  if (code === 'auth/invalid-email') {
    return 'ელ.ფოსტის ფორმატი არასწორია.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'ავტორიზაციის ფანჯარა დაიხურა.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'ელ.ფოსტით შესვლა დროებით გამორთულია — სცადეთ Google-ით შესვლა.';
  }
  return formatFriendlyFirestoreOrAuthErrorKa(err, 'ავტორიზაცია ვერ შესრულდა. სცადეთ თავიდან.');
}

export const PublicWebsiteView: React.FC<PublicWebsiteViewProps> = ({
  firebaseUser,
  isAdmin,
  adminAccessResolved = true,
  onOpenAdminPanel,
  siteSettings,
  publicAiConfig,
  publicAvailability = DEFAULT_PUBLIC_AVAILABILITY,
  geminiModel,
  portfolioItems,
  posts,
  publicServices,
  customerProfile,
  customerProfileLoaded,
  myBookings,
  onSignInGoogle,
  onSignInEmail,
  onSignUpEmail,
  onSignOut,
  onSaveCustomerProfile,
  onUpdateCustomerHiddenOrders,
  onSubmitPublicBooking,
  onSubmitAiChatBooking,
  onCancelPublicBooking,
}) => {
  const starterPortfolio = useMemo(() => createStarterPortfolioItems(), []);
  const starterPosts = useMemo(() => createStarterPublicPosts(), []);
  const defaultServices = useMemo(
    () =>
      createDefaultServices('public').map((s) => ({
        id: s.id,
        name: s.name,
        durationMinutes: s.durationMinutes,
        price: s.price,
        sortOrder: s.sortOrder,
        imageUrl: s.imageUrl || '',
      })),
    []
  );

  const visiblePortfolio = portfolioItems.length > 0 ? portfolioItems : starterPortfolio;
  const visiblePosts = posts.length > 0 ? posts : starterPosts;
  const visibleServices = publicServices.length > 0 ? publicServices : defaultServices;

  const [selectedCategory, setSelectedCategory] = useState<'all' | PublicPortfolioCategory>('all');
  const [lightboxItem, setLightboxItem] = useState<PublicPortfolioItem | null>(null);

  // Auth modal state
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authTab, setAuthTab] = useState<'login' | 'signup'>('login');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [signupName, setSignupName] = useState('');
  const [signupPhone, setSignupPhone] = useState('');
  const [signupCity, setSignupCity] = useState('თბილისი');
  const [signupDistrict, setSignupDistrict] = useState('საბურთალო');
  const [signupAddress, setSignupAddress] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Customer personal profile modal ("ჩემი კაბინეტი")
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileModalTab, setProfileModalTab] = useState<'profile' | 'bookings'>('profile');
  const [profileCompletionNotice, setProfileCompletionNotice] = useState<string | null>(null);
  const [returnToOrdersAfterProfileSave, setReturnToOrdersAfterProfileSave] = useState(false);
  const [navPhotoBroken, setNavPhotoBroken] = useState(false);

  // Smart Cart & Free-Slot Booking state ("🛍️ ჩემი შეკვეთები")
  const [cartItems, setCartItems] = useState<PublicCartItem[]>([]);
  const [orderStep, setOrderStep] = useState<'cart' | 'schedule'>('cart');
  const [duplicateConfirmService, setDuplicateConfirmService] =
    useState<PublicServiceCatalogItem | null>(null);
  const [pendingServiceAfterAuth, setPendingServiceAfterAuth] =
    useState<PublicServiceCatalogItem | null>(null);

  const effectiveIsAdmin = Boolean(
    isAdmin || (firebaseUser?.email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL
  );

  const matchedCustomerProfile =
    firebaseUser && customerProfile && customerProfile.uid === firebaseUser.uid
      ? customerProfile
      : null;

  const hasSavedValidPhone = Boolean(
    matchedCustomerProfile && normalizeGeorgianPhone(matchedCustomerProfile.phone).valid
  );

  // NEVER trap an authorized Admin inside the mandatory phone-number modal!
  const needsPhoneCompletion = Boolean(
    firebaseUser &&
      adminAccessResolved &&
      customerProfileLoaded &&
      !effectiveIsAdmin &&
      !hasSavedValidPhone
  );

  const customerDisplayName =
    matchedCustomerProfile?.name || firebaseUser?.displayName || 'მომხმარებელი';
  const customerAvatarSrc = resolveCustomerProfileAvatarSrc(
    matchedCustomerProfile,
    firebaseUser?.photoURL,
    navPhotoBroken
  );
  const customerInitials = getClientInitials(customerDisplayName);

  // Per-user hidden order IDs (main-page dismiss + Cabinet history soft-delete) with localStorage fallback
  const [localHiddenMainIds, setLocalHiddenMainIds] = useState<string[]>([]);
  const [localHiddenCabinetIds, setLocalHiddenCabinetIds] = useState<string[]>([]);

  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid) {
      setLocalHiddenMainIds([]);
      setLocalHiddenCabinetIds([]);
      return;
    }
    try {
      const rawMain = localStorage.getItem(`ekonails_hidden_main_orders_v1_${uid}`);
      const rawCab = localStorage.getItem(`ekonails_hidden_cabinet_orders_v1_${uid}`);
      const parsedMain = rawMain ? JSON.parse(rawMain) : [];
      const parsedCab = rawCab ? JSON.parse(rawCab) : [];
      setLocalHiddenMainIds(
        Array.isArray(parsedMain) ? parsedMain.filter((x): x is string => typeof x === 'string') : []
      );
      setLocalHiddenCabinetIds(
        Array.isArray(parsedCab) ? parsedCab.filter((x): x is string => typeof x === 'string') : []
      );
    } catch {
      setLocalHiddenMainIds([]);
      setLocalHiddenCabinetIds([]);
    }
  }, [firebaseUser?.uid]);

  const hiddenOrderIdsOnMain = useMemo(() => {
    const set = new Set<string>([
      ...localHiddenMainIds,
      ...(matchedCustomerProfile?.hiddenOrderIdsOnMain || []),
    ]);
    return Array.from(set).slice(-300);
  }, [localHiddenMainIds, matchedCustomerProfile?.hiddenOrderIdsOnMain]);

  const hiddenOrderIdsByCustomer = useMemo(() => {
    const set = new Set<string>([
      ...localHiddenCabinetIds,
      ...(matchedCustomerProfile?.hiddenOrderIdsByCustomer || []),
    ]);
    return Array.from(set).slice(-300);
  }, [localHiddenCabinetIds, matchedCustomerProfile?.hiddenOrderIdsByCustomer]);

  const handleDismissOrderFromMain = (bookingId: string) => {
    const uid = firebaseUser?.uid;
    const nextMain = Array.from(new Set([...hiddenOrderIdsOnMain, bookingId])).slice(-300);
    setLocalHiddenMainIds(nextMain);
    if (uid) {
      try {
        localStorage.setItem(`ekonails_hidden_main_orders_v1_${uid}`, JSON.stringify(nextMain));
      } catch {
        // ignore storage quota errors
      }
    }
    void onUpdateCustomerHiddenOrders?.({ hiddenOrderIdsOnMain: nextMain });
  };

  const handleHideOrdersFromCabinet = async (bookingIds: string[]) => {
    if (bookingIds.length === 0) return;
    const uid = firebaseUser?.uid;
    const nextCabinet = Array.from(new Set([...hiddenOrderIdsByCustomer, ...bookingIds])).slice(-300);
    const nextMain = Array.from(new Set([...hiddenOrderIdsOnMain, ...bookingIds])).slice(-300);
    setLocalHiddenCabinetIds(nextCabinet);
    setLocalHiddenMainIds(nextMain);
    if (uid) {
      try {
        localStorage.setItem(`ekonails_hidden_cabinet_orders_v1_${uid}`, JSON.stringify(nextCabinet));
        localStorage.setItem(`ekonails_hidden_main_orders_v1_${uid}`, JSON.stringify(nextMain));
      } catch {
        // ignore storage quota errors
      }
    }
    await onUpdateCustomerHiddenOrders?.({
      hiddenOrderIdsByCustomer: nextCabinet,
      hiddenOrderIdsOnMain: nextMain,
    });
  };

  const totalCartCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.quantity, 0),
    [cartItems]
  );
  const totalCartDuration = useMemo(
    () => cartItems.reduce((sum, item) => sum + item.durationMinutes * item.quantity, 0),
    [cartItems]
  );

  const openAuthModal = (tab: 'login' | 'signup' = 'login') => {
    setAuthTab(tab);
    setAuthEmail('');
    setAuthPassword('');
    setSignupName('');
    setSignupPhone('');
    setSignupCity('თბილისი');
    setSignupDistrict('საბურთალო');
    setSignupAddress('');
    setAuthError(null);
    setAuthModalOpen(true);
  };

  // Clear cached user state on Sign Out, or add queued service on Sign In
  useEffect(() => {
    setNavPhotoBroken(false);
    if (!firebaseUser) {
      setProfileModalOpen(false);
      setProfileCompletionNotice(null);
      setReturnToOrdersAfterProfileSave(false);
      setAuthEmail('');
      setAuthPassword('');
      setSignupName('');
      setSignupPhone('');
      setSignupAddress('');
      setAuthError(null);
      return;
    }
    if (pendingServiceAfterAuth) {
      const svc = pendingServiceAfterAuth;
      setPendingServiceAfterAuth(null);
      addServiceToCartDirect(svc);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firebaseUser]);

  // Automatically prompt phone completion after first Google login ONLY for non-admin customers
  useEffect(() => {
    if (needsPhoneCompletion && !effectiveIsAdmin) {
      setProfileModalTab('profile');
      setProfileModalOpen(true);
    }
  }, [needsPhoneCompletion, effectiveIsAdmin]);

  // Escape closes lightbox or duplicate confirmation dialog
  useEffect(() => {
    if (!lightboxItem && !duplicateConfirmService) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxItem(null);
        setDuplicateConfirmService(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxItem, duplicateConfirmService]);

  const filteredPortfolio = useMemo(() => {
    if (selectedCategory === 'all') return visiblePortfolio;
    return visiblePortfolio.filter((item) => item.category === selectedCategory);
  }, [visiblePortfolio, selectedCategory]);

  const openCustomerProfile = (
    tab: 'profile' | 'bookings' = 'profile',
    notice: string | null = null,
    returnToOrders = false
  ) => {
    setProfileModalTab(tab);
    setProfileCompletionNotice(notice);
    setReturnToOrdersAfterProfileSave(returnToOrders);
    setProfileModalOpen(true);
  };

  const handleSaveProfileAndReturn = async (params: SaveCustomerProfileInput) => {
    await onSaveCustomerProfile(params);
    if (returnToOrdersAfterProfileSave) {
      setReturnToOrdersAfterProfileSave(false);
      setProfileCompletionNotice(null);
      setProfileModalOpen(false);
      scrollToSection('my-orders');
    }
  };

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const addServiceToCartDirect = (svc: PublicServiceCatalogItem) => {
    setCartItems((prev) => {
      const idx = prev.findIndex((it) => it.serviceId === svc.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          serviceId: svc.id,
          serviceName: svc.name,
          durationMinutes: Math.max(15, svc.durationMinutes || 60),
          price: Math.max(0, svc.price || 0),
          imageUrl: resolveServiceThumbnail(svc),
          quantity: 1,
          visitGroupId: 'visit-1',
        },
      ];
    });
  };

  const handleSelectServiceToCart = (svc: PublicServiceCatalogItem) => {
    if (!firebaseUser && !siteSettings.allowGuestBooking) {
      setPendingServiceAfterAuth(svc);
      openAuthModal('login');
      return;
    }
    const alreadyInCart = cartItems.some((it) => it.serviceId === svc.id);
    if (alreadyInCart) {
      setDuplicateConfirmService(svc);
      return;
    }
    addServiceToCartDirect(svc);
  };

  const handleUpdateCartQty = (serviceId: string, visitGroupId: string, delta: number) => {
    setCartItems((prev) =>
      prev
        .map((it) =>
          it.serviceId === serviceId && it.visitGroupId === visitGroupId
            ? { ...it, quantity: it.quantity + delta }
            : it
        )
        .filter((it) => it.quantity > 0)
    );
  };

  const handleRemoveCartItem = (serviceId: string, visitGroupId: string) => {
    setCartItems((prev) =>
      prev.filter((it) => !(it.serviceId === serviceId && it.visitGroupId === visitGroupId))
    );
  };

  const handleSplitCartItemToNewDay = (serviceId: string, visitGroupId: string) => {
    const newGroupId = `visit-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    setCartItems((prev) =>
      prev.map((it) =>
        it.serviceId === serviceId && it.visitGroupId === visitGroupId
          ? { ...it, visitGroupId: newGroupId }
          : it
      )
    );
  };

  const handleMergeCartItemToFirstGroup = (serviceId: string, visitGroupId: string) => {
    setCartItems((prev) => {
      const firstGroupId = prev[0]?.visitGroupId || 'visit-1';
      return prev.map((it) =>
        it.serviceId === serviceId && it.visitGroupId === visitGroupId
          ? { ...it, visitGroupId: firstGroupId }
          : it
      );
    });
  };

  const handleGoogleAuth = async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await onSignInGoogle();
      setAuthModalOpen(false);
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (authTab === 'signup') {
      const normalized = normalizeGeorgianPhone(signupPhone);
      if (!signupName.trim()) {
        setAuthError('გთხოვთ მიუთითოთ თქვენი სახელი.');
        return;
      }
      if (!normalized.valid) {
        setAuthError('აუცილებელია სწორი მობილურის ნომერი (მაგ: 599 12 34 56).');
        return;
      }
      if (authPassword.length < 6) {
        setAuthError('პაროლი უნდა შედგებოდეს მინიმუმ 6 სიმბოლოსგან.');
        return;
      }
    }

    setAuthBusy(true);
    try {
      if (authTab === 'login') {
        await onSignInEmail(authEmail, authPassword);
      } else {
        await onSignUpEmail({
          email: authEmail,
          password: authPassword,
          name: signupName.trim(),
          phone: signupPhone.trim(),
          city: signupCity,
          district: signupDistrict,
          address: signupAddress.trim(),
        });
      }
      setAuthModalOpen(false);
      setAuthPassword('');
    } catch (err) {
      setAuthError(mapFirebaseAuthError(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCancelBookingById = async (bookingId: string) => {
    const found = myBookings.find((b) => b.id === bookingId);
    if (found) {
      await onCancelPublicBooking(found);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F6] text-[#1E1B1E] selection:bg-rose-200 selection:text-rose-950">
      {/* Sticky Top Navigation Bar (Clean 3-Zone Header, Zero Overflow on <420px Mobile) */}
      <header className="sticky top-0 z-40 border-b border-[#EAE3DF] bg-[#FAF8F6]/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 sm:h-16 max-w-6xl items-center justify-between gap-1.5 sm:gap-3 px-2.5 sm:px-6 overflow-x-clip">
          {/* Left: Brand Emblem & Single-Line Wordmark */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex min-w-0 shrink-0 items-center gap-1.5 sm:gap-2.5 text-left transition-opacity hover:opacity-85"
          >
            <EkoLogo variant="public" className="h-8 w-8 sm:h-10 sm:w-10 shrink-0" />
            <span className="flex flex-col leading-tight">
              <span className="whitespace-nowrap text-[14px] sm:text-base font-bold tracking-tight text-[#1E1B1E]">
                ეკოNail
              </span>
              <span className="hidden text-[11px] font-medium text-[#756A6F] sm:inline">
                გამოძახებით სერვისი
              </span>
            </span>
          </button>

          {/* Center: Desktop Anchor Navigation */}
          <nav className="hidden items-center gap-7 text-sm font-medium text-[#574E52] md:flex">
            <button
              type="button"
              onClick={() => scrollToSection('portfolio')}
              className="transition-colors hover:text-[#9E2A4A]"
            >
              ნამუშევრები
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('news')}
              className="transition-colors hover:text-[#9E2A4A]"
            >
              სიახლეები
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('services')}
              className="transition-colors hover:text-[#9E2A4A]"
            >
              მომსახურებები
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('my-orders')}
              className="inline-flex items-center gap-1.5 transition-colors hover:text-[#9E2A4A]"
            >
              <span>🛍️ ჩემი შეკვეთები</span>
              {totalCartCount > 0 && (
                <span className="rounded-full bg-[#9E2A4A] px-1.5 py-0.5 text-[10px] font-bold text-white">
                  {totalCartCount}
                </span>
              )}
            </button>
          </nav>

          {/* Right: Georgian Keyboard Toggle + Admin Toggle + Customer Auth */}
          <div className="flex min-w-0 shrink-0 items-center gap-1 sm:gap-2">
            <GeorgianKeyboardTogglePill variant="public" />
            {effectiveIsAdmin && (
              <button
                type="button"
                onClick={onOpenAdminPanel}
                className="inline-flex shrink-0 items-center gap-1 sm:gap-1.5 rounded-xl border border-[#1E1B1E]/15 bg-[#1E1B1E] px-2 sm:px-3 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#352F35]"
              >
                <Settings className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden min-[380px]:inline">ადმინ-პანელი</span>
                <span className="min-[380px]:hidden">ადმინი</span>
              </button>
            )}

            {firebaseUser ? (
              <div className="flex shrink-0 items-center gap-1 sm:gap-2">
                <button
                  type="button"
                  onClick={() => openCustomerProfile('profile')}
                  className="inline-flex shrink-0 items-center gap-1.5 sm:gap-2 rounded-full border border-[#E5DDD8] bg-white p-0.5 min-[420px]:py-1 min-[420px]:pl-1 min-[420px]:pr-2.5 sm:pr-3 text-left transition-all hover:border-[#9E2A4A]/50 hover:bg-[#FAF6F4]"
                  title="ჩემი პროფილი"
                >
                  {customerAvatarSrc ? (
                    <img
                      src={customerAvatarSrc}
                      alt={customerDisplayName}
                      referrerPolicy="no-referrer"
                      onError={() => {
                        if (
                          !matchedCustomerProfile?.customAvatar &&
                          !matchedCustomerProfile?.whatsappAvatar
                        ) {
                          setNavPhotoBroken(true);
                        }
                      }}
                      className="h-7 w-7 shrink-0 rounded-full border border-[#9E2A4A]/20 object-cover"
                    />
                  ) : (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F7E8EC] text-[11px] font-bold text-[#9E2A4A]">
                      {customerInitials}
                    </span>
                  )}
                  <span className="hidden min-[420px]:flex min-w-0 flex-col leading-tight">
                    <span className="max-w-[76px] truncate text-xs font-semibold text-[#1E1B1E] sm:max-w-[130px]">
                      {customerDisplayName}
                    </span>
                    <span className="hidden text-[10px] font-medium text-[#9E2A4A] sm:block">
                      ჩემი პროფილი
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex shrink-0 items-center justify-center gap-1 rounded-xl border border-[#E5DDD8] bg-white p-1.5 sm:px-2.5 sm:py-2 text-xs font-medium text-[#574E52] transition-colors hover:bg-[#F3ECE8]"
                  title="გასვლა"
                  aria-label="გასვლა"
                >
                  <LogOut className="h-3.5 w-3.5 shrink-0" />
                  <span className="hidden sm:inline">გასვლა</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#E5DDD8] bg-white px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-[#1E1B1E] whitespace-nowrap transition-colors hover:border-[#9E2A4A]/40 hover:text-[#9E2A4A]"
              >
                <LogIn className="h-3.5 w-3.5 shrink-0" />
                <span>შესვლა</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Editorial Hero Section */}
      <section className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 lg:pb-24 lg:pt-14">
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-6">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9E2A4A]">
              მობილური სტუდია · თბილისი და რეგიონები
            </p>
            <h1 className="mt-4 text-4xl font-bold leading-[1.12] tracking-tight text-[#1E1B1E] sm:text-5xl">
              ეკოNail
            </h1>
            <p className="mt-4 text-lg leading-relaxed text-[#574E52] sm:text-xl">
              მანიკური და პედიკური გამოძახებით — თბილისი და რეგიონები
            </p>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-[#756A6F]">
              სრულად სტერილური ინსტრუმენტები · პრემიუმ გელ-ლაქის პალიტრა · კომფორტული ვიზიტი
              თქვენს სახლში ან ოფისში.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={() => scrollToSection('services')}
                className="inline-flex items-center gap-2 rounded-xl bg-[#9E2A4A] px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#84203C]"
              >
                <ShoppingBag className="h-4 w-4" />
                <span>პროცედურების არჩევა</span>
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('my-orders')}
                className="inline-flex items-center gap-2 rounded-xl border border-[#D9CFC9] bg-white px-6 py-3.5 text-sm font-semibold text-[#1E1B1E] transition-colors hover:border-[#9E2A4A] hover:text-[#9E2A4A]"
              >
                <Calendar className="h-4 w-4" />
                <span>ჩემი შეკვეთები</span>
              </button>
            </div>

            <div className="mt-10 grid max-w-md grid-cols-3 gap-6 border-t border-[#EAE3DF] pt-6">
              <div>
                <p className="text-lg font-bold text-[#1E1B1E]">100%</p>
                <p className="mt-0.5 text-xs text-[#756A6F]">სტერილურობა</p>
              </div>
              <div>
                <p className="text-lg font-bold text-[#1E1B1E]">ადგილზე</p>
                <p className="mt-0.5 text-xs text-[#756A6F]">სახლში ვიზიტი</p>
              </div>
              <div>
                <p className="text-lg font-bold text-[#1E1B1E]">09:00–21:00</p>
                <p className="mt-0.5 text-xs text-[#756A6F]">მოქნილი გრაფიკი</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-3xl border border-[#EAE3DF] bg-white shadow-[0_20px_50px_-24px_rgba(30,27,30,0.22)]">
              <img
                src={HERO_STUDIO_IMAGE_URL}
                alt="ეკოNail — სტუდიური მანიკურის ნამუშევარი"
                className="aspect-[4/3] w-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Section 1: Portfolio Gallery */}
      <section id="portfolio" className="border-t border-[#EAE3DF] bg-white py-16 lg:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9E2A4A]">
                გალერეა
              </p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#1E1B1E] sm:text-3xl">
                ნამუშევრების გალერეა
              </h2>
            </div>

            {/* Interactive Category Filter Tabs */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                  selectedCategory === 'all'
                    ? 'bg-[#1E1B1E] text-white'
                    : 'bg-[#F5F0ED] text-[#574E52] hover:bg-[#EAE2DD]'
                }`}
              >
                ყველა
              </button>
              {PORTFOLIO_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                    selectedCategory === cat.id
                      ? 'bg-[#1E1B1E] text-white'
                      : 'bg-[#F5F0ED] text-[#574E52] hover:bg-[#EAE2DD]'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filteredPortfolio.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setLightboxItem(item)}
                className="group overflow-hidden rounded-2xl border border-[#EAE3DF] bg-[#FAF8F6] text-left transition-all hover:-translate-y-0.5 hover:border-[#D3C4BC] hover:shadow-md"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-[#F1EAE6]">
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                </div>
                <div className="p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9E2A4A]">
                    {getPortfolioCategoryLabel(item.category)}
                  </p>
                  <h3 className="mt-1 text-base font-bold text-[#1E1B1E]">{item.title}</h3>
                  {item.description && (
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#6B6166]">
                      {item.description}
                    </p>
                  )}
                </div>
              </button>
            ))}
          </div>

          {filteredPortfolio.length === 0 && (
            <p className="mt-8 text-center text-sm text-[#756A6F]">
              ამ კატეგორიაში ნამუშევრები ჯერ არ არის დამატებული.
            </p>
          )}
        </div>
      </section>

      {/* Section 2: News & Offers */}
      <section id="news" className="border-t border-[#EAE3DF] bg-[#FAF8F6] py-16 lg:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9E2A4A]">
                სიახლეები
              </p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#1E1B1E] sm:text-3xl">
                სიახლეები და აქციები
              </h2>
            </div>
            <Newspaper className="hidden h-6 w-6 text-[#B7A9A2] sm:block" />
          </div>

          <div className="mt-9 grid grid-cols-1 gap-6 md:grid-cols-2">
            {visiblePosts.map((post) => (
              <article
                key={post.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-[#EAE3DF] bg-white"
              >
                {post.imageUrl && (
                  <div className="aspect-[16/9] w-full overflow-hidden bg-[#F1EAE6]">
                    <img
                      src={post.imageUrl}
                      alt={post.title}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </div>
                )}
                <div className="flex flex-1 flex-col p-6">
                  <p className="text-xs font-medium text-[#8A7D82]">
                    {post.authorName} · {formatPostDate(post.createdAt)}
                  </p>
                  <h3 className="mt-2 text-lg font-bold leading-snug text-[#1E1B1E]">
                    {post.title}
                  </h3>
                  <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-[#574E52]">
                    {post.body}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Section 3: Services (& Prices when enabled) */}
      <section id="services" className="border-t border-[#EAE3DF] bg-white py-16 lg:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9E2A4A]">
            {siteSettings.showPricesOnPublicSite ? 'ფასების კატალოგი' : 'ჩვენი სერვისები'}
          </p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#1E1B1E] sm:text-3xl">
            {siteSettings.showPricesOnPublicSite ? 'მომსახურებები და ფასები' : 'მომსახურებები'}
          </h2>
          <p className="mt-2 text-sm text-[#6B6166]">
            აირჩიეთ სასურველი პროცედურა — ან ჩაწერისას მიუთითეთ „ჯერ არ ვიცი“ და ერთად შევარჩიოთ.
          </p>

          <div className="mt-8 divide-y divide-[#EFE9E5] overflow-hidden rounded-2xl border border-[#EAE3DF] bg-[#FAF8F6]">
            {visibleServices.map((svc) => {
              const inCartQty = cartItems
                .filter((it) => it.serviceId === svc.id)
                .reduce((sum, it) => sum + it.quantity, 0);
              return (
                <div
                  key={svc.id}
                  className="flex flex-col justify-between gap-3.5 px-4 py-4 transition-colors hover:bg-white sm:flex-row sm:items-center sm:px-6"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <img
                      src={resolveServiceThumbnail(svc)}
                      alt={svc.name}
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const fallback = getDefaultServiceThumbnail(svc.id, svc.name);
                        if (e.currentTarget.src !== fallback) {
                          e.currentTarget.src = fallback;
                        }
                      }}
                      className="h-14 w-14 shrink-0 rounded-xl border border-[#E5D8D2] bg-[#F1EAE6] object-cover shadow-xs"
                    />
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[#1E1B1E] sm:text-base">{svc.name}</h3>
                      <p className="mt-0.5 text-xs text-[#756A6F]">
                        ხანგრძლივობა: დაახლოებით {svc.durationMinutes} წთ
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-4 pl-[70px] sm:justify-end sm:pl-0">
                    {siteSettings.showPricesOnPublicSite && (
                      <span className="text-base font-bold text-[#9E2A4A]">{svc.price} ₾</span>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSelectServiceToCart(svc)}
                      className={`min-h-[40px] rounded-xl border px-4 py-2 text-xs font-bold transition-colors cursor-pointer ${
                        inCartQty > 0
                          ? 'border-[#9E2A4A] bg-[#9E2A4A] text-white hover:bg-[#84203C]'
                          : 'border-[#D9CFC9] bg-white text-[#1E1B1E] hover:border-[#9E2A4A] hover:text-[#9E2A4A]'
                      }`}
                    >
                      {inCartQty > 0 ? `✓ არჩეულია (×${inCartQty})` : 'არჩევა'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 4: Smart Cart & Free-Slot Booking Flow ("🛍️ ჩემი შეკვეთები") */}
      <PublicSmartOrdersSection
        firebaseUser={firebaseUser}
        customerProfile={matchedCustomerProfile}
        siteSettings={siteSettings}
        publicAvailability={publicAvailability}
        cartItems={cartItems}
        step={orderStep}
        onStepChange={setOrderStep}
        onUpdateItemQty={handleUpdateCartQty}
        onRemoveItem={handleRemoveCartItem}
        onSplitItemToNewDay={handleSplitCartItemToNewDay}
        onMergeItemToFirstGroup={handleMergeCartItemToFirstGroup}
        onClearCart={() => setCartItems([])}
        myBookings={myBookings}
        hiddenOrderIdsOnMain={hiddenOrderIdsOnMain}
        hiddenOrderIdsByCustomer={hiddenOrderIdsByCustomer}
        onDismissOrderFromMain={handleDismissOrderFromMain}
        onOpenCabinetOrders={() => openCustomerProfile('bookings')}
        onSubmitPublicBooking={onSubmitPublicBooking}
        onCancelPublicBooking={handleCancelBookingById}
        onOpenAuthModal={() => openAuthModal('login')}
        onRequestProfileCompletion={(reason) => {
          openCustomerProfile('profile', reason || null, true);
        }}
      />

      {/* Footer */}
      <footer className="border-t border-[#EAE3DF] bg-white py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 text-xs text-[#756A6F] sm:flex-row sm:items-center sm:px-6">
          <div>
            <p className="text-sm font-bold text-[#1E1B1E]">ეკოNail</p>
            <p className="mt-1">მანიკური და პედიკური გამოძახებით — თბილისი და რეგიონები</p>
          </div>
          <p>© {new Date().getFullYear()} ეკოNail. ყველა უფლება დაცულია.</p>
        </div>
      </footer>

      {/* Lightbox Modal */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="relative w-full max-w-2xl overflow-hidden rounded-3xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxItem(null)}
              aria-label="დახურვა"
              className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80"
            >
              <X className="h-5 w-5" />
            </button>
            <div className="max-h-[68vh] w-full overflow-hidden bg-[#1E1B1E]">
              <img
                src={lightboxItem.imageUrl}
                alt={lightboxItem.title}
                className="mx-auto max-h-[68vh] w-full object-contain"
              />
            </div>
            <div className="p-5 sm:p-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-[#9E2A4A]">
                {getPortfolioCategoryLabel(lightboxItem.category)}
              </p>
              <h3 className="mt-1 text-lg font-bold text-[#1E1B1E]">{lightboxItem.title}</h3>
              {lightboxItem.description && (
                <p className="mt-1.5 text-sm leading-relaxed text-[#574E52]">
                  {lightboxItem.description}
                </p>
              )}
              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setLightboxItem(null);
                    scrollToSection('services');
                  }}
                  className="rounded-xl bg-[#9E2A4A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#84203C]"
                >
                  პროცედურის არჩევა
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Auth Modal (Google + Email/Password — NO Apple) */}
      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setAuthModalOpen(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-3xl bg-white p-6 shadow-2xl sm:p-7"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#1E1B1E]">
                {authTab === 'login' ? 'შესვლა ანგარიშში' : 'ახალი რეგისტრაცია'}
              </h3>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="rounded-lg p-1.5 text-[#756A6F] hover:bg-[#F5F0ED]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl bg-[#F5F0ED] p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setAuthError(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                  authTab === 'login' ? 'bg-white text-[#1E1B1E] shadow-sm' : 'text-[#6B6166]'
                }`}
              >
                შესვლა
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signup');
                  setSignupName('');
                  setSignupPhone('');
                  setAuthEmail('');
                  setAuthPassword('');
                  setAuthError(null);
                }}
                className={`rounded-lg py-2 text-xs font-semibold transition-colors ${
                  authTab === 'signup' ? 'bg-white text-[#1E1B1E] shadow-sm' : 'text-[#6B6166]'
                }`}
              >
                რეგისტრაცია
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleGoogleAuth()}
              disabled={authBusy}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-[#DED5D0] bg-white px-4 py-2.5 text-sm font-semibold text-[#1E1B1E] transition-colors hover:bg-[#FAF8F6] disabled:opacity-60"
            >
              <LogIn className="h-4 w-4 text-[#9E2A4A]" />
              <span>Google-ით გაგრძელება</span>
            </button>

            <div className="my-5 flex items-center gap-3 text-xs text-[#9A8E93]">
              <span className="h-px flex-1 bg-[#EAE3DF]" />
              <span>ან ელ.ფოსტით</span>
              <span className="h-px flex-1 bg-[#EAE3DF]" />
            </div>

            <form onSubmit={handleEmailAuthSubmit} className="space-y-3.5">
              {authTab === 'signup' && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#574E52]">
                      სახელი და გვარი *
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="off"
                      value={signupName}
                      onChange={(e) => setSignupName(e.target.value)}
                      placeholder="მაგ: გიორგი გიორგაძე"
                      className="w-full rounded-xl border border-[#DED5D0] px-3.5 py-2.5 text-sm outline-none focus:border-[#9E2A4A]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#574E52]">
                      მობილურის ნომერი (სავალდებულო) *
                    </label>
                    <input
                      type="tel"
                      required
                      value={signupPhone}
                      onChange={(e) => setSignupPhone(e.target.value)}
                      placeholder="5XX XX XX XX"
                      className="w-full rounded-xl border border-[#DED5D0] px-3.5 py-2.5 text-sm outline-none focus:border-[#9E2A4A]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#574E52]">
                        ქალაქი
                      </label>
                      <select
                        value={signupCity}
                        onChange={(e) => {
                          setSignupCity(e.target.value);
                          const dist = GEORGIA_DISTRICTS.find((d) => d.city === e.target.value);
                          setSignupDistrict(dist?.name || '');
                        }}
                        className="w-full rounded-xl border border-[#DED5D0] bg-white px-3 py-2 text-xs outline-none focus:border-[#9E2A4A]"
                      >
                        {GEORGIA_CITIES.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-[#574E52]">
                        უბანი
                      </label>
                      <input
                        type="text"
                        value={signupDistrict}
                        onChange={(e) => setSignupDistrict(e.target.value)}
                        placeholder="მაგ: საბურთალო"
                        className="w-full rounded-xl border border-[#DED5D0] px-3 py-2 text-xs outline-none focus:border-[#9E2A4A]"
                      />
                    </div>
                  </div>
                </>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#574E52]">
                  ელ.ფოსტა *
                </label>
                <input
                  type="email"
                  required
                  autoComplete={authTab === 'signup' ? 'off' : 'email'}
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full rounded-xl border border-[#DED5D0] px-3.5 py-2.5 text-sm outline-none focus:border-[#9E2A4A]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#574E52]">
                  პაროლი *
                </label>
                <input
                  type="password"
                  required
                  minLength={6}
                  autoComplete={authTab === 'signup' ? 'new-password' : 'current-password'}
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="მინიმუმ 6 სიმბოლო"
                  className="w-full rounded-xl border border-[#DED5D0] px-3.5 py-2.5 text-sm outline-none focus:border-[#9E2A4A]"
                />
              </div>

              {authError && (
                <p
                  role="alert"
                  className="w-full max-w-full whitespace-normal rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium leading-relaxed text-rose-700 [overflow-wrap:anywhere] [word-break:break-word]"
                >
                  {authError}
                </p>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-xl bg-[#9E2A4A] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#84203C] disabled:opacity-60"
              >
                {authBusy
                  ? 'მიმდინარეობს...'
                  : authTab === 'login'
                    ? 'შესვლა'
                    : 'რეგისტრაციის დასრულება'}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Compact Sticky Bottom Cart Bar (when items selected) */}
      {totalCartCount > 0 && (
        <div className="fixed bottom-4 left-4 right-20 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-40 pointer-events-none">
          <div className="pointer-events-auto flex items-center justify-between gap-3 rounded-2xl bg-[#2A141D]/95 backdrop-blur-xl border border-[#C98A9C]/35 text-white px-4 py-2.5 shadow-[0_14px_40px_rgba(30,10,18,0.45)] max-w-md mx-auto">
            <div className="min-w-0 flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-xl bg-[#9E2A4A] flex items-center justify-center shrink-0">
                <ShoppingBag className="w-4 h-4" />
              </span>
              <span className="text-xs sm:text-sm font-bold truncate">
                არჩეულია {totalCartCount} პროცედურა · ~{totalCartDuration} წთ
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setOrderStep('schedule');
                scrollToSection('my-orders');
              }}
              className="shrink-0 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white text-[#6B1D3A] hover:bg-[#FAF1F4] text-xs font-extrabold inline-flex items-center gap-1 cursor-pointer transition-colors"
            >
              <span>გაგრძელება</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Duplicate Service Confirmation Dialog */}
      {duplicateConfirmService && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setDuplicateConfirmService(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#F8EAEF] text-[#9E2A4A] flex items-center justify-center shrink-0">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-[#1E1B1E]">
                  პროცედურა უკვე კალათაშია
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#574E52]">
                  „{duplicateConfirmService.name}“ უკვე არჩეული გაქვთ. დარწმუნებული ხართ, რომ კიდევ ერთის დამატება გსურთ (მაგ. მეორე ადამიანისთვის)?
                </p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  addServiceToCartDirect(duplicateConfirmService);
                  setDuplicateConfirmService(null);
                }}
                className="flex-1 min-h-[44px] rounded-xl bg-[#9E2A4A] px-4 py-2.5 text-xs font-bold text-white hover:bg-[#84203C] cursor-pointer"
              >
                ✓ დიახ, დამატება (+1)
              </button>
              <button
                type="button"
                onClick={() => setDuplicateConfirmService(null)}
                className="min-h-[44px] rounded-xl border border-[#DED5D0] bg-white px-4 py-2.5 text-xs font-semibold text-[#574E52] hover:bg-[#FAF8F6] cursor-pointer"
              >
                ✕ არა
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Personal Profile Modal / Drawer ("ჩემი კაბინეტი") */}
      {firebaseUser && (
        <CustomerProfileModal
          open={profileModalOpen}
          initialTab={profileModalTab}
          startInEditMode={Boolean(profileCompletionNotice || returnToOrdersAfterProfileSave)}
          completionNotice={profileCompletionNotice}
          firebaseUser={firebaseUser}
          customerProfile={matchedCustomerProfile}
          needsPhoneCompletion={needsPhoneCompletion}
          showPricesOnPublicSite={siteSettings.showPricesOnPublicSite}
          myBookings={myBookings}
          hiddenOrderIdsByCustomer={hiddenOrderIdsByCustomer}
          onClose={() => {
            setProfileModalOpen(false);
            setProfileCompletionNotice(null);
            setReturnToOrdersAfterProfileSave(false);
          }}
          onSignOut={onSignOut}
          onSaveProfile={handleSaveProfileAndReturn}
          onCancelBooking={onCancelPublicBooking}
          onHideOrdersFromCabinet={handleHideOrdersFromCabinet}
          onGoToBooking={() => scrollToSection('my-orders')}
        />
      )}

      {/* Public Floating AI Consultant Chat Widget (strictly public data only) */}
      <PublicAiConsultantWidget
        publicAiConfig={publicAiConfig}
        siteSettings={siteSettings}
        services={visibleServices}
        posts={visiblePosts}
        customerProfile={matchedCustomerProfile}
        customerDisplayName={firebaseUser?.displayName || ''}
        geminiModel={geminiModel}
        isAdmin={effectiveIsAdmin}
        onConfirmAiBooking={onSubmitAiChatBooking}
      />
    </div>
  );
};
