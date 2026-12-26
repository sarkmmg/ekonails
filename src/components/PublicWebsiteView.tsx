import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  ArrowRight,
  Calendar,
  Clock,
  LogIn,
  MessageCircle,
  Moon,
  Newspaper,
  QrCode,
  ScanLine,
  Settings,
  ShoppingBag,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import {
  HERO_STUDIO_IMAGE_URL,
  createStarterPortfolioItems,
  createStarterPublicPosts,
  getDefaultServiceThumbnail,
  resolveServiceDescription,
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
  ThemeMode,
} from '../types';
import {
  PORTFOLIO_CATEGORIES,
  SUPER_ADMIN_EMAIL,
  getPortfolioCategoryLabel,
  normalizeGeorgianPhone,
  sanitizePublicSitePermissions,
} from '../utils/cmsUtils';
import { formatFriendlyFirestoreOrAuthErrorKa } from '../utils/firebaseConfig';
import { PublicServiceCatalogItem } from '../services/publicSiteFirebase';
import { getClientInitials, resolveCustomerProfileAvatarSrc } from '../utils/avatarUtils';
import {
  DEFAULT_PUBLIC_AVAILABILITY,
  PublicAvailabilityState,
  PublicCartItem,
  resolvePublicWorkingHours,
} from '../utils/publicAvailability';
import { CustomerProfileModal, SaveCustomerProfileInput } from './CustomerProfileModal';
import { EkoLogo } from './EkoLogo';
import { PublicAiConsultantWidget } from './PublicAiConsultantWidget';
import { PublicSmartOrdersSection } from './PublicSmartOrdersSection';
import { QrLoginPanel } from './QrLoginComponents';
import { SmartAddressPicker } from './SmartAddressPicker';
import { RecentAccount } from '../services/qrLogin';
import { isNativePlatformSafe } from '../utils/platform';

interface PublicWebsiteViewProps {
  firebaseUser: User | null;
  isAdmin: boolean;
  adminAccessResolved?: boolean;
  onOpenAdminPanel: () => void;
  theme?: ThemeMode;
  onToggleTheme?: () => void;
  onOpenQrScanner?: () => void;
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
  onSignInGoogle: (loginHint?: string) => Promise<void>;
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
  qrBackendUrl: string;
  recentAccounts?: RecentAccount[];
  onQrLoginSuccess?: (rememberDevice: boolean) => void;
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
  theme = 'light',
  onToggleTheme,
  onOpenQrScanner,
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
  qrBackendUrl,
  recentAccounts = [],
  onQrLoginSuccess,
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

  const publicPerms = useMemo(
    () => sanitizePublicSitePermissions(siteSettings.publicPermissions),
    [siteSettings.publicPermissions]
  );

  const visiblePortfolio = portfolioItems.length > 0 ? portfolioItems : starterPortfolio;
  const visiblePosts = posts.length > 0 ? posts : starterPosts;

  const resolvedWorkingHours = useMemo(
    () => resolvePublicWorkingHours(siteSettings, publicAvailability),
    [siteSettings, publicAvailability]
  );

  const effectivePublicAvailability = useMemo<PublicAvailabilityState>(
    () => ({
      ...publicAvailability,
      workStart: resolvedWorkingHours.workStart,
      workEnd: resolvedWorkingHours.workEnd,
    }),
    [publicAvailability, resolvedWorkingHours.workStart, resolvedWorkingHours.workEnd]
  );
  const visibleServices = publicServices.length > 0 ? publicServices : defaultServices;

  const [selectedCategory, setSelectedCategory] = useState<'all' | PublicPortfolioCategory>('all');
  const [lightboxItem, setLightboxItem] = useState<PublicPortfolioItem | null>(null);

