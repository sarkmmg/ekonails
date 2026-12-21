import React, { useEffect, useMemo, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Calendar,
  CheckCircle2,
  Clock,
  LogIn,
  LogOut,
  MapPin,
  Newspaper,
  Phone,
  Settings,
  Sparkles,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { GEORGIA_CITIES, GEORGIA_DISTRICTS } from '../data/georgiaLocations';
import {
  HERO_STUDIO_IMAGE_URL,
  createStarterPortfolioItems,
  createStarterPublicPosts,
  getDefaultServiceThumbnail,
  resolveServiceThumbnail,
} from '../data/publicStarterData';
import { createDefaultServices, getLocalIsoDate } from '../data/sampleData';
import {
  CustomerProfile,
  PublicAiBookingDraft,
  PublicAiConfig,
  PublicBooking,
  PublicBookingStatus,
  PublicPortfolioCategory,
  PublicPortfolioItem,
  PublicPost,
  PublicSiteSettings,
} from '../types';
import {
  PORTFOLIO_CATEGORIES,
  getPortfolioCategoryLabel,
  normalizeGeorgianPhone,
} from '../utils/cmsUtils';
import { PublicServiceCatalogItem } from '../services/publicSiteFirebase';
import { EkoLogo } from './EkoLogo';
import { PublicAiConsultantWidget } from './PublicAiConsultantWidget';

interface PublicWebsiteViewProps {
  firebaseUser: User | null;
  isAdmin: boolean;
  onOpenAdminPanel: () => void;
  siteSettings: PublicSiteSettings;
  publicAiConfig: PublicAiConfig;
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
  onSaveCustomerProfile: (params: {
    name: string;
    phone: string;
    city: string;
    district: string;
    address: string;
  }) => Promise<void>;
  onSubmitPublicBooking: (params: {
    serviceId: string;
    serviceName: string;
    servicePrice: number;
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

const STATUS_META: Record<
  PublicBookingStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  pending: {
    label: 'მოლოდინშია',
    dotClass: 'bg-amber-500',
    textClass: 'text-amber-700',
  },
  confirmed: {
    label: 'დადასტურებულია',
    dotClass: 'bg-emerald-600',
    textClass: 'text-emerald-700',
  },
  rejected: {
    label: 'უარყოფილია',
    dotClass: 'bg-rose-600',
    textClass: 'text-rose-700',
  },
  cancelled: {
    label: 'გაუქმებულია',
    dotClass: 'bg-stone-400',
    textClass: 'text-stone-600',
  },
};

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
  const message = err instanceof Error ? err.message : '';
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
  return message || 'ავტორიზაცია ვერ შესრულდა. სცადეთ თავიდან.';
}

export const PublicWebsiteView: React.FC<PublicWebsiteViewProps> = ({
  firebaseUser,
  isAdmin,
  onOpenAdminPanel,
  siteSettings,
  publicAiConfig,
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

  // Mandatory phone completion / profile edit modal
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileCity, setProfileCity] = useState('თბილისი');
  const [profileDistrict, setProfileDistrict] = useState('საბურთალო');
  const [profileAddress, setProfileAddress] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Booking form state
  const [guestName, setGuestName] = useState<string>('');
  const [guestPhone, setGuestPhone] = useState<string>('');
  const [bookingServiceId, setBookingServiceId] = useState<string>('unknown');
  const [bookingDate, setBookingDate] = useState<string>(() => getLocalIsoDate(1));
  const [bookingTime, setBookingTime] = useState<string>('12:00');
  const [bookingTimeUnknown, setBookingTimeUnknown] = useState<boolean>(false);
  const [bookingCity, setBookingCity] = useState<string>('თბილისი');
  const [bookingDistrict, setBookingDistrict] = useState<string>('საბურთალო');
  const [bookingAddress, setBookingAddress] = useState<string>('');
  const [bookingNote, setBookingNote] = useState<string>('');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [bookingSuccess, setBookingSuccess] = useState<string | null>(null);
  const [cancellingBookingId, setCancellingBookingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const hasSavedValidPhone = Boolean(
    customerProfile && normalizeGeorgianPhone(customerProfile.phone).valid
  );
  const guestPhoneValidation = useMemo(() => normalizeGeorgianPhone(guestPhone), [guestPhone]);
  const isGuestBookingActive = !firebaseUser && siteSettings.allowGuestBooking;
  const isSubmitBlockedByPhone = firebaseUser
    ? !hasSavedValidPhone
    : !guestName.trim() || !guestPhoneValidation.valid;

  const needsPhoneCompletion = Boolean(
    firebaseUser && customerProfileLoaded && !hasSavedValidPhone
  );

  // Sync profile fields whenever customerProfile or firebaseUser changes
  useEffect(() => {
    if (customerProfile) {
      setProfileName(customerProfile.name || firebaseUser?.displayName || '');
      setProfilePhone(customerProfile.phone || '');
      setProfileCity(customerProfile.city || 'თბილისი');
      setProfileDistrict(customerProfile.district || '');
      setProfileAddress(customerProfile.address || '');
      setBookingCity((prev) => customerProfile.city || prev || 'თბილისი');
      setBookingDistrict((prev) => customerProfile.district || prev || 'საბურთალო');
      setBookingAddress((prev) => (prev ? prev : customerProfile.address || ''));
    } else if (firebaseUser) {
      setProfileName(firebaseUser.displayName || '');
      setProfilePhone('');
    }
  }, [customerProfile, firebaseUser]);

  // Automatically prompt phone completion after first Google login (for non-admin customers or anyone trying to book)
  useEffect(() => {
    if (needsPhoneCompletion && !isAdmin) {
      setProfileModalOpen(true);
    }
  }, [needsPhoneCompletion, isAdmin]);

  // Escape closes lightbox
  useEffect(() => {
    if (!lightboxItem) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxItem(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxItem]);

  const filteredPortfolio = useMemo(() => {
    if (selectedCategory === 'all') return visiblePortfolio;
    return visiblePortfolio.filter((item) => item.category === selectedCategory);
  }, [visiblePortfolio, selectedCategory]);

  const bookingDistrictOptions = useMemo(
    () => GEORGIA_DISTRICTS.filter((d) => d.city === bookingCity),
    [bookingCity]
  );

  const profileDistrictOptions = useMemo(
    () => GEORGIA_DISTRICTS.filter((d) => d.city === profileCity),
    [profileCity]
  );

  const scrollToSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleSelectServiceToBook = (serviceId: string) => {
    setBookingServiceId(serviceId);
    scrollToSection('booking');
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

  const handleSaveProfileSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError(null);
    if (!profileName.trim()) {
      setProfileError('შეიყვანეთ თქვენი სახელი.');
      return;
    }
    const normalized = normalizeGeorgianPhone(profilePhone);
    if (!normalized.valid) {
      setProfileError('შეიყვანეთ ქართული მობილურის ნომერი (მაგ: 599 12 34 56).');
      return;
    }
    setProfileBusy(true);
    try {
      await onSaveCustomerProfile({
        name: profileName.trim(),
        phone: normalized.formatted,
        city: profileCity || 'თბილისი',
        district: profileDistrict.trim(),
        address: profileAddress.trim(),
      });
      setProfileModalOpen(false);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'პროფილის შენახვა ვერ მოხერხდა.');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleBookingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBookingError(null);
    setBookingSuccess(null);

    if (!firebaseUser) {
      if (!siteSettings.allowGuestBooking) {
        setAuthTab('login');
        setAuthModalOpen(true);
        return;
      }
      if (!guestName.trim()) {
        setBookingError('გთხოვთ მიუთითოთ თქვენი სახელი და გვარი.');
        return;
      }
      if (!guestPhoneValidation.valid) {
        setBookingError('აუცილებელია ქართული მობილურის ნომერი (5XX XX XX XX).');
        return;
      }
    } else if (!hasSavedValidPhone) {
      setProfileModalOpen(true);
      setBookingError('შეკვეთის გასაგზავნად ჯერ მიუთითეთ თქვენი ტელეფონის ნომერი (5XX XX XX XX).');
      return;
    }

    if (!bookingDate) {
      setBookingError('გთხოვთ აირჩიოთ სასურველი თარიღი.');
      return;
    }

    if (!bookingAddress.trim()) {
      setBookingError('გთხოვთ მიუთითოთ მისამართი (ქუჩა, კორპუსი / ბინა).');
      return;
    }

    const chosenService = visibleServices.find((s) => s.id === bookingServiceId);
    setBookingBusy(true);
    try {
      await onSubmitPublicBooking({
        serviceId: chosenService ? chosenService.id : '',
        serviceName: chosenService ? chosenService.name : 'ჯერ არ ვიცი',
        servicePrice: chosenService ? chosenService.price : 0,
        date: bookingDate,
        time: bookingTimeUnknown ? '' : bookingTime,
        timeUnknown: bookingTimeUnknown || !bookingTime,
        city: bookingCity || 'თბილისი',
        district: bookingDistrict.trim(),
        address: bookingAddress.trim(),
        note: bookingNote.trim(),
        ...(!firebaseUser
          ? {
              guestName: guestName.trim(),
              guestPhone: guestPhoneValidation.formatted,
            }
          : {}),
      });
      setBookingSuccess(
        'თქვენი მოთხოვნა წარმატებით გაიგზავნა! ეკო მალე დაგიკავშირდებათ დასადასტურებლად.'
      );
      setBookingNote('');
      if (!firebaseUser) {
        setGuestName('');
        setGuestPhone('');
        setBookingAddress('');
      }
    } catch (err) {
      setBookingError(err instanceof Error ? err.message : 'შეკვეთის გაგზავნა ვერ მოხერხდა.');
    } finally {
      setBookingBusy(false);
    }
  };

  const handleCancelBooking = async (booking: PublicBooking) => {
    setCancellingBookingId(booking.id);
    try {
      await onCancelPublicBooking(booking);
      setConfirmCancelId(null);
    } finally {
      setCancellingBookingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAF8F6] text-[#1E1B1E] selection:bg-rose-200 selection:text-rose-950">
      {/* Sticky Top Navigation Bar (Clean 3-Zone Header) */}
      <header className="sticky top-0 z-40 border-b border-[#EAE3DF] bg-[#FAF8F6]/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
          {/* Left: Real EkoNails Brand Emblem & Wordmark */}
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="flex items-center gap-2.5 text-left transition-opacity hover:opacity-85"
          >
            <EkoLogo variant="public" className="h-10 w-10" />
            <span className="flex flex-col leading-tight">
              <span className="text-base font-bold tracking-tight text-[#1E1B1E]">
                EkoNails • ეკო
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
              onClick={() => scrollToSection('booking')}
              className="transition-colors hover:text-[#9E2A4A]"
            >
              ონლაინ ჩაწერა
            </button>
          </nav>

          {/* Right: Admin Toggle + Customer Auth */}
          <div className="flex items-center gap-2">
            {isAdmin && (
              <button
                type="button"
                onClick={onOpenAdminPanel}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#1E1B1E]/15 bg-[#1E1B1E] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#352F35]"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>ადმინ-პანელი</span>
              </button>
            )}

            {firebaseUser ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProfileModalOpen(true)}
                  className="hidden items-center gap-1.5 rounded-xl border border-[#E5DDD8] bg-white px-3 py-2 text-xs font-medium text-[#3F373B] transition-colors hover:border-[#9E2A4A]/40 sm:inline-flex"
                  title="პროფილის რედაქტირება"
                >
                  <UserCheck className="h-3.5 w-3.5 text-[#9E2A4A]" />
                  <span className="max-w-[120px] truncate">
                    {customerProfile?.name || firebaseUser.displayName || 'პროფილი'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#E5DDD8] bg-white px-2.5 py-2 text-xs font-medium text-[#574E52] transition-colors hover:bg-[#F3ECE8]"
                  title="გასვლა"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">გასვლა</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setAuthError(null);
                  setAuthModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DDD8] bg-white px-3.5 py-2 text-xs font-semibold text-[#1E1B1E] transition-colors hover:border-[#9E2A4A]/40 hover:text-[#9E2A4A]"
              >
                <LogIn className="h-3.5 w-3.5" />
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
              EkoNails • ეკო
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
                onClick={() => scrollToSection('booking')}
                className="inline-flex items-center gap-2 rounded-xl bg-[#9E2A4A] px-6 py-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#84203C]"
              >
                <Calendar className="h-4 w-4" />
                <span>ონლაინ ჩაწერა</span>
              </button>
              <button
                type="button"
                onClick={() => scrollToSection('portfolio')}
                className="inline-flex items-center gap-2 rounded-xl border border-[#D9CFC9] bg-white px-6 py-3.5 text-sm font-semibold text-[#1E1B1E] transition-colors hover:border-[#9E2A4A] hover:text-[#9E2A4A]"
              >
                <Sparkles className="h-4 w-4" />
                <span>ნამუშევრები</span>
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
                alt="EkoNails — სტუდიური მანიკურის ნამუშევარი"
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
            {visibleServices.map((svc) => (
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
                    onClick={() => handleSelectServiceToBook(svc.id)}
                    className="rounded-xl border border-[#D9CFC9] bg-white px-3.5 py-2 text-xs font-semibold text-[#1E1B1E] transition-colors hover:border-[#9E2A4A] hover:text-[#9E2A4A]"
                  >
                    არჩევა
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 4: Online Booking & Customer Bookings */}
      <section id="booking" className="border-t border-[#EAE3DF] bg-[#FAF8F6] py-16 lg:py-20">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#9E2A4A]">
            ვიზიტის დაჯავშნა
          </p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#1E1B1E] sm:text-3xl">
            ონლაინ ჩაწერა
          </h2>
          <p className="mt-2 max-w-2xl text-sm text-[#6B6166]">
            დატოვეთ შეკვეთა ონლაინ — დასადასტურებლად ეკო დაგიკავშირდებათ თქვენს მობილურ ნომერზე.
          </p>

          {!firebaseUser && !siteSettings.allowGuestBooking ? (
            <div className="mt-8 rounded-3xl border border-[#EAE3DF] bg-white p-7 sm:p-10">
              <div className="max-w-xl">
                <h3 className="text-xl font-bold text-[#1E1B1E]">
                  ონლაინ ჩაწერა შესაძლებელია მხოლოდ რეგისტრირებული მომხმარებლებისთვის
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#6B6166]">
                  შედით Google-ით ან გაიარეთ ავტორიზაცია ელფოსტით და მობილურის ნომრით — ასე
                  შეძლებთ ონლაინ შეკვეთის გაგზავნას, სტატუსის ნახვას და საჭიროების შემთხვევაში
                  გაუქმებას.
                </p>

                <div className="mt-6 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => void handleGoogleAuth()}
                    disabled={authBusy}
                    className="inline-flex items-center gap-2 rounded-xl bg-[#9E2A4A] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#84203C] disabled:opacity-60"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>Google-ით შესვლა</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthTab('login');
                      setAuthError(null);
                      setAuthModalOpen(true);
                    }}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#D9CFC9] bg-[#FAF8F6] px-5 py-3 text-sm font-semibold text-[#1E1B1E] transition-colors hover:border-[#9E2A4A] hover:text-[#9E2A4A]"
                  >
                    <span>ელფოსტით შესვლა / რეგისტრაცია</span>
                  </button>
                </div>
                {authError && <p className="mt-4 text-xs font-medium text-rose-600">{authError}</p>}
              </div>
            </div>
          ) : (
            <div className="mt-8 grid gap-8 lg:grid-cols-12">
              {/* Booking Form */}
              <div className="rounded-3xl border border-[#EAE3DF] bg-white p-6 sm:p-8 lg:col-span-7">
                {firebaseUser ? (
                  /* Signed-In Customer Contact Strip */
                  <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#EFE9E5] bg-[#FAF8F6] px-4 py-3">
                    <div className="text-xs text-[#574E52]">
                      <p className="font-bold text-[#1E1B1E]">
                        {customerProfile?.name || firebaseUser.displayName || 'მომხმარებელი'}
                      </p>
                      <p className="mt-0.5 flex items-center gap-1.5">
                        <Phone className="h-3.5 w-3.5 text-[#9E2A4A]" />
                        {hasSavedValidPhone && customerProfile?.phone ? (
                          <span>{customerProfile.phone}</span>
                        ) : (
                          <span className="font-semibold text-rose-600">
                            ტელეფონის ნომერი (5XX XX XX XX) აუცილებელია
                          </span>
                        )}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setProfileModalOpen(true)}
                      className="rounded-lg border border-[#D9CFC9] bg-white px-3 py-1.5 text-xs font-semibold text-[#1E1B1E] hover:border-[#9E2A4A] hover:text-[#9E2A4A]"
                    >
                      {hasSavedValidPhone ? 'ნომრის შეცვლა' : 'ნომრის დამატება'}
                    </button>
                  </div>
                ) : (
                  /* Guest Booking Mode Header Strip */
                  <div className="mb-6 rounded-2xl border border-[#EFE9E5] bg-[#FAF8F6] px-4 py-3 text-xs text-[#574E52]">
                    <p className="font-bold text-[#1E1B1E]">სწრაფი ჩაწერა რეგისტრაციის გარეშე</p>
                    <p className="mt-0.5 text-[#6B6166]">
                      შეიყვანეთ თქვენი სახელი და მოქმედი მობილურის ნომერი (5XX XX XX XX) და ეკო
                      დაგიკავშირდებათ.
                    </p>
                  </div>
                )}

                <form onSubmit={handleBookingSubmit} className="space-y-4">
                  {/* Guest Name & Mandatory Phone Fields when allowGuestBooking === true and logged out */}
                  {isGuestBookingActive && (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                          სახელი და გვარი *
                        </label>
                        <input
                          type="text"
                          required
                          value={guestName}
                          onChange={(e) => setGuestName(e.target.value)}
                          placeholder="მაგ: ნინო აბაშიძე"
                          className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none focus:border-[#9E2A4A]"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                          მობილურის ნომერი (5XX XX XX XX) *
                        </label>
                        <input
                          type="tel"
                          required
                          value={guestPhone}
                          onChange={(e) => setGuestPhone(e.target.value)}
                          placeholder="599 12 34 56"
                          className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none focus:border-[#9E2A4A]"
                        />
                        {guestPhone.trim().length > 0 && !guestPhoneValidation.valid && (
                          <p className="mt-1 text-[11px] font-medium text-rose-600">
                            მიუთითეთ სწორი ნომერი ფორმატით 5XX XX XX XX
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Service Select */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                      მომსახურება
                    </label>
                    <select
                      value={bookingServiceId}
                      onChange={(e) => setBookingServiceId(e.target.value)}
                      className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none focus:border-[#9E2A4A]"
                    >
                      <option value="unknown">ჯერ არ ვიცი (ადგილზე შევარჩევთ)</option>
                      {visibleServices.map((svc) => (
                        <option key={svc.id} value={svc.id}>
                          {siteSettings.showPricesOnPublicSite
                            ? `${svc.name} — ${svc.price} ₾ (${svc.durationMinutes} წთ)`
                            : `${svc.name} (${svc.durationMinutes} წთ)`}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Date & Time */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                        სასურველი თარიღი *
                      </label>
                      <input
                        type="date"
                        required
                        min={getLocalIsoDate(0)}
                        value={bookingDate}
                        onChange={(e) => setBookingDate(e.target.value)}
                        className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none focus:border-[#9E2A4A]"
                      />
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label className="text-xs font-semibold text-[#574E52]">
                          სასურველი დრო
                        </label>
                        <button
                          type="button"
                          onClick={() => setBookingTimeUnknown((v) => !v)}
                          className={`rounded-lg px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                            bookingTimeUnknown
                              ? 'bg-[#9E2A4A] text-white'
                              : 'bg-[#F3ECE8] text-[#574E52] hover:bg-[#E7DCD6]'
                          }`}
                        >
                          დრო დასაზუსტებელია
                        </button>
                      </div>
                      <input
                        type="time"
                        disabled={bookingTimeUnknown}
                        value={bookingTimeUnknown ? '' : bookingTime}
                        onChange={(e) => setBookingTime(e.target.value)}
                        className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none focus:border-[#9E2A4A] disabled:bg-[#F5F0ED] disabled:text-[#9A8E93]"
                      />
                    </div>
                  </div>

                  {/* City & District */}
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                        ქალაქი *
                      </label>
                      <select
                        value={bookingCity}
                        onChange={(e) => {
                          const nextCity = e.target.value;
                          setBookingCity(nextCity);
                          const firstDist = GEORGIA_DISTRICTS.find((d) => d.city === nextCity);
                          setBookingDistrict(firstDist?.name || '');
                        }}
                        className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none focus:border-[#9E2A4A]"
                      >
                        {GEORGIA_CITIES.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                        უბანი
                      </label>
                      {bookingDistrictOptions.length > 0 ? (
                        <select
                          value={bookingDistrict}
                          onChange={(e) => setBookingDistrict(e.target.value)}
                          className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none focus:border-[#9E2A4A]"
                        >
                          <option value="">აირჩიეთ უბანი</option>
                          {bookingDistrictOptions.map((d) => (
                            <option key={`${d.city}-${d.name}`} value={d.name}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={bookingDistrict}
                          onChange={(e) => setBookingDistrict(e.target.value)}
                          placeholder="უბანი / დასახლება"
                          className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none focus:border-[#9E2A4A]"
                        />
                      )}
                    </div>
                  </div>

                  {/* Address */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                      ზუსტი მისამართი (ქუჩა, კორპუსი, ბინა) *
                    </label>
                    <input
                      type="text"
                      required
                      value={bookingAddress}
                      onChange={(e) => setBookingAddress(e.target.value)}
                      placeholder="მაგ: პეკინის გამზ. 18, სადარბაზო 2, ბინა 14"
                      className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none focus:border-[#9E2A4A]"
                    />
                  </div>

                  {/* Note */}
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#574E52]">
                      კომენტარი / სასურველი დიზაინი (არასავალდებულო)
                    </label>
                    <textarea
                      rows={3}
                      value={bookingNote}
                      onChange={(e) => setBookingNote(e.target.value)}
                      placeholder="მაგ: მსურს ნაზი ფრენჩი ან წინა საფარის მოხსნა..."
                      className="w-full rounded-xl border border-[#DED5D0] bg-white px-3.5 py-2.5 text-sm text-[#1E1B1E] outline-none focus:border-[#9E2A4A]"
                    />
                  </div>

                  {bookingError && (
                    <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
                      {bookingError}
                    </div>
                  )}

                  {bookingSuccess && (
                    <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{bookingSuccess}</span>
                    </div>
                  )}

                  {firebaseUser && !hasSavedValidPhone && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900">
                      <span>
                        შეკვეთის გასაგზავნად ჯერ შეინახეთ მობილურის ნომერი (5XX XX XX XX).
                      </span>
                      <button
                        type="button"
                        onClick={() => setProfileModalOpen(true)}
                        className="rounded-lg bg-[#9E2A4A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#84203C]"
                      >
                        ნომრის დამატება
                      </button>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={bookingBusy || isSubmitBlockedByPhone}
                    className="w-full rounded-xl bg-[#9E2A4A] px-5 py-3.5 text-sm font-semibold text-white transition-colors hover:bg-[#84203C] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {bookingBusy ? 'იგზავნება...' : 'შეკვეთის გაგზავნა'}
                  </button>
                </form>
              </div>

              {/* Right Column: Signed-In My Bookings OR Guest Optional Auth Info */}
              <div className="rounded-3xl border border-[#EAE3DF] bg-white p-6 sm:p-7 lg:col-span-5">
                {firebaseUser ? (
                  <>
                    <h3 className="text-base font-bold text-[#1E1B1E]">ჩემი შეკვეთები</h3>
                    <p className="mt-1 text-xs text-[#756A6F]">
                      აქ ჩანს მხოლოდ თქვენი გაგზავნილი მოთხოვნები და მათი სტატუსი.
                    </p>

                    {myBookings.length === 0 ? (
                      <div className="mt-6 rounded-2xl border border-dashed border-[#DED5D0] bg-[#FAF8F6] p-6 text-center text-xs text-[#756A6F]">
                        ჯერ გაგზავნილი შეკვეთები არ გაქვთ.
                      </div>
                    ) : (
                      <div className="mt-5 space-y-3.5">
                        {myBookings.map((booking) => {
                      const meta = STATUS_META[booking.status];
                      return (
                        <div
                          key={booking.id}
                          className="rounded-2xl border border-[#EAE3DF] bg-[#FAF8F6] p-4"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-sm font-bold text-[#1E1B1E]">
                              {booking.serviceName}
                            </p>
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${meta.textClass}`}
                            >
                              <span className={`h-2 w-2 rounded-full ${meta.dotClass}`} />
                              {meta.label}
                            </span>
                          </div>

                          <div className="mt-2 space-y-1 text-xs text-[#6B6166]">
                            <p className="flex items-center gap-1.5">
                              <Clock className="h-3.5 w-3.5 text-[#9E2A4A]" />
                              <span>
                                {booking.date} ·{' '}
                                {booking.timeUnknown || !booking.time
                                  ? 'დრო დასაზუსტებელია'
                                  : booking.time}
                              </span>
                            </p>
                            <p className="flex items-center gap-1.5">
                              <MapPin className="h-3.5 w-3.5 text-[#9E2A4A]" />
                              <span>
                                {[booking.city, booking.district, booking.address]
                                  .filter(Boolean)
                                  .join(', ')}
                              </span>
                            </p>
                          </div>

                          {booking.status === 'pending' && (
                            <div className="mt-3 border-t border-[#EAE3DF] pt-2.5">
                              {confirmCancelId === booking.id ? (
                                <div className="flex items-center justify-between gap-2 text-xs">
                                  <span className="font-medium text-[#574E52]">
                                    გავაუქმოთ შეკვეთა?
                                  </span>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={cancellingBookingId === booking.id}
                                      onClick={() => void handleCancelBooking(booking)}
                                      className="rounded-lg bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                                    >
                                      დიახ, გაუქმება
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmCancelId(null)}
                                      className="rounded-lg border border-[#D9CFC9] bg-white px-2.5 py-1 font-medium text-[#574E52]"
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
                    })}
                      </div>
                    )}
                  </>
                ) : (
                  <div>
                    <h3 className="text-base font-bold text-[#1E1B1E]">
                      ანგარიშით შესვლა (არასავალდებულო)
                    </h3>
                    <p className="mt-1.5 text-xs leading-relaxed text-[#756A6F]">
                      რეგისტრაციის გარეშე გაგზავნილი შეკვეთა პირდაპირ გადაეცემა ეკოს. თუ გსურთ
                      შეკვეთების ისტორიისა და სტატუსის ნახვა, შეგიძლიათ შეხვიდეთ თქვენი ანგარიშით.
                    </p>
                    <div className="mt-5 flex flex-col gap-2.5">
                      <button
                        type="button"
                        onClick={() => void handleGoogleAuth()}
                        disabled={authBusy}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#9E2A4A] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#84203C] disabled:opacity-60"
                      >
                        <LogIn className="h-3.5 w-3.5" />
                        <span>Google-ით შესვლა</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAuthTab('login');
                          setAuthError(null);
                          setAuthModalOpen(true);
                        }}
                        className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[#D9CFC9] bg-[#FAF8F6] px-4 py-2.5 text-xs font-semibold text-[#1E1B1E] transition-colors hover:border-[#9E2A4A] hover:text-[#9E2A4A]"
                      >
                        <span>ელფოსტით შესვლა / რეგისტრაცია</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#EAE3DF] bg-white py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 text-xs text-[#756A6F] sm:flex-row sm:items-center sm:px-6">
          <div>
            <p className="text-sm font-bold text-[#1E1B1E]">EkoNails • ეკო</p>
            <p className="mt-1">მანიკური და პედიკური გამოძახებით — თბილისი და რეგიონები</p>
          </div>
          <p>© {new Date().getFullYear()} EkoNails. ყველა უფლება დაცულია.</p>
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
                    scrollToSection('booking');
                  }}
                  className="rounded-xl bg-[#9E2A4A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#84203C]"
                >
                  ამ დიზაინზე ჩაწერა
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
                      value={signupName}
                      onChange={(e) => setSignupName(e.target.value)}
                      placeholder="მაგ: ნინო აბაშიძე"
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
                  value={authPassword}
                  onChange={(e) => setAuthPassword(e.target.value)}
                  placeholder="მინიმუმ 6 სიმბოლო"
                  className="w-full rounded-xl border border-[#DED5D0] px-3.5 py-2.5 text-sm outline-none focus:border-[#9E2A4A]"
                />
              </div>

              {authError && (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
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

      {/* Mandatory Phone Completion / Profile Modal */}
      {profileModalOpen && firebaseUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!needsPhoneCompletion) setProfileModalOpen(false);
          }}
        >
          <div
            className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl sm:p-7"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-[#1E1B1E]">
                {needsPhoneCompletion
                  ? 'დაამატეთ მობილურის ნომერი'
                  : 'საკონტაქტო მონაცემები'}
              </h3>
              {!needsPhoneCompletion && (
                <button
                  type="button"
                  onClick={() => setProfileModalOpen(false)}
                  className="rounded-lg p-1.5 text-[#756A6F] hover:bg-[#F5F0ED]"
                >
                  <X className="h-5 w-5" />
                </button>
              )}
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#6B6166]">
              ონლაინ ჩაწერის დასადასტურებლად აუცილებელია მოქმედი მობილურის ნომერი (5XX XX XX XX).
            </p>

            <form onSubmit={handleSaveProfileSubmit} className="mt-5 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#574E52]">
                  სახელი და გვარი *
                </label>
                <input
                  type="text"
                  required
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full rounded-xl border border-[#DED5D0] px-3.5 py-2.5 text-sm outline-none focus:border-[#9E2A4A]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#574E52]">
                  მობილურის ნომერი (5XX XX XX XX) *
                </label>
                <input
                  type="tel"
                  required
                  value={profilePhone}
                  onChange={(e) => setProfilePhone(e.target.value)}
                  placeholder="599 12 34 56"
                  className="w-full rounded-xl border border-[#DED5D0] px-3.5 py-2.5 text-sm outline-none focus:border-[#9E2A4A]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[#574E52]">ქალაქი</label>
                  <select
                    value={profileCity}
                    onChange={(e) => {
                      setProfileCity(e.target.value);
                      const first = GEORGIA_DISTRICTS.find((d) => d.city === e.target.value);
                      setProfileDistrict(first?.name || '');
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
                  <label className="mb-1 block text-xs font-semibold text-[#574E52]">უბანი</label>
                  {profileDistrictOptions.length > 0 ? (
                    <select
                      value={profileDistrict}
                      onChange={(e) => setProfileDistrict(e.target.value)}
                      className="w-full rounded-xl border border-[#DED5D0] bg-white px-3 py-2 text-xs outline-none focus:border-[#9E2A4A]"
                    >
                      <option value="">აირჩიეთ</option>
                      {profileDistrictOptions.map((d) => (
                        <option key={`${d.city}-${d.name}`} value={d.name}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      type="text"
                      value={profileDistrict}
                      onChange={(e) => setProfileDistrict(e.target.value)}
                      className="w-full rounded-xl border border-[#DED5D0] px-3 py-2 text-xs outline-none focus:border-[#9E2A4A]"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[#574E52]">
                  მისამართი (არასავალდებულო)
                </label>
                <input
                  type="text"
                  value={profileAddress}
                  onChange={(e) => setProfileAddress(e.target.value)}
                  placeholder="ქუჩა, კორპუსი, ბინა"
                  className="w-full rounded-xl border border-[#DED5D0] px-3.5 py-2.5 text-sm outline-none focus:border-[#9E2A4A]"
                />
              </div>

              {profileError && (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  {profileError}
                </p>
              )}

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="submit"
                  disabled={profileBusy}
                  className="flex-1 rounded-xl bg-[#9E2A4A] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#84203C] disabled:opacity-60"
                >
                  {profileBusy ? 'ინახება...' : 'შენახვა და გაგრძელება'}
                </button>
                {needsPhoneCompletion && (
                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="rounded-xl border border-[#DED5D0] px-3.5 py-3 text-xs font-semibold text-[#574E52]"
                  >
                    გასვლა
                  </button>
                )}
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Public Floating AI Consultant Chat Widget (strictly public data only) */}
      <PublicAiConsultantWidget
        publicAiConfig={publicAiConfig}
        siteSettings={siteSettings}
        services={visibleServices}
        posts={visiblePosts}
        customerProfile={customerProfile}
        customerDisplayName={firebaseUser?.displayName || ''}
        onConfirmAiBooking={onSubmitAiChatBooking}
      />
    </div>
  );
};