  // Auth modal state
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authTab, setAuthTab] = useState<'login' | 'signup'>('login');
  const [qrLoginActive, setQrLoginActive] = useState(false);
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
    isAdmin ||
      (firebaseUser?.emailVerified &&
        (firebaseUser?.email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL)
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
    setQrLoginActive(false);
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

  // Enforce live Super Admin toggles without page reload
  useEffect(() => {
    if (!publicPerms.enableOnlineBooking) {
      setCartItems([]);
      setDuplicateConfirmService(null);
      setPendingServiceAfterAuth(null);
    }
  }, [publicPerms.enableOnlineBooking]);

  useEffect(() => {
    if (!publicPerms.enableCustomerAuth) {
      setAuthModalOpen(false);
      if (!effectiveIsAdmin) {
        setProfileModalOpen(false);
      }
    }
  }, [publicPerms.enableCustomerAuth, effectiveIsAdmin]);

  const handleSelectServiceToCart = (svc: PublicServiceCatalogItem) => {
    if (!publicPerms.enableOnlineBooking) return;
    if (!firebaseUser && !siteSettings.allowGuestBooking) {
      if (!publicPerms.enableCustomerAuth) return;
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

  const handleGoogleAuth = async (loginHint?: string) => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await onSignInGoogle(loginHint);
      setQrLoginActive(false);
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
    <div className="min-h-screen bg-[#FAF8F6] dark:bg-[#110E0D] text-[#1E1B1E] dark:text-[#F5EFEA] transition-colors duration-200 selection:bg-rose-200 selection:text-rose-950 dark:selection:bg-[#9E2A4A]/50 dark:selection:text-white">
      {/* Sticky Top Navigation Bar (Centered Symmetric 3-Zone Header, Zero Overflow at 100% Zoom) */}
      <header className="sticky top-0 z-40 w-full border-b border-[#EAE3DF] dark:border-[#322A26] bg-[#FAF8F6]/92 dark:bg-[#110E0D]/92 backdrop-blur-md transition-colors duration-200">
        <div className="mx-auto box-border flex h-14 sm:h-16 w-full max-w-7xl items-center justify-between gap-2 lg:gap-3 xl:gap-5 px-4 sm:px-6">
          {/* Left: Brand Emblem & Single-Line Wordmark */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex min-w-0 shrink-0 items-center gap-2 text-left transition-opacity hover:opacity-85 cursor-pointer"
          >
            <EkoLogo variant="public" className="h-8 w-8 sm:h-9 sm:w-9 shrink-0" />
            <span className="flex flex-col leading-tight">
              <span className="whitespace-nowrap text-[14px] sm:text-[15px] lg:text-base font-bold tracking-tight text-[#1E1B1E] dark:text-[#F5EFEA]">
                ეკოNail
              </span>
              <span className="hidden whitespace-nowrap text-[11px] font-medium text-[#756A6F] dark:text-[#C2B3AA] xl:inline">
                გამოძახებით სერვისი
              </span>
            </span>
          </button>

          {/* Center: Desktop Anchor Navigation */}
          <nav className="hidden min-w-0 items-center justify-center gap-2 lg:gap-3.5 xl:gap-6 text-[13px] lg:text-[13.5px] xl:text-sm font-medium text-[#574E52] dark:text-[#C2B3AA] md:flex">
            <button
              type="button"
              onClick={() => scrollToSection('portfolio')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9] cursor-pointer"
            >
              ნამუშევრები
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('news')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9] cursor-pointer"
            >
              სიახლეები
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('services')}
              className="whitespace-nowrap shrink-0 transition-colors hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9] cursor-pointer"
            >
              მომსახურებები
            </button>
            {publicPerms.enableOnlineBooking && (
              <button
                type="button"
                onClick={() => scrollToSection('my-orders')}
                className="inline-flex shrink-0 whitespace-nowrap items-center gap-1.5 transition-colors hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9] cursor-pointer"
              >
                <span>🛍️ ჩემი შეკვეთები</span>
                {totalCartCount > 0 && (
                  <span className="rounded-full bg-[#9E2A4A] px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                    {totalCartCount}
                  </span>
                )}
              </button>
            )}
          </nav>

          {/* Right: Dark/Light Theme Toggle + Admin Toggle + Customer Auth */}
          <div className="flex shrink-0 items-center gap-1.5 lg:gap-2">
            {firebaseUser && onOpenQrScanner && (
              <button
                type="button"
                onClick={onOpenQrScanner}
                title="QR სკანერი"
                aria-label="QR სკანერი"
                data-testid="public-qr-scanner-btn"
                className={`${
                  isNativePlatformSafe() ? 'inline-flex' : 'inline-flex md:hidden'
                } h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl border border-[#E5DDD8] dark:border-[#322A26] bg-white dark:bg-[#1B1614] text-[#574E52] dark:text-[#F5EFEA] transition-colors hover:border-[#9E2A4A]/40 dark:hover:border-[#D68A77]/50 hover:bg-[#F3ECE8] dark:hover:bg-[#251F1C] hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9] cursor-pointer`}
              >
                <ScanLine className="h-4 w-4 shrink-0" />
              </button>
            )}
            {onToggleTheme && (
              <button
                type="button"
                onClick={onToggleTheme}
                title={theme === 'dark' ? 'ნათელი თემა' : 'მუქი თემა'}
                aria-label={theme === 'dark' ? 'ნათელი თემა' : 'მუქი თემა'}
                data-testid="public-theme-toggle"
                className="inline-flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-xl border border-[#E5DDD8] dark:border-[#322A26] bg-white dark:bg-[#1B1614] text-[#574E52] dark:text-[#F5EFEA] transition-colors hover:border-[#9E2A4A]/40 dark:hover:border-[#D68A77]/50 hover:bg-[#F3ECE8] dark:hover:bg-[#251F1C] hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9] cursor-pointer"
              >
                {theme === 'dark' ? (
                  <Sun className="h-4 w-4 shrink-0 text-amber-300" />
                ) : (
                  <Moon className="h-4 w-4 shrink-0" />
                )}
              </button>
            )}
            {effectiveIsAdmin && (
              <button
                type="button"
                onClick={onOpenAdminPanel}
                title="ადმინ-პანელი"
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#1E1B1E]/15 dark:border-[#4A3631] bg-[#1E1B1E] dark:bg-[#9E2A4A] px-2.5 xl:px-3 py-1.5 sm:py-2 text-[11.5px] sm:text-xs font-semibold text-white whitespace-nowrap transition-colors hover:bg-[#352F35] dark:hover:bg-[#84203C] cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden xl:inline">ადმინ-პანელი</span>
                <span className="xl:hidden">ადმინი</span>
              </button>
            )}

            {firebaseUser ? (
              (publicPerms.enableCustomerAuth || effectiveIsAdmin) && (
                <button
                  type="button"
                  onClick={() => openCustomerProfile('profile')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#E5DDD8] dark:border-[#322A26] bg-white dark:bg-[#1B1614] p-0.5 min-[420px]:py-1 min-[420px]:pl-1 min-[420px]:pr-2.5 text-left transition-all hover:border-[#9E2A4A]/50 dark:hover:border-[#D68A77]/60 hover:bg-[#FAF6F4] dark:hover:bg-[#251F1C] cursor-pointer"
                  title="ჩემი პროფილი"
                  data-testid="public-profile-avatar-btn"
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
                      className="h-7 w-7 shrink-0 rounded-full border border-[#9E2A4A]/20 dark:border-[#D68A77]/30 object-cover"
                    />
                  ) : (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#F7E8EC] dark:bg-[#3A202B] text-[11px] font-bold text-[#9E2A4A] dark:text-[#F4B6C9]">
                      {customerInitials}
                    </span>
                  )}
                  <span className="hidden min-[420px]:flex min-w-0 flex-col leading-tight">
                    <span className="max-w-[78px] lg:max-w-[96px] xl:max-w-[130px] truncate text-xs font-semibold text-[#1E1B1E] dark:text-[#F5EFEA]">
                      {customerDisplayName}
                    </span>
                    <span className="hidden whitespace-nowrap text-[10px] font-medium text-[#9E2A4A] dark:text-[#F4B6C9] xl:block">
                      ჩემი პროფილი
                    </span>
                  </span>
                </button>
              )
            ) : publicPerms.enableCustomerAuth ? (
              <button
                type="button"
                onClick={() => openAuthModal('login')}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-[#E5DDD8] dark:border-[#322A26] bg-white dark:bg-[#1B1614] px-2.5 sm:px-3.5 py-1.5 sm:py-2 text-xs font-semibold text-[#1E1B1E] dark:text-[#F5EFEA] whitespace-nowrap transition-colors hover:border-[#9E2A4A]/40 dark:hover:border-[#D68A77]/60 hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9] cursor-pointer"
              >
                <LogIn className="h-3.5 w-3.5 shrink-0" />
                <span>შესვლა</span>
              </button>
            ) : null}
          </div>
        </div>
      </header>

      {/* Editorial Hero Section */}
      <section className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:px-6 lg:pb-24 lg:pt-14">
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-6">
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#9E2A4A] dark:text-[#E598AC]">
              მობილური სტუდია · თბილისი და რეგიონები
            </p>
            <h1 className="mt-3.5 text-3xl font-bold leading-[1.18] tracking-tight text-[#1E1B1E] dark:text-[#F5EFEA] sm:text-4xl lg:text-[42px] lg:leading-[1.15]">
              მანიკური და პედიკური გამოძახებით — თბილისი და რეგიონები
            </h1>
            <p className="mt-4 max-w-xl text-sm leading-relaxed text-[#756A6F] dark:text-[#C2B3AA] sm:text-[15px]">
              სრულად სტერილური ინსტრუმენტები · პრემიუმ გელ-ლაქის პალიტრა · კომფორტული ვიზიტი
              თქვენს სახლში ან ოფისში.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                onClick={() => scrollToSection('services')}
                className="inline-flex items-center gap-2 rounded-xl bg-[#9E2A4A] px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#84203C] cursor-pointer"
              >
                {publicPerms.enableOnlineBooking ? (
                  <ShoppingBag className="h-4 w-4" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>
                  {publicPerms.enableOnlineBooking
                    ? 'პროცედურების არჩევა'
                    : 'მომსახურებების ნახვა'}
                </span>
              </button>
              {publicPerms.enableOnlineBooking ? (
                <button
                  type="button"
                  onClick={() => scrollToSection('my-orders')}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#D9CFC9] dark:border-[#3A302B] bg-white dark:bg-[#1B1614] px-6 py-3.5 text-sm font-semibold text-[#1E1B1E] dark:text-[#F5EFEA] transition-colors hover:border-[#9E2A4A] dark:hover:border-[#E598AC] hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9] cursor-pointer"
                >
                  <Calendar className="h-4 w-4" />
                  <span>ჩემი შეკვეთები</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => scrollToSection('portfolio')}
                  className="inline-flex items-center gap-2 rounded-xl border border-[#D9CFC9] dark:border-[#3A302B] bg-white dark:bg-[#1B1614] px-6 py-3.5 text-sm font-semibold text-[#1E1B1E] dark:text-[#F5EFEA] transition-colors hover:border-[#9E2A4A] dark:hover:border-[#E598AC] hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9] cursor-pointer"
                >
                  <span>ნამუშევრების გალერეა</span>
                </button>
              )}
            </div>

            <div className="mt-10 grid max-w-md grid-cols-3 gap-6 border-t border-[#EAE3DF] dark:border-[#322A26] pt-6">
              <div>
                <p className="text-lg font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">100%</p>
                <p className="mt-0.5 text-xs text-[#756A6F] dark:text-[#C2B3AA]">სტერილურობა</p>
              </div>
              <div>
                <p className="text-lg font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">ადგილზე</p>
                <p className="mt-0.5 text-xs text-[#756A6F] dark:text-[#C2B3AA]">სახლში ვიზიტი</p>
              </div>
              <div>
                <p className="text-lg font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">{resolvedWorkingHours.label}</p>
                <p className="mt-0.5 text-xs text-[#756A6F] dark:text-[#C2B3AA]">მოქნილი გრაფიკი</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="overflow-hidden rounded-3xl border border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] shadow-[0_20px_50px_-24px_rgba(30,27,30,0.22)] dark:shadow-[0_20px_50px_-20px_rgba(0,0,0,0.65)]">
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
      <section id="portfolio" className="border-t border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#161211] py-16 lg:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9E2A4A] dark:text-[#E598AC]">
                გალერეა
              </p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#1E1B1E] dark:text-[#F5EFEA] sm:text-3xl">
                ნამუშევრების გალერეა
              </h2>
            </div>

            {/* Interactive Category Filter Tabs */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedCategory('all')}
                className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                  selectedCategory === 'all'
                    ? 'bg-[#1E1B1E] dark:bg-[#9E2A4A] text-white'
                    : 'bg-[#F5F0ED] dark:bg-[#251F1C] text-[#574E52] dark:text-[#C2B3AA] hover:bg-[#EAE2DD] dark:hover:bg-[#322A26]'
                }`}
              >
                ყველა
              </button>
              {PORTFOLIO_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategory(cat.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                    selectedCategory === cat.id
                      ? 'bg-[#1E1B1E] dark:bg-[#9E2A4A] text-white'
                      : 'bg-[#F5F0ED] dark:bg-[#251F1C] text-[#574E52] dark:text-[#C2B3AA] hover:bg-[#EAE2DD] dark:hover:bg-[#322A26]'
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
                className="group overflow-hidden rounded-2xl border border-[#EAE3DF] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#1B1614] text-left transition-all hover:-translate-y-0.5 hover:border-[#D3C4BC] dark:hover:border-[#4E3E37] hover:shadow-md cursor-pointer"
              >
                <div className="aspect-[4/3] w-full overflow-hidden bg-[#F1EAE6] dark:bg-[#251F1C]">
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                </div>
                <div className="p-4">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#9E2A4A] dark:text-[#E598AC]">
                    {getPortfolioCategoryLabel(item.category)}
                  </p>
                  <h3 className="mt-1 text-base font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">{item.title}</h3>
                  {item.description && (
                    <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[#6B6166] dark:text-[#C2B3AA]">
                      {item.description}
                    </p>
                  )}
                </div>
              </button>
            ))}
          </div>

          {filteredPortfolio.length === 0 && (
            <p className="mt-8 text-center text-sm text-[#756A6F] dark:text-[#C2B3AA]">
              ამ კატეგორიაში ნამუშევრები ჯერ არ არის დამატებული.
            </p>
          )}
        </div>
      </section>

      {/* Section 2: News & Offers */}
      <section id="news" className="border-t border-[#EAE3DF] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#110E0D] py-16 lg:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9E2A4A] dark:text-[#E598AC]">
                სიახლეები
              </p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#1E1B1E] dark:text-[#F5EFEA] sm:text-3xl">
                სიახლეები და აქციები
              </h2>
            </div>
            <Newspaper className="hidden h-6 w-6 text-[#B7A9A2] dark:text-[#6B5D56] sm:block" />
          </div>

          <div className="mt-9 grid grid-cols-1 gap-6 md:grid-cols-2">
            {visiblePosts.map((post) => (
              <article
                key={post.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614]"
              >
                {post.imageUrl && (
                  <div className="aspect-[16/9] w-full overflow-hidden bg-[#F1EAE6] dark:bg-[#251F1C]">
                    <img
                      src={post.imageUrl}
                      alt={post.title}
                      loading="lazy"
                      className="h-full w-full object-cover"
                    />
                  </div>
                )}
                <div className="flex flex-1 flex-col p-6">
                  <p className="text-xs font-medium text-[#8A7D82] dark:text-[#A89990]">
                    {post.authorName} · {formatPostDate(post.createdAt)}
                  </p>
                  <h3 className="mt-2 text-lg font-bold leading-snug text-[#1E1B1E] dark:text-[#F5EFEA]">
                    {post.title}
                  </h3>
                  <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-[#574E52] dark:text-[#C2B3AA]">
                    {post.body}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Section 3: Services (& Prices when enabled) */}
      <section id="services" className="border-t border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#161211] py-16 lg:py-20 transition-colors duration-200">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9E2A4A] dark:text-[#E598AC]">
            {siteSettings.showPricesOnPublicSite ? 'ფასების კატალოგი' : 'ჩვენი სერვისები'}
          </p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#1E1B1E] dark:text-[#F5EFEA] sm:text-3xl">
            {siteSettings.showPricesOnPublicSite ? 'მომსახურებები და ფასები' : 'მომსახურებები'}
          </h2>
          <p className="mt-2 text-sm text-[#6B6166] dark:text-[#C2B3AA]">
            {publicPerms.enableOnlineBooking
              ? 'აირჩიეთ სასურველი პროცედურა — ან ჩაწერისას მიუთითეთ „ჯერ არ ვიცი“ და ერთად შევარჩიოთ.'
              : 'გაეცანით ეკოNail-ის გამოძახებით მომსახურებებსა და პროცედურების ხანგრძლივობას.'}
          </p>

          <div className="mt-8 grid grid-cols-2 md:grid-cols-3 gap-3 sm:gap-4">
            {visibleServices.map((svc) => {
              const inCartQty = cartItems
                .filter((it) => it.serviceId === svc.id)
                .reduce((sum, it) => sum + it.quantity, 0);
              const description = resolveServiceDescription(svc);
              return (
                <article
                  key={svc.id}
                  className={`min-w-0 overflow-hidden flex flex-col justify-between gap-3 rounded-2xl border p-3 sm:p-4 transition-all duration-200 ${
                    inCartQty > 0
                      ? 'border-[#9E2A4A]/60 dark:border-[#E598AC]/60 bg-[#FDF5F7] dark:bg-[#24181B] shadow-sm'
                      : 'border-[#EAE3DF] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#1B1614] hover:border-[#D3C4BC] dark:hover:border-[#4A3B35] hover:bg-white dark:hover:bg-[#221C19]'
                  }`}
                >
                  <div className="space-y-2.5 min-w-0">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="w-14 h-14 shrink-0 overflow-hidden rounded-xl ring-1 ring-[#E5D8D2] dark:ring-[#3A302B] shadow-xs">
                        <img
                          src={resolveServiceThumbnail(svc)}
                          alt={svc.name}
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            const fallback = getDefaultServiceThumbnail(svc.id, svc.name);
                            if (e.currentTarget.src !== fallback) {
                              e.currentTarget.src = fallback;
                            }
                          }}
                          className="block w-14 h-14 object-cover object-center shrink-0 rounded-xl"
                        />
                      </div>
                      <h3 className="flex-1 min-w-0 break-words [overflow-wrap:anywhere] text-[13px] sm:text-sm font-bold leading-tight text-[#1E1B1E] dark:text-[#F5EFEA] line-clamp-2">
                        {svc.name}
                      </h3>
                    </div>

                    <p className="min-w-0 break-words text-[11px] sm:text-xs leading-relaxed text-[#756A6F] dark:text-[#C2B3AA] line-clamp-2">
                      {description}
                    </p>
                  </div>

                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 tabular-nums">
                      <span className="inline-flex items-center gap-1 rounded-lg bg-[#EFE9E5] dark:bg-[#251F1C] px-2 py-0.5 text-[11px] font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                        <Clock className="h-3 w-3 shrink-0 opacity-75" />
                        <span>{svc.durationMinutes} წთ</span>
                      </span>
                      {siteSettings.showPricesOnPublicSite && (
                        <span className="inline-flex items-center rounded-lg bg-[#F8E7EC] dark:bg-[#3A202B] px-2 py-0.5 text-xs sm:text-[13px] font-bold text-[#9E2A4A] dark:text-[#F4B6C9]">
                          {svc.price} ₾
                        </span>
                      )}
                    </div>

                    {publicPerms.enableOnlineBooking &&
                      (firebaseUser ||
                        siteSettings.allowGuestBooking ||
                        publicPerms.enableCustomerAuth) && (
                        <button
                          type="button"
                          onClick={() => handleSelectServiceToCart(svc)}
                          className={`w-full min-h-[36px] sm:min-h-[38px] rounded-xl border px-2.5 py-1.5 text-[11.5px] sm:text-xs font-bold transition-colors cursor-pointer ${
                            inCartQty > 0
                              ? 'border-[#9E2A4A] bg-[#9E2A4A] text-white hover:bg-[#84203C]'
                              : 'border-[#D9CFC9] dark:border-[#3E342F] bg-white dark:bg-[#251F1C] text-[#1E1B1E] dark:text-[#F5EFEA] hover:border-[#9E2A4A] dark:hover:border-[#E598AC] hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9]'
                          }`}
                        >
                          {inCartQty > 0 ? `✓ არჩეულია (×${inCartQty})` : 'არჩევა'}
                        </button>
                      )}
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Section 4: Smart Cart & Free-Slot Booking Flow ("🛍️ ჩემი შეკვეთები") */}
      {publicPerms.enableOnlineBooking && (
        <PublicSmartOrdersSection
          firebaseUser={firebaseUser}
          customerProfile={matchedCustomerProfile}
          siteSettings={siteSettings}
          publicAvailability={effectivePublicAvailability}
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
      )}

      {/* Footer (Generous bottom & right padding so the bottom-right floating chat bubble never covers copyright) */}
      <footer className="border-t border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#161211] pt-10 pb-24">
        <div className="mx-auto box-border flex max-w-7xl flex-col items-start justify-between gap-4 pl-4 pr-20 text-xs text-[#756A6F] dark:text-[#C2B3AA] sm:flex-row sm:items-center sm:pl-6 sm:pr-24">
          <div className="min-w-0 space-y-2">
            <div>
              <p className="text-sm font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">ეკოNail</p>
              <p className="mt-1">მანიკური და პედიკური გამოძახებით — თბილისი და რეგიონები</p>
            </div>
            {publicPerms.showDirectContacts &&
              (publicPerms.enableOnlineBooking ||
                publicPerms.enableDirectChat ||
                publicAiConfig.enabled) && (
                <div
                  data-testid="public-direct-contacts-strip"
                  className="flex flex-wrap items-center gap-2 pt-1"
                >
                  {(publicPerms.enableDirectChat || publicAiConfig.enabled) && (
                    <button
                      type="button"
                      onClick={() => window.dispatchEvent(new CustomEvent('ekonails:open-public-chat'))}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DFC7BF] dark:border-[#4A342E] bg-[#FAF4F1] dark:bg-[#241B18] px-3 py-1.5 text-[11.5px] font-semibold text-[#9E2A4A] dark:text-[#F4B6C9] hover:bg-[#F5E6E1] dark:hover:bg-[#312420] transition-colors cursor-pointer"
                    >
                      <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>მოწერა ჩატში</span>
                    </button>
                  )}
                  {publicPerms.enableOnlineBooking && (
                    <button
                      type="button"
                      onClick={() => scrollToSection('my-orders')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#EAE3DF] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#1B1614] px-3 py-1.5 text-[11.5px] font-semibold text-[#1E1B1E] dark:text-[#F5EFEA] hover:border-[#9E2A4A]/50 transition-colors cursor-pointer"
                    >
                      <Calendar className="h-3.5 w-3.5 shrink-0" />
                      <span>ონლაინ ჩაწერა</span>
                    </button>
                  )}
                </div>
              )}
          </div>
          <p className="shrink-0">© {new Date().getFullYear()} ეკოNail. ყველა უფლება დაცულია.</p>
        </div>
      </footer>

      {/* Lightbox Modal */}
      {lightboxItem && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] backdrop-blur-sm"
          onClick={() => setLightboxItem(null)}
        >
          <div
            className="relative w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-3xl border border-transparent dark:border-[#322A26] bg-white dark:bg-[#1B1614] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxItem(null)}
              aria-label="დახურვა"
              className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white transition-colors hover:bg-black/80 cursor-pointer"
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
              <p className="text-xs font-semibold uppercase tracking-wider text-[#9E2A4A] dark:text-[#E598AC]">
                {getPortfolioCategoryLabel(lightboxItem.category)}
              </p>
              <h3 className="mt-1 text-lg font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">{lightboxItem.title}</h3>
              {lightboxItem.description && (
                <p className="mt-1.5 text-sm leading-relaxed text-[#574E52] dark:text-[#C2B3AA]">
                  {lightboxItem.description}
                </p>
              )}
              {publicPerms.enableOnlineBooking && (
                <div className="mt-4 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setLightboxItem(null);
                      scrollToSection('services');
                    }}
                    className="rounded-xl bg-[#9E2A4A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#84203C] cursor-pointer"
                  >
                    პროცედურის არჩევა
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Auth Modal (Google + QR Login + Email/Password — NO Apple) */}
      {authModalOpen && publicPerms.enableCustomerAuth && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] backdrop-blur-sm"
          onClick={() => {
            setQrLoginActive(false);
            setAuthModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl border border-transparent dark:border-[#322A26] bg-white dark:bg-[#1B1614] text-[#1E1B1E] dark:text-[#F5EFEA] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:p-7"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
                {qrLoginActive
                  ? 'QR კოდით შესვლა'
                  : authTab === 'login'
                    ? 'შესვლა ანგარიშში'
                    : 'ახალი რეგისტრაცია'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setQrLoginActive(false);
                  setAuthModalOpen(false);
                }}
                className="rounded-lg p-1.5 text-[#756A6F] dark:text-[#C2B3AA] hover:bg-[#F5F0ED] dark:hover:bg-[#251F1C] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {qrLoginActive ? (
              <QrLoginPanel
                backendUrl={qrBackendUrl}
                onBack={() => setQrLoginActive(false)}
                onApproved={(rememberDevice) => {
                  setQrLoginActive(false);
                  setAuthModalOpen(false);
                  onQrLoginSuccess?.(rememberDevice);
                }}
              />
            ) : (
              <>
                <div className="mt-4 grid grid-cols-2 gap-1.5 rounded-xl bg-[#F5F0ED] dark:bg-[#251F1C] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('login');
                      setAuthError(null);
                    }}
                    className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      authTab === 'login'
                        ? 'bg-white dark:bg-[#322A26] text-[#1E1B1E] dark:text-[#F5EFEA] shadow-sm'
                        : 'text-[#6B6166] dark:text-[#C2B3AA]'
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
                    className={`rounded-lg py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      authTab === 'signup'
                        ? 'bg-white dark:bg-[#322A26] text-[#1E1B1E] dark:text-[#F5EFEA] shadow-sm'
                        : 'text-[#6B6166] dark:text-[#C2B3AA]'
                    }`}
                  >
                    რეგისტრაცია
                  </button>
                </div>

                <div className="mt-5 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => void handleGoogleAuth()}
                    disabled={authBusy}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-4 py-2.5 text-sm font-semibold text-[#1E1B1E] dark:text-[#F5EFEA] transition-colors hover:bg-[#FAF8F6] dark:hover:bg-[#322A26] disabled:opacity-60 cursor-pointer"
                  >
                    <LogIn className="h-4 w-4 text-[#9E2A4A] dark:text-[#F4B6C9]" />
                    <span>Google-ით გაგრძელება</span>
                  </button>

                  {authTab === 'login' && (
                    <button
                      type="button"
                      data-testid="open-qr-login-btn"
                      onClick={() => {
                        setAuthError(null);
                        setQrLoginActive(true);
                      }}
                      disabled={authBusy}
                      className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#9E2A4A]/30 dark:border-[#E598AC]/35 bg-[#FAF4F6] dark:bg-[#26191D] px-4 py-2.5 text-sm font-semibold text-[#9E2A4A] dark:text-[#F4B6C9] transition-colors hover:bg-[#F5E8EC] dark:hover:bg-[#332026] disabled:opacity-60 cursor-pointer"
                    >
                      <QrCode className="h-4 w-4 shrink-0" />
                      <span>📱 QR კოდით შესვლა</span>
                    </button>
                  )}

                  {authTab === 'login' && recentAccounts.length > 0 && (
                    <div className="pt-1">
                      <p className="mb-1.5 text-[11px] font-semibold text-[#756A6F] dark:text-[#C2B3AA]">
                        ბოლო ანგარიშები ამ მოწყობილობაზე
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {recentAccounts.slice(0, 3).map((acc) => (
                          <button
                            key={acc.email}
                            type="button"
                            disabled={authBusy}
                            onClick={() => void handleGoogleAuth(acc.email)}
                            className="inline-flex min-h-[38px] max-w-full items-center gap-2 rounded-xl border border-[#EAE3DF] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#251F1C] px-2.5 py-1.5 text-left transition-colors hover:border-[#9E2A4A]/50 disabled:opacity-60 cursor-pointer"
                          >
                            {acc.photoURL ? (
                              <img
                                src={acc.photoURL}
                                alt={acc.name}
                                referrerPolicy="no-referrer"
                                className="h-6 w-6 shrink-0 rounded-full object-cover"
                              />
                            ) : (
                              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#9E2A4A]/15 text-[10px] font-bold text-[#9E2A4A] dark:text-[#F4B6C9]">
                                {getClientInitials(acc.name)}
                              </span>
                            )}
                            <span className="min-w-0 leading-tight">
                              <span className="block truncate max-w-[150px] text-[11px] font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
                                {acc.name}
                              </span>
                              <span className="block truncate max-w-[150px] text-[10px] text-[#756A6F] dark:text-[#C2B3AA]">
                                {acc.email}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="my-5 flex items-center gap-3 text-xs text-[#9A8E93] dark:text-[#8E7F78]">
                  <span className="h-px flex-1 bg-[#EAE3DF] dark:bg-[#322A26]" />
                  <span>ან ელ.ფოსტით</span>
                  <span className="h-px flex-1 bg-[#EAE3DF] dark:bg-[#322A26]" />
                </div>

                <form onSubmit={handleEmailAuthSubmit} className="space-y-3.5">
              {authTab === 'signup' && (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                      სახელი და გვარი *
                    </label>
                    <input
                      type="text"
                      required
                      autoComplete="off"
                      value={signupName}
                      onChange={(e) => setSignupName(e.target.value)}
                      placeholder="მაგ: გიორგი გიორგაძე"
                      className="w-full rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3.5 py-2.5 text-sm text-[#1E1B1E] dark:text-[#F5EFEA] placeholder:text-[#9A8E93] dark:placeholder:text-[#8E7F78] outline-none focus:border-[#9E2A4A] dark:focus:border-[#E598AC]"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                      მობილურის ნომერი (სავალდებულო) *
                    </label>
                    <input
                      type="tel"
                      required
                      value={signupPhone}
                      onChange={(e) => setSignupPhone(e.target.value)}
                      placeholder="5XX XX XX XX"
                      className="w-full rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3.5 py-2.5 text-sm text-[#1E1B1E] dark:text-[#F5EFEA] placeholder:text-[#9A8E93] dark:placeholder:text-[#8E7F78] outline-none focus:border-[#9E2A4A] dark:focus:border-[#E598AC]"
                    />
                  </div>
                  <SmartAddressPicker
                    variant="public"
                    compact
                    address={signupAddress}
                    city={signupCity}
                    district={signupDistrict}
                    onChange={({ address, city, district }) => {
                      setSignupAddress(address);
                      setSignupCity(city);
                      setSignupDistrict(district);
                    }}
                  />
                </>
              )}

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                  ელ.ფოსტა *
                </label>
                <input
                  type="email"
                  required
                  autoComplete={authTab === 'signup' ? 'off' : 'email'}
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3.5 py-2.5 text-sm text-[#1E1B1E] dark:text-[#F5EFEA] placeholder:text-[#9A8E93] dark:placeholder:text-[#8E7F78] outline-none focus:border-[#9E2A4A] dark:focus:border-[#E598AC]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA]">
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
                  className="w-full rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3.5 py-2.5 text-sm text-[#1E1B1E] dark:text-[#F5EFEA] placeholder:text-[#9A8E93] dark:placeholder:text-[#8E7F78] outline-none focus:border-[#9E2A4A] dark:focus:border-[#E598AC]"
                />
              </div>

              {authError && (
                <p
                  role="alert"
                  className="w-full max-w-full whitespace-normal rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-transparent dark:border-rose-800/70 px-3 py-2 text-xs font-medium leading-relaxed text-rose-700 dark:text-rose-200 [overflow-wrap:anywhere] [word-break:break-word]"
                >
                  {authError}
                </p>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="w-full rounded-xl bg-[#9E2A4A] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#84203C] disabled:opacity-60 cursor-pointer"
              >
                {authBusy
                  ? 'მიმდინარეობს...'
                  : authTab === 'login'
                    ? 'შესვლა'
                    : 'რეგისტრაციის დასრულება'}
              </button>
            </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* Compact Sticky Bottom Cart Bar (when items selected & online booking enabled) */}
      {publicPerms.enableOnlineBooking && totalCartCount > 0 && (
        <div className="fixed bottom-[calc(82px+env(safe-area-inset-bottom))] left-3 right-3 sm:bottom-[max(1rem,env(safe-area-inset-bottom))] sm:left-1/2 sm:right-auto sm:-translate-x-1/2 z-40 pointer-events-none">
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] backdrop-blur-sm"
          onClick={() => setDuplicateConfirmService(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm max-h-[90dvh] overflow-y-auto rounded-3xl border border-transparent dark:border-[#322A26] bg-white dark:bg-[#1B1614] p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[#F8EAEF] dark:bg-[#3A202B] text-[#9E2A4A] dark:text-[#F4B6C9] flex items-center justify-center shrink-0">
                <ShoppingBag className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-[#1E1B1E] dark:text-[#F5EFEA]">
                  პროცედურა უკვე კალათაშია
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#574E52] dark:text-[#C2B3AA]">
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
                className="min-h-[44px] rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-4 py-2.5 text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA] hover:bg-[#FAF8F6] dark:hover:bg-[#322A26] cursor-pointer"
              >
                ✕ არა
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Customer Personal Profile Modal / Drawer ("ჩემი კაბინეტი") */}
      {firebaseUser && (publicPerms.enableCustomerAuth || effectiveIsAdmin) && (
        <CustomerProfileModal
          open={profileModalOpen}
          initialTab={profileModalTab}
          startInEditMode={Boolean(profileCompletionNotice || returnToOrdersAfterProfileSave)}
          completionNotice={profileCompletionNotice}
          firebaseUser={firebaseUser}
          customerProfile={matchedCustomerProfile}
          needsPhoneCompletion={needsPhoneCompletion}
          showPricesOnPublicSite={siteSettings.showPricesOnPublicSite}
          enableOnlineBooking={publicPerms.enableOnlineBooking}
          myBookings={myBookings}
          hiddenOrderIdsByCustomer={hiddenOrderIdsByCustomer}
          onClose={() => {
            setProfileModalOpen(false);
            setProfileCompletionNotice(null);
            setReturnToOrdersAfterProfileSave(false);
          }}
          onSignOut={onSignOut}
          recentAccounts={recentAccounts}
          onSwitchAccount={async (loginHint) => {
            await onSignInGoogle(loginHint);
            setProfileModalOpen(false);
          }}
          onSaveProfile={handleSaveProfileAndReturn}
          onCancelBooking={onCancelPublicBooking}
          onHideOrdersFromCabinet={handleHideOrdersFromCabinet}
          onGoToBooking={() => scrollToSection('my-orders')}
        />
      )}

      {/* Public Floating AI Consultant & Direct Chat Widget */}
      <PublicAiConsultantWidget
        publicAiConfig={publicAiConfig}
        siteSettings={siteSettings}
        workingHoursLabel={resolvedWorkingHours.label}
        restDays={effectivePublicAvailability.restDays}
        services={visibleServices}
        posts={visiblePosts}
        customerProfile={matchedCustomerProfile}
        customerDisplayName={firebaseUser?.displayName || ''}
        firebaseUser={firebaseUser}
        geminiModel={geminiModel}
        isAdmin={effectiveIsAdmin}
        onConfirmAiBooking={onSubmitAiChatBooking}
        onOpenAuthModal={() => openAuthModal('login')}
      />
    </div>
  );
};
