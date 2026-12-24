import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  Check,
  CheckCircle2,
  Edit3,
  Eye,
  EyeOff,
  Globe,
  Image as ImageIcon,
  Inbox,
  Link2,
  Lock,
  Newspaper,
  Phone,
  Plus,
  Search,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import {
  AdminPermissions,
  AiCmsDraft,
  AiPostMode,
  PublicAiConfig,
  PublicBooking,
  PublicBookingStatus,
  PublicPortfolioCategory,
  PublicPortfolioItem,
  PublicPost,
  PublicSiteSettings,
  ServiceItem,
  TelegramConfig,
  TelegramDeliveryStatus,
  TelegramEventKey,
} from '../types';
import {
  DEFAULT_PUBLIC_AI_BOOKING_RULES,
  DEFAULT_PUBLIC_AI_WELCOME_MESSAGE,
  DEFAULT_TELEGRAM_TEMPLATE,
  FULL_SUPER_ADMIN_PERMISSIONS,
  PORTFOLIO_CATEGORIES,
  TELEGRAM_TEMPLATE_VARIABLES,
  compressCmsImageFile,
  convertExternalImageUrl,
  deriveEnabledTelegramChatIds,
  getPortfolioCategoryLabel,
  renderTelegramTemplate,
} from '../utils/cmsUtils';
import { generateAiPostDraft } from '../services/aiPostStudio';
import { AdminEditPublicBookingInput } from '../services/publicSiteFirebase';
import { detectTelegramChats, sendTelegramTestMessage } from '../services/telegram';
import { CustomSelect } from './CustomSelect';
import { createStarterPortfolioItems } from '../data/publicStarterData';
import { normalizePhoneKey } from '../utils/phoneMatch';
import { ClientAvatar } from './CommonUI';
import { TouchDatePicker, TouchTimePicker } from './TouchDateTimePickers';

type CmsSubTab = 'bookings' | 'portfolio' | 'posts' | 'telegram' | 'public_ai' | 'settings';

interface SiteCmsViewProps {
  bookings: PublicBooking[];
  services?: ServiceItem[];
  customerAvatarsByUid?: Record<string, string>;
  customerAvatarsByPhone?: Record<string, string>;
  portfolioItems: PublicPortfolioItem[];
  posts: PublicPost[];
  telegramConfig: TelegramConfig;
  lastTelegramStatus?: TelegramDeliveryStatus | null;
  siteSettings: PublicSiteSettings;
  publicAiConfig: PublicAiConfig;
  geminiModel?: string;
  waApiBaseUrl: string;
  waApiKey: string;
  onConfirmBooking: (booking: PublicBooking) => Promise<void>;
  onRejectBooking: (booking: PublicBooking, adminComment?: string) => Promise<void>;
  onEditBooking: (booking: PublicBooking, patch: AdminEditPublicBookingInput) => Promise<void>;
  onTelegramStatusChange?: (status: TelegramDeliveryStatus) => void;
  onSavePortfolioItem: (item: PublicPortfolioItem, isNew: boolean) => Promise<void>;
  onDeletePortfolioItem: (itemId: string) => Promise<void>;
  onSavePost: (post: PublicPost, isNew: boolean) => Promise<void>;
  onDeletePost: (postId: string) => Promise<void>;
  onSaveTelegramConfig: (config: TelegramConfig) => Promise<void>;
  onSaveSiteSettings: (settings: PublicSiteSettings) => Promise<void>;
  onSavePublicAiConfig: (config: PublicAiConfig) => Promise<void>;
  onOpenAiAssistantWithPrompt: (prefillPrompt: string) => void;
  onOpenPublicWebsite?: () => void;
  permissions?: AdminPermissions;
}

const BOOKING_STATUS_LABEL: Record<PublicBookingStatus, { label: string; cls: string }> = {
  pending: { label: '⏳ მოლოდინშია', cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800' },
  confirmed: { label: '✅ დადასტურებულია', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800' },
  modified: { label: '✏️ კორექტირებულია', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800' },
  completed: { label: '💅 დასრულებულია', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800' },
  rejected: { label: '✕ უარყოფილია', cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800' },
  cancelled: { label: '✕ გაუქმებულია', cls: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' },
};

const TELEGRAM_EVENT_LABELS: Record<TelegramDeliveryStatus['event'], string> = {
  new_booking: 'ახალი შეკვეთა',
  new_registration: 'ახალი რეგისტრაცია',
  booking_cancelled: 'შეკვეთის გაუქმება',
  test: 'სატესტო შეტყობინება',
};

const EDIT_DURATION_PRESETS = [30, 45, 60, 90, 120, 150, 180];

const TELEGRAM_EVENTS_META: { key: TelegramEventKey; label: string; desc: string }[] = [
  { key: 'new_booking', label: 'ახალი შეკვეთა', desc: 'როცა მომხმარებელი საიტიდან დაჯავშნის ვიზიტს' },
  { key: 'new_registration', label: 'ახალი რეგისტრაცია', desc: 'როცა ახალი მომხმარებელი დაამატებს ნომერს' },
  { key: 'booking_cancelled', label: 'შეკვეთის გაუქმება', desc: 'როცა მომხმარებელი გააუქმებს თავის შეკვეთას' },
];

export const SiteCmsView: React.FC<SiteCmsViewProps> = ({
  bookings,
  services = [],
  customerAvatarsByUid,
  customerAvatarsByPhone,
  portfolioItems,
  posts,
  telegramConfig,
  lastTelegramStatus = null,
  siteSettings,
  publicAiConfig,
  geminiModel,
  waApiBaseUrl,
  waApiKey,
  onConfirmBooking,
  onRejectBooking,
  onEditBooking,
  onTelegramStatusChange,
  onSavePortfolioItem,
  onDeletePortfolioItem,
  onSavePost,
  onDeletePost,
  onSaveTelegramConfig,
  onSaveSiteSettings,
  onSavePublicAiConfig,
  onOpenAiAssistantWithPrompt,
  onOpenPublicWebsite,
  permissions = FULL_SUPER_ADMIN_PERMISSIONS,
}) => {
  const [subTab, setSubTab] = useState<CmsSubTab>(() => {
    if (permissions.canManageBookings) return 'bookings';
    if (permissions.canManageSiteContent) return 'portfolio';
    if (permissions.canManageTelegram) return 'telegram';
    if (permissions.canManageGemini) return 'public_ai';
    return 'bookings';
  });

  // --- Bookings state ---
  const [bookingFilter, setBookingFilter] = useState<'all' | PublicBookingStatus>('all');
  const [bookingActionId, setBookingActionId] = useState<string | null>(null);
  const [bookingFeedback, setBookingFeedback] = useState<string | null>(null);

  // Reject confirmation modal state (prevents accidental taps / S-Pen hits)
  const [rejectTargetBooking, setRejectTargetBooking] = useState<PublicBooking | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Admin Edit / Counter-Proposal modal state
  const [editTargetBooking, setEditTargetBooking] = useState<PublicBooking | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editTime, setEditTime] = useState('12:00');
  const [editTimeUnknown, setEditTimeUnknown] = useState(false);
  const [editSelectedServiceIds, setEditSelectedServiceIds] = useState<string[]>([]);
  const [editServiceName, setEditServiceName] = useState('');
  const [editServicePrice, setEditServicePrice] = useState(0);
  const [editDurationMinutes, setEditDurationMinutes] = useState(60);
  const [editStatus, setEditStatus] = useState<PublicBookingStatus>('modified');
  const [editAdminComment, setEditAdminComment] = useState('');
  const [editModalError, setEditModalError] = useState<string | null>(null);

  // --- Portfolio state ---
  const [editingPortfolioId, setEditingPortfolioId] = useState<string | null>(null);
  const [portfolioTitle, setPortfolioTitle] = useState('');
  const [portfolioCategory, setPortfolioCategory] = useState<PublicPortfolioCategory>('gel_polish');
  const [portfolioDesc, setPortfolioDesc] = useState('');
  const [portfolioImageInput, setPortfolioImageInput] = useState('');
  const [portfolioBusy, setPortfolioBusy] = useState(false);
  const [portfolioFeedback, setPortfolioFeedback] = useState<string | null>(null);

  // --- Posts & AI Post Studio state ---
  const [aiRawText, setAiRawText] = useState('');
  const [aiMode, setAiMode] = useState<AiPostMode>('fix_syntax');
  const [aiPhotoUrl, setAiPhotoUrl] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiDraft, setAiDraft] = useState<AiCmsDraft | null>(null);

  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postImageInput, setPostImageInput] = useState('');
  const [postPublished, setPostPublished] = useState(true);
  const [postBusy, setPostBusy] = useState(false);
  const [postFeedback, setPostFeedback] = useState<string | null>(null);

  // --- Telegram Read-Only protected state ---
  const [tgEditing, setTgEditing] = useState(false);
  const [tgDraft, setTgDraft] = useState<TelegramConfig>(telegramConfig);
  const [showBotToken, setShowBotToken] = useState(false);
  const [newChatId, setNewChatId] = useState('');
  const [newChatLabel, setNewChatLabel] = useState('');
  const [tgSaving, setTgSaving] = useState(false);
  const [tgToggleBusy, setTgToggleBusy] = useState<string | null>(null);
  const [tgDetectBusy, setTgDetectBusy] = useState(false);
  const [tgTestBusy, setTgTestBusy] = useState(false);
  const [tgFeedback, setTgFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // --- Public Site Settings Read-Only protected state ---
  const [siteSettingsEditing, setSiteSettingsEditing] = useState(false);
  const [siteSettingsDraft, setSiteSettingsDraft] = useState<PublicSiteSettings>(siteSettings);
  const [siteSettingsSaving, setSiteSettingsSaving] = useState(false);
  const [siteSettingsFeedback, setSiteSettingsFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  // --- Public AI Consultant Read-Only protected state ---
  const [publicAiEditing, setPublicAiEditing] = useState(false);
  const [publicAiDraft, setPublicAiDraft] = useState<PublicAiConfig>(publicAiConfig);
  const [publicAiSaving, setPublicAiSaving] = useState(false);
  const [publicAiToggleBusy, setPublicAiToggleBusy] = useState(false);
  const [publicAiFeedback, setPublicAiFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!tgEditing) {
      setTgDraft(telegramConfig);
    }
  }, [telegramConfig, tgEditing]);

  useEffect(() => {
    if (!siteSettingsEditing) {
      setSiteSettingsDraft(siteSettings);
    }
  }, [siteSettings, siteSettingsEditing]);

  useEffect(() => {
    if (!publicAiEditing) {
      setPublicAiDraft(publicAiConfig);
    }
  }, [publicAiConfig, publicAiEditing]);

  const pendingBookingsCount = useMemo(
    () => bookings.filter((b) => b.status === 'pending').length,
    [bookings]
  );

  const visibleSubTabs = useMemo(() => {
    const allTabs: Array<{
      id: CmsSubTab;
      label: string;
      icon: React.ComponentType<{ className?: string }>;
      badge: number;
      allowed: boolean;
    }> = [
      {
        id: 'bookings',
        label: 'საიტიდან შეკვეთები',
        icon: Inbox,
        badge: pendingBookingsCount,
        allowed: permissions.canManageBookings,
      },
      {
        id: 'portfolio',
        label: 'ნამუშევრები',
        icon: ImageIcon,
        badge: 0,
        allowed: permissions.canManageSiteContent,
      },
      {
        id: 'posts',
        label: 'სიახლეები და AI',
        icon: Newspaper,
        badge: 0,
        allowed: permissions.canManageSiteContent,
      },
      {
        id: 'telegram',
        label: 'Telegram მართვა',
        icon: Send,
        badge: 0,
        allowed: permissions.canManageTelegram,
      },
      {
        id: 'public_ai',
        label: '🤖 საჯარო AI',
        icon: Bot,
        badge: 0,
        allowed: permissions.canManageGemini,
      },
      {
        id: 'settings',
        label: '⚙️ საიტის პარამეტრები',
        icon: Settings,
        badge: 0,
        allowed: permissions.canManageSiteContent,
      },
    ];
    return allTabs.filter((t) => t.allowed);
  }, [
    pendingBookingsCount,
    permissions.canManageBookings,
    permissions.canManageSiteContent,
    permissions.canManageTelegram,
    permissions.canManageGemini,
  ]);

  useEffect(() => {
    if (visibleSubTabs.length > 0 && !visibleSubTabs.some((t) => t.id === subTab)) {
      setSubTab(visibleSubTabs[0].id);
    }
  }, [visibleSubTabs, subTab]);

  const filteredBookings = useMemo(() => {
    if (bookingFilter === 'all') return bookings;
    return bookings.filter((b) => b.status === bookingFilter);
  }, [bookings, bookingFilter]);

  const convertedPortfolioPreview = useMemo(() => {
    const res = convertExternalImageUrl(portfolioImageInput);
    return res.ok ? res.url : '';
  }, [portfolioImageInput]);

  const convertedPostPreview = useMemo(() => {
    const res = convertExternalImageUrl(postImageInput);
    return res.ok ? res.url : '';
  }, [postImageInput]);

  const convertedAiPhotoPreview = useMemo(() => {
    const res = convertExternalImageUrl(aiPhotoUrl);
    return res.ok ? res.url : '';
  }, [aiPhotoUrl]);

  // --- Booking Handlers ---
  const handleConfirm = async (booking: PublicBooking) => {
    setBookingActionId(booking.id);
    setBookingFeedback(null);
    try {
      await onConfirmBooking(booking);
      setBookingFeedback(`✓ „${booking.customerName}“-ის შეკვეთა დადასტურდა და განრიგში დაემატა.`);
    } catch (err) {
      setBookingFeedback(err instanceof Error ? err.message : 'დადასტურება ვერ მოხერხდა.');
    } finally {
      setBookingActionId(null);
    }
  };

  const handleOpenRejectDialog = (booking: PublicBooking) => {
    setRejectTargetBooking(booking);
    setRejectReason(booking.adminComment || '');
  };

  const handleConfirmReject = async () => {
    if (!rejectTargetBooking) return;
    const target = rejectTargetBooking;
    const reasonText = rejectReason.trim();
    setBookingActionId(target.id);
    setBookingFeedback(null);
    try {
      await onRejectBooking(target, reasonText);
      setBookingFeedback(`„${target.customerName}“-ის შეკვეთა უარყოფილია.`);
      setRejectTargetBooking(null);
      setRejectReason('');
    } catch (err) {
      setBookingFeedback(err instanceof Error ? err.message : 'უარყოფა ვერ მოხერხდა.');
    } finally {
      setBookingActionId(null);
    }
  };

  const handleOpenEditBooking = (booking: PublicBooking) => {
    setEditTargetBooking(booking);
    setEditDate(booking.date || new Date().toISOString().slice(0, 10));
    setEditTime(booking.time || '12:00');
    setEditTimeUnknown(Boolean(booking.timeUnknown || !booking.time));
    const matchedSvc = services.find(
      (s) => s.id === booking.serviceId || s.name.trim() === booking.serviceName.trim()
    );
    setEditSelectedServiceIds(matchedSvc ? [matchedSvc.id] : []);
    setEditServiceName(booking.serviceName || '');
    setEditServicePrice(Number(booking.servicePrice) || 0);
    setEditDurationMinutes(
      booking.durationMinutes || matchedSvc?.durationMinutes || 60
    );
    setEditStatus(booking.status === 'pending' ? 'modified' : booking.status);
    setEditAdminComment(booking.adminComment || '');
    setEditModalError(null);
  };

  const handleToggleEditService = (svc: ServiceItem) => {
    setEditSelectedServiceIds((prev) => {
      const nextIds = prev.includes(svc.id)
        ? prev.filter((id) => id !== svc.id)
        : [...prev, svc.id];
      const chosen = services.filter((s) => nextIds.includes(s.id));
      if (chosen.length > 0) {
        setEditServiceName(chosen.map((s) => s.name).join(' + '));
        setEditDurationMinutes(
          Math.max(15, chosen.reduce((sum, s) => sum + (s.durationMinutes || 60), 0))
        );
        setEditServicePrice(chosen.reduce((sum, s) => sum + (s.price || 0), 0));
      }
      return nextIds;
    });
  };

  const handleSaveEditBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTargetBooking) return;
    if (!editDate || !/^\d{4}-\d{2}-\d{2}$/.test(editDate)) {
      setEditModalError('აირჩიეთ სწორი თარიღი.');
      return;
    }
    if (!editServiceName.trim()) {
      setEditModalError('მიუთითეთ მომსახურების დასახელება.');
      return;
    }

    const target = editTargetBooking;
    setBookingActionId(target.id);
    setEditModalError(null);
    setBookingFeedback(null);
    try {
      await onEditBooking(target, {
        date: editDate,
        time: editTimeUnknown ? '' : editTime,
        timeUnknown: editTimeUnknown,
        serviceId: editSelectedServiceIds[0] || target.serviceId || '',
        serviceName: editServiceName.trim(),
        servicePrice: Math.max(0, Number(editServicePrice) || 0),
        durationMinutes: Math.max(5, Math.min(600, Math.round(Number(editDurationMinutes) || 60))),
        status: editStatus,
        adminComment: editAdminComment.trim(),
      });
      setBookingFeedback(`✓ „${target.customerName}“-ის შეკვეთა განახლდა.`);
      setEditTargetBooking(null);
    } catch (err) {
      setEditModalError(err instanceof Error ? err.message : 'ცვლილებების შენახვა ვერ მოხერხდა.');
    } finally {
      setBookingActionId(null);
    }
  };

  // --- Portfolio Handlers ---
  const resetPortfolioForm = () => {
    setEditingPortfolioId(null);
    setPortfolioTitle('');
    setPortfolioCategory('gel_polish');
    setPortfolioDesc('');
    setPortfolioImageInput('');
  };

  const handleEditPortfolio = (item: PublicPortfolioItem) => {
    setEditingPortfolioId(item.id);
    setPortfolioTitle(item.title);
    setPortfolioCategory(item.category);
    setPortfolioDesc(item.description);
    setPortfolioImageInput(item.imageUrl);
    setPortfolioFeedback(null);
  };

  const handlePortfolioFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setPortfolioFeedback(null);
    try {
      const dataUrl = await compressCmsImageFile(file, 900, 0.82);
      setPortfolioImageInput(dataUrl);
      setPortfolioFeedback('ფოტო დაკომპრესდა და მზად არის შესანახად.');
    } catch (err) {
      setPortfolioFeedback(err instanceof Error ? err.message : 'ფოტოს დამუშავება ვერ მოხერხდა.');
    }
  };

  const handlePortfolioSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPortfolioFeedback(null);
    const converted = convertExternalImageUrl(portfolioImageInput);
    const safeImg = converted.ok ? converted.url : '';
    if (!portfolioTitle.trim()) {
      setPortfolioFeedback('შეიყვანეთ ნამუშევრის სათაური.');
      return;
    }
    if (!safeImg) {
      setPortfolioFeedback(
        converted.error || 'ატვირთეთ ფოტო ან ჩასვით ფოტოს / Google Drive-ის სწორი ბმული.'
      );
      return;
    }
    setPortfolioBusy(true);
    try {
      const isNew = !editingPortfolioId;
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const item: PublicPortfolioItem = {
        id: editingPortfolioId || `port-${nowMs}`,
        title: portfolioTitle.trim(),
        category: portfolioCategory,
        description: portfolioDesc.trim(),
        imageUrl: safeImg,
        isSample: false,
        sortOrder: isNew ? 0 : portfolioItems.find((i) => i.id === editingPortfolioId)?.sortOrder ?? 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await onSavePortfolioItem(item, isNew);
      resetPortfolioForm();
      setPortfolioFeedback(isNew ? '✓ ნამუშევარი დაემატა გალერეაში.' : '✓ ნამუშევარი განახლდა.');
    } catch (err) {
      setPortfolioFeedback(err instanceof Error ? err.message : 'შენახვა ვერ მოხერხდა.');
    } finally {
      setPortfolioBusy(false);
    }
  };

  const handleImportStarters = async () => {
    setPortfolioBusy(true);
    setPortfolioFeedback(null);
    try {
      const starters = createStarterPortfolioItems();
      for (const item of starters) {
        await onSavePortfolioItem(item, true);
      }
      setPortfolioFeedback('✓ 6 საწყისი ნამუშევარი გადატანილია ღრუბელში სამართავად.');
    } catch (err) {
      setPortfolioFeedback(err instanceof Error ? err.message : 'იმპორტი ვერ მოხერხდა.');
    } finally {
      setPortfolioBusy(false);
    }
  };

  // --- Post & AI Post Studio Handlers ---
  const resetPostForm = () => {
    setEditingPostId(null);
    setPostTitle('');
    setPostBody('');
    setPostImageInput('');
    setPostPublished(true);
  };

  const handleEditPost = (post: PublicPost) => {
    setEditingPostId(post.id);
    setPostTitle(post.title);
    setPostBody(post.body);
    setPostImageInput(post.imageUrl || '');
    setPostPublished(post.published);
    setPostFeedback(null);
  };

  const handlePostFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'ai' | 'manual'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressCmsImageFile(file, 900, 0.82);
      if (target === 'ai') {
        setAiPhotoUrl(dataUrl);
      } else {
        setPostImageInput(dataUrl);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ფოტოს დამუშავება ვერ მოხერხდა.';
      if (target === 'ai') setAiError(msg);
      else setPostFeedback(msg);
    }
  };

  const handleGenerateAiDraft = async () => {
    setAiError(null);
    if (!aiRawText.trim()) {
      setAiError('შეიყვანეთ ტექსტი ან მოკლე იდეა AI-სთვის.');
      return;
    }
    setAiBusy(true);
    try {
      const result = await generateAiPostDraft({
        mode: aiMode,
        rawText: aiRawText,
        preferredModel: geminiModel,
      });
      setAiDraft({
        kind: 'post',
        mode: aiMode,
        title: result.title,
        body: result.body,
        imageUrl: convertedAiPhotoPreview,
        status: 'pending',
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI მონახაზის შექმნა ვერ მოხერხდა.');
    } finally {
      setAiBusy(false);
    }
  };

  const handlePublishAiDraft = async () => {
    if (!aiDraft || aiDraft.kind !== 'post') return;
    setPostBusy(true);
    setPostFeedback(null);
    try {
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      await onSavePost(
        {
          id: `post-${nowMs}`,
          title: aiDraft.title,
          body: aiDraft.body,
          imageUrl: aiDraft.imageUrl || '',
          published: true,
          authorName: 'ეკოNail',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        true
      );
      setAiDraft(null);
      setAiRawText('');
      setAiPhotoUrl('');
      setPostFeedback('✓ AI მონახაზი გამოქვეყნდა საიტზე!');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'გამოქვეყნება ვერ მოხერხდა.');
    } finally {
      setPostBusy(false);
    }
  };

  const handleMoveAiDraftToEditor = () => {
    if (!aiDraft || aiDraft.kind !== 'post') return;
    setEditingPostId(null);
    setPostTitle(aiDraft.title);
    setPostBody(aiDraft.body);
    setPostImageInput(aiDraft.imageUrl || '');
    setPostPublished(true);
    setAiDraft(null);
    setPostFeedback('მონახაზი გადავიდა რედაქტორში — ჩაასწორეთ და შეინახეთ.');
  };

  const handlePostSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPostFeedback(null);
    if (!postTitle.trim() || !postBody.trim()) {
      setPostFeedback('შეიყვანეთ პოსტის სათაური და ტექსტი.');
      return;
    }
    setPostBusy(true);
    try {
      const isNew = !editingPostId;
      const nowMs = Date.now();
      const nowIso = new Date(nowMs).toISOString();
      const convertedPostImg = postImageInput.trim() ? convertExternalImageUrl(postImageInput) : null;
      await onSavePost(
        {
          id: editingPostId || `post-${nowMs}`,
          title: postTitle.trim(),
          body: postBody.trim(),
          imageUrl: convertedPostImg?.ok ? convertedPostImg.url : '',
          published: postPublished,
          authorName: 'ეკოNail',
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        isNew
      );
      resetPostForm();
      setPostFeedback(isNew ? '✓ პოსტი შენახულია.' : '✓ პოსტი განახლდა.');
    } catch (err) {
      setPostFeedback(err instanceof Error ? err.message : 'შენახვა ვერ მოხერხდა.');
    } finally {
      setPostBusy(false);
    }
  };

  // --- Telegram Handlers ---
  const handleToggleTelegramMaster = async () => {
    if (tgEditing) {
      setTgDraft((prev) => ({ ...prev, enabled: !prev.enabled }));
      return;
    }
    if (tgToggleBusy) return;
    const nextEnabled = !telegramConfig.enabled;
    const nextConfig: TelegramConfig = {
      ...telegramConfig,
      enabled: nextEnabled,
      chatIds: deriveEnabledTelegramChatIds(telegramConfig.recipients),
    };
    setTgToggleBusy('master');
    setTgFeedback(null);
    setTgDraft(nextConfig);
    try {
      await onSaveTelegramConfig(nextConfig);
      setTgFeedback({
        type: 'ok',
        text: nextEnabled
          ? '✓ ყველა Telegram შეტყობინება ჩართულია.'
          : '✓ ყველა Telegram შეტყობინება გამორთულია.',
      });
    } catch (err) {
      setTgDraft(telegramConfig);
      setTgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'შენახვა ვერ მოხერხდა.',
      });
    } finally {
      setTgToggleBusy(null);
    }
  };

  const handleToggleRecipientEnabled = async (chatId: string) => {
    if (tgEditing) {
      setTgDraft((prev) => {
        const nextRecipients = prev.recipients.map((r) =>
          r.chatId === chatId ? { ...r, enabled: !r.enabled } : r
        );
        return {
          ...prev,
          recipients: nextRecipients,
          chatIds: deriveEnabledTelegramChatIds(nextRecipients),
        };
      });
      return;
    }

    if (tgToggleBusy) return;
    const target = telegramConfig.recipients.find((r) => r.chatId === chatId);
    if (!target) return;

    const nextEnabled = !target.enabled;
    const nextRecipients = telegramConfig.recipients.map((r) =>
      r.chatId === chatId ? { ...r, enabled: nextEnabled } : r
    );
    const nextConfig: TelegramConfig = {
      ...telegramConfig,
      recipients: nextRecipients,
      chatIds: deriveEnabledTelegramChatIds(nextRecipients),
    };

    setTgToggleBusy(chatId);
    setTgFeedback(null);
    setTgDraft(nextConfig);
    try {
      await onSaveTelegramConfig(nextConfig);
      setTgFeedback({
        type: 'ok',
        text: nextEnabled
          ? `✓ „${target.name || 'მიმღები'}“ ჩართულია — Telegram შეტყობინებებს მიიღებს.`
          : `✓ „${target.name || 'მიმღები'}“ გამორთულია — შეტყობინებები აღარ გაეგზავნება.`,
      });
    } catch (err) {
      setTgDraft(telegramConfig);
      setTgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'შენახვა ვერ მოხერხდა.',
      });
    } finally {
      setTgToggleBusy(null);
    }
  };

  const handleRenameChatRecipient = (chatId: string, name: string) => {
    setTgDraft((prev) => ({
      ...prev,
      recipients: prev.recipients.map((r) =>
        r.chatId === chatId ? { ...r, name: name.slice(0, 80) } : r
      ),
    }));
  };

  const handleAddChatRecipient = () => {
    const cleanId = newChatId.trim();
    if (!cleanId) return;
    if (tgDraft.recipients.some((r) => r.chatId === cleanId)) {
      setNewChatId('');
      setNewChatLabel('');
      return;
    }
    setTgDraft((prev) => {
      const nextRecipients = [
        ...prev.recipients,
        {
          chatId: cleanId,
          name: newChatLabel.trim() || 'მიმღები',
          enabled: true,
        },
      ];
      return {
        ...prev,
        recipients: nextRecipients,
        chatIds: deriveEnabledTelegramChatIds(nextRecipients),
      };
    });
    setNewChatId('');
    setNewChatLabel('');
  };

  const handleRemoveChatRecipient = (chatId: string) => {
    setTgDraft((prev) => {
      const nextRecipients = prev.recipients.filter((r) => r.chatId !== chatId);
      return {
        ...prev,
        recipients: nextRecipients,
        chatIds: deriveEnabledTelegramChatIds(nextRecipients),
      };
    });
  };

  const handleInsertTemplateVar = (token: string) => {
    setTgDraft((prev) => ({
      ...prev,
      template: `${prev.template}${prev.template.endsWith(' ') || prev.template.endsWith('\n') ? '' : ' '}${token}`,
    }));
  };

  const handleDetectChats = async () => {
    setTgFeedback(null);
    setTgDetectBusy(true);
    try {
      const res = await detectTelegramChats({
        botToken: tgDraft.botToken,
        apiBaseUrl: waApiBaseUrl,
        apiKey: waApiKey,
      });
      if (!res.ok) {
        setTgFeedback({ type: 'err', text: res.error || 'Chat ID ვერ მოიძებნა.' });
        return;
      }
      const discovered = res.chats || [];
      if (discovered.length === 0) {
        setTgFeedback({
          type: 'err',
          text: 'ბოტთან აქტიური ჩატები ვერ მოიძებნა — ჯერ მისწერეთ /start თქვენს Telegram ბოტს და სცადეთ თავიდან.',
        });
        return;
      }
      setTgDraft((prev) => {
        const map = new Map(prev.recipients.map((r) => [r.chatId, r]));
        for (const item of discovered) {
          const cleanId = item.id.trim();
          if (!cleanId) continue;
          const existing = map.get(cleanId);
          if (!existing) {
            map.set(cleanId, {
              chatId: cleanId,
              name: item.label?.trim() || 'მიმღები',
              enabled: true,
            });
          } else if (
            (!existing.name || existing.name === 'მიმღები') &&
            item.label?.trim()
          ) {
            map.set(cleanId, { ...existing, name: item.label.trim() });
          }
        }
        const nextRecipients = Array.from(map.values());
        return {
          ...prev,
          recipients: nextRecipients,
          chatIds: deriveEnabledTelegramChatIds(nextRecipients),
        };
      });
      setTgFeedback({
        type: 'ok',
        text: `✓ ნაპოვნია ${discovered.length} ჩატი. დააჭირეთ „შენახვას“ დასამახსოვრებლად.`,
      });
    } finally {
      setTgDetectBusy(false);
    }
  };

  const handleSaveTelegram = async () => {
    setTgSaving(true);
    setTgFeedback(null);
    try {
      const syncedDraft: TelegramConfig = {
        ...tgDraft,
        chatIds: deriveEnabledTelegramChatIds(tgDraft.recipients),
      };
      await onSaveTelegramConfig(syncedDraft);
      setTgEditing(false);
      setTgFeedback({ type: 'ok', text: '✓ Telegram პარამეტრები შენახულია ღრუბელში.' });
    } catch (err) {
      setTgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'შენახვა ვერ მოხერხდა.',
      });
    } finally {
      setTgSaving(false);
    }
  };

  const handleSendTestTelegram = async () => {
    setTgTestBusy(true);
    setTgFeedback(null);
    try {
      const activeConfig = tgEditing ? tgDraft : telegramConfig;
      const res = await sendTelegramTestMessage({
        config: {
          ...activeConfig,
          chatIds: deriveEnabledTelegramChatIds(activeConfig.recipients),
        },
        apiBaseUrl: waApiBaseUrl,
        apiKey: waApiKey,
        onStatus: onTelegramStatusChange,
      });
      setTgFeedback({
        type: res.ok ? 'ok' : 'err',
        text: res.ok
          ? res.message || '✓ სატესტო შეტყობინება წარმატებით გაიგზავნა Telegram-ში!'
          : res.error || 'სატესტო შეტყობინების გაგზავნა ვერ მოხერხდა.',
      });
    } finally {
      setTgTestBusy(false);
    }
  };

  const handleSaveSiteSettings = async () => {
    setSiteSettingsSaving(true);
    setSiteSettingsFeedback(null);
    try {
      await onSaveSiteSettings(siteSettingsDraft);
      setSiteSettingsEditing(false);
      setSiteSettingsFeedback({
        type: 'ok',
        text: '✓ საიტის პარამეტრები შენახულია და საჯარო საიტზე მყისიერად განახლდა.',
      });
    } catch (err) {
      setSiteSettingsFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'პარამეტრების შენახვა ვერ მოხერხდა.',
      });
    } finally {
      setSiteSettingsSaving(false);
    }
  };

  const handleSavePublicAiConfig = async () => {
    setPublicAiSaving(true);
    setPublicAiFeedback(null);
    try {
      await onSavePublicAiConfig({
        ...publicAiDraft,
        enabled: publicAiConfig.enabled,
      });
      setPublicAiEditing(false);
      setPublicAiFeedback({
        type: 'ok',
        text: '✓ საჯარო AI კონსულტანტის პარამეტრები შენახულია და საიტზე მყისიერად აისახა.',
      });
    } catch (err) {
      setPublicAiFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'AI პარამეტრების შენახვა ვერ მოხერხდა.',
      });
    } finally {
      setPublicAiSaving(false);
    }
  };

  const handleQuickTogglePublicAiEnabled = async () => {
    if (publicAiToggleBusy || publicAiSaving) return;
    const nextEnabled = !publicAiConfig.enabled;
    setPublicAiToggleBusy(true);
    setPublicAiFeedback(null);
    setSiteSettingsFeedback(null);
    setPublicAiDraft((prev) => ({ ...prev, enabled: nextEnabled }));
    try {
      await onSavePublicAiConfig({
        ...publicAiConfig,
        enabled: nextEnabled,
      });
      const okMsg = nextEnabled
        ? '✓ საჯარო AI კონსულტანტი ჩაირთო და საჯარო საიტზე მყისიერად გამოჩნდა.'
        : '✓ საჯარო AI კონსულტანტი გამორთულია და საჯარო საიტზე სრულად დაიმალა.';
      setPublicAiFeedback({ type: 'ok', text: okMsg });
      setSiteSettingsFeedback({ type: 'ok', text: okMsg });
    } catch (err) {
      setPublicAiDraft((prev) => ({ ...prev, enabled: publicAiConfig.enabled }));
      const errMsg =
        err instanceof Error ? err.message : 'საჯარო AI კონსულტანტის სტატუსის შეცვლა ვერ მოხერხდა.';
      setPublicAiFeedback({ type: 'err', text: errMsg });
      setSiteSettingsFeedback({ type: 'err', text: errMsg });
    } finally {
      setPublicAiToggleBusy(false);
    }
  };

  const sampleRenderedTelegram = useMemo(
    () =>
      renderTelegramTemplate(tgDraft.template || DEFAULT_TELEGRAM_TEMPLATE, {
        name: 'ნინო აბაშიძე',
        phone: '599 12 34 56',
        district: 'საბურთალო',
        address: 'პეკინის გამზ. 18, ბინა 14',
        service: 'გელ-ლაქი + მოხსნა',
        date: '2026-05-12',
        time: '14:30',
        note: 'ნაზი ფრენჩი',
      }),
    [tgDraft.template]
  );

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <div className="flex items-center gap-2">
            <Globe className="h-5 w-5 text-rose-600" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">საიტის მართვა</h2>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            მართეთ საჯარო საიტის შეკვეთები, ნამუშევრები, სიახლეები და Telegram შეტყობინებები ერთი ადგილიდან.
          </p>
        </div>
        {onOpenPublicWebsite && (
          <button
            type="button"
            onClick={onOpenPublicWebsite}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Globe className="h-3.5 w-3.5" />
            <span>საჯარო საიტის ნახვა</span>
          </button>
        )}
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {visibleSubTabs.map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-semibold transition-all ${
                active
                  ? 'border-rose-600 bg-rose-600 text-white shadow-sm'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              {tab.badge > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active ? 'bg-white text-rose-700' : 'bg-rose-600 text-white'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ================= TAB 1: PUBLIC BOOKINGS ================= */}
      {subTab === 'bookings' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'all', label: `ყველა (${bookings.length})` },
                  {
                    id: 'pending',
                    label: `მოლოდინშია (${bookings.filter((b) => b.status === 'pending').length})`,
                  },
                  {
                    id: 'confirmed',
                    label: `დადასტურებული (${bookings.filter((b) => b.status === 'confirmed').length})`,
                  },
                  {
                    id: 'modified',
                    label: `კორექტირებული (${bookings.filter((b) => b.status === 'modified').length})`,
                  },
                  {
                    id: 'rejected',
                    label: `უარყოფილი (${bookings.filter((b) => b.status === 'rejected').length})`,
                  },
                  {
                    id: 'cancelled',
                    label: `გაუქმებული (${bookings.filter((b) => b.status === 'cancelled').length})`,
                  },
                ] as { id: 'all' | PublicBookingStatus; label: string }[]
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setBookingFilter(f.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    bookingFilter === f.id
                      ? 'bg-slate-900 text-white dark:bg-rose-600'
                      : 'bg-white text-slate-600 border border-slate-200 dark:bg-slate-900 dark:text-slate-300 dark:border-slate-800'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {bookingFeedback && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              {bookingFeedback}
            </div>
          )}

          {filteredBookings.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
              ამ ფილტრით საიტიდან შეკვეთები არ მოიძებნა.
            </div>
          ) : (
            <div className="grid gap-3.5 md:grid-cols-2 min-w-0 max-w-full">
              {filteredBookings.map((booking) => {
                const st = BOOKING_STATUS_LABEL[booking.status] || BOOKING_STATUS_LABEL.pending;
                const bookingPhoneKey = normalizePhoneKey(booking.customerPhone);
                const customerAvatar =
                  (booking.userId && booking.userId !== 'guest'
                    ? customerAvatarsByUid?.[booking.userId] || ''
                    : '') ||
                  (bookingPhoneKey ? customerAvatarsByPhone?.[bookingPhoneKey] || '' : '');
                const bookingAvatarSource = customerAvatar
                  ? customerAvatar.startsWith('https://')
                    ? { photoURL: customerAvatar }
                    : { avatarDataUrl: customerAvatar }
                  : null;
                return (
                  <div
                    key={booking.id}
                    className="flex flex-col justify-between min-w-0 max-w-full overflow-hidden rounded-2xl border border-slate-200 bg-white p-3.5 sm:p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-start justify-between gap-2 min-w-0">
                        <div className="flex items-start gap-2.5 min-w-0 flex-1 basis-[180px]">
                          <div className="shrink-0">
                            <ClientAvatar
                              client={bookingAvatarSource}
                              name={booking.customerName}
                              size="sm"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <h3 className="text-sm font-bold text-slate-900 dark:text-white break-words leading-snug">
                                {booking.customerName}
                              </h3>
                              {booking.source === 'ai_chat' && (
                                <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-800 shrink-0 whitespace-nowrap">
                                  🤖 AI ჩატი
                                </span>
                              )}
                              {booking.isGuest && (
                                <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300 shrink-0 whitespace-nowrap">
                                  სტუმარი
                                </span>
                              )}
                              {booking.editedByAdmin && booking.status !== 'modified' && (
                                <span className="rounded-md bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:ring-sky-800 shrink-0 whitespace-nowrap">
                                  ✏️ კორექტირებული
                                </span>
                              )}
                            </div>
                            <a
                              href={`tel:${booking.customerPhone.replace(/\s+/g, '')}`}
                              className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-rose-600 hover:underline break-all"
                            >
                              <Phone className="h-3 w-3 shrink-0" />
                              <span>{booking.customerPhone}</span>
                            </a>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 max-w-full rounded-lg border px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${st.cls}`}
                        >
                          {st.label}
                        </span>
                      </div>

                      <div className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-300 min-w-0">
                        <p className="min-w-0 break-words [overflow-wrap:anywhere]">
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            მომსახურება:
                          </span>{' '}
                          {booking.serviceName}
                          {booking.durationMinutes ? ` · ~${booking.durationMinutes} წთ` : ''}
                          {booking.servicePrice > 0 ? ` (${booking.servicePrice} ₾)` : ''}
                        </p>
                        <p className="min-w-0 break-words [overflow-wrap:anywhere]">
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            თარიღი და დრო:
                          </span>{' '}
                          {booking.date} ·{' '}
                          {booking.timeUnknown || !booking.time
                            ? 'დრო დასაზუსტებელია'
                            : booking.time}
                        </p>
                        <p className="min-w-0 break-words [overflow-wrap:anywhere]">
                          <span className="font-semibold text-slate-800 dark:text-slate-100">
                            მისამართი:
                          </span>{' '}
                          {[booking.city, booking.district, booking.address]
                            .filter(Boolean)
                            .join(', ')}
                        </p>
                        {booking.note && (
                          <p className="min-w-0 break-words [overflow-wrap:anywhere] rounded-lg bg-slate-50 px-2.5 py-1.5 text-slate-600 dark:bg-slate-800/70 dark:text-slate-300">
                            შენიშვნა: {booking.note}
                          </p>
                        )}
                        {booking.adminComment && (
                          <p className="min-w-0 break-words [overflow-wrap:anywhere] rounded-lg border border-sky-200/80 bg-sky-50/70 px-2.5 py-1.5 text-sky-900 dark:border-sky-800/60 dark:bg-sky-950/35 dark:text-sky-200">
                            <span className="font-semibold">ადმინის კომენტარი:</span>{' '}
                            {booking.adminComment}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      {(booking.status === 'pending' || booking.status === 'modified') && (
                        <button
                          type="button"
                          disabled={bookingActionId === booking.id}
                          onClick={() => void handleConfirm(booking)}
                          className="inline-flex flex-1 min-w-[165px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>დადასტურება</span>
                        </button>
                      )}
                      {booking.status !== 'cancelled' && (
                        <button
                          type="button"
                          disabled={bookingActionId === booking.id}
                          onClick={() => handleOpenEditBooking(booking)}
                          className="inline-flex items-center justify-center gap-1 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-800 transition-colors hover:bg-sky-100 disabled:opacity-60 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          <span>✏️ კორექტირება</span>
                        </button>
                      )}
                      {(booking.status === 'pending' || booking.status === 'modified') && (
                        <button
                          type="button"
                          disabled={bookingActionId === booking.id}
                          onClick={() => handleOpenRejectDialog(booking)}
                          className="inline-flex items-center justify-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-100 disabled:opacity-60 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 cursor-pointer"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>უარყოფა</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================= TAB 2: PORTFOLIO GALLERY MANAGER ================= */}
      {subTab === 'portfolio' && (
        <div className="grid gap-5 lg:grid-cols-12">
          {/* Add / Edit Portfolio Form */}
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                {editingPortfolioId ? 'ნამუშევრის რედაქტირება' : 'ახალი ნამუშევრის დამატება'}
              </h3>
              {editingPortfolioId && (
                <button
                  type="button"
                  onClick={resetPortfolioForm}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                >
                  გაუქმება
                </button>
              )}
            </div>

            <form onSubmit={handlePortfolioSubmit} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  სათაური *
                </label>
                <input
                  type="text"
                  required
                  value={portfolioTitle}
                  onChange={(e) => setPortfolioTitle(e.target.value)}
                  placeholder="მაგ: მარგალიტისფერი გელ-ლაქი"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  კატეგორია *
                </label>
                <CustomSelect
                  ariaLabel="კატეგორია"
                  size="sm"
                  triggerClassName="bg-surface-card"
                  value={portfolioCategory}
                  onChange={(val) => setPortfolioCategory(val as PublicPortfolioCategory)}
                  options={PORTFOLIO_CATEGORIES.map((c) => ({
                    value: c.id,
                    label: c.label,
                  }))}
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                  მოკლე აღწერა
                </label>
                <textarea
                  rows={2}
                  value={portfolioDesc}
                  onChange={(e) => setPortfolioDesc(e.target.value)}
                  placeholder="მაგ: ნაზი ბზინვარება და ბუნებრივი ფორმა..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800"
                />
              </div>

              {/* 3 Photo Sources */}
              <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/40">
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  ფოტოს წყარო (3 მეთოდი)
                </p>

                <div className="flex flex-wrap gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-sm ring-1 ring-slate-200 hover:bg-slate-50 dark:bg-slate-800 dark:text-slate-200 dark:ring-slate-700">
                    <Upload className="h-3.5 w-3.5 text-rose-600" />
                    <span>ფოტოს ატვირთვა</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handlePortfolioFileUpload}
                      className="hidden"
                    />
                  </label>

                  <button
                    type="button"
                    onClick={() =>
                      onOpenAiAssistantWithPrompt(
                        'მინდა ახალი ნამუშევრის დამატება გალერეაში — მომიმზადე სათაური და აღწერა ჩემს ფოტოზე.'
                      )
                    }
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-800"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    <span>AI ასისტენტით</span>
                  </button>
                </div>

                <div>
                  <label className="mb-1 flex items-center gap-1 text-[11px] font-medium text-slate-500">
                    <Link2 className="h-3 w-3" />
                    <span>ან ჩასვით ფოტოს / Google Drive ბმული</span>
                  </label>
                  <input
                    type="text"
                    value={portfolioImageInput.startsWith('data:image/') ? '' : portfolioImageInput}
                    onChange={(e) => setPortfolioImageInput(e.target.value)}
                    placeholder="https://drive.google.com/file/d/..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>

                {convertedPortfolioPreview && (
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-700">
                    <img
                      src={convertedPortfolioPreview}
                      alt="წინასწარი ნახვა"
                      className="aspect-[4/3] w-full object-cover"
                    />
                  </div>
                )}
              </div>

              {portfolioFeedback && (
                <p className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  {portfolioFeedback}
                </p>
              )}

              <button
                type="submit"
                disabled={portfolioBusy}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-60"
              >
                <Plus className="h-4 w-4" />
                <span>
                  {portfolioBusy
                    ? 'ინახება...'
                    : editingPortfolioId
                      ? 'ცვლილებების შენახვა'
                      : 'გალერეაში დამატება'}
                </span>
              </button>
            </form>
          </div>

          {/* Existing Gallery Grid */}
          <div className="space-y-3 lg:col-span-7">
            {portfolioItems.length === 0 && (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center dark:border-slate-700 dark:bg-slate-900">
                <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                  საიტზე ახლა ნაჩვენებია 6 საწყისი ნამუშევარი.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  დაამატეთ თქვენი რეალური ფოტოები ან გადაიტანეთ საწყისი 6 ფოტო ღრუბელში, რომ შეძლოთ მათი რედაქტირება/წაშლა.
                </p>
                <button
                  type="button"
                  disabled={portfolioBusy}
                  onClick={() => void handleImportStarters()}
                  className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                >
                  საწყისი 6 ნამუშევრის გადატანა CMS-ში
                </button>
              </div>
            )}

            <div className="grid gap-3.5 sm:grid-cols-2">
              {portfolioItems.map((item) => (
                <div
                  key={item.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900"
                >
                  <div className="aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-800">
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="p-3.5">
                    <p className="text-[11px] font-semibold text-rose-600">
                      {getPortfolioCategoryLabel(item.category)}
                    </p>
                    <h4 className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
                      {item.title}
                    </h4>
                    {item.description && (
                      <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                        {item.description}
                      </p>
                    )}
                    <div className="mt-3 flex items-center gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => handleEditPortfolio(item)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>რედაქტირება</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeletePortfolioItem(item.id)}
                        className="inline-flex items-center justify-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 3: POSTS + AI POST STUDIO ================= */}
      {subTab === 'posts' && (
        <div className="space-y-5">
          {/* AI Post Studio Card */}
          <div className="rounded-2xl border border-rose-200/80 bg-gradient-to-br from-rose-50/70 via-white to-white p-4 shadow-sm dark:border-rose-900/60 dark:from-rose-950/30 dark:via-slate-900 dark:to-slate-900 sm:p-5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-rose-600" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                AI პოსტების ასისტენტი (მონახაზის გადახედვით)
              </h3>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              AI არასოდეს აქვეყნებს ავტომატურად — ჯერ გიჩვენებთ მონახაზს და მხოლოდ თქვენი დადასტურების შემდეგ გამოქვეყნდება.
            </p>

            {/* 2 Explicit Modes */}
            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setAiMode('fix_syntax')}
                className={`rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-all ${
                  aiMode === 'fix_syntax'
                    ? 'border-rose-600 bg-rose-600 text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-rose-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                ჩემი ტექსტის გამოყენება — მხოლოდ სინტაქსის გასწორება
              </button>
              <button
                type="button"
                onClick={() => setAiMode('generate_post')}
                className={`rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-all ${
                  aiMode === 'generate_post'
                    ? 'border-rose-600 bg-rose-600 text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-rose-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                AI-მ შექმნას პოსტი ამ ტექსტის მიხედვით
              </button>
            </div>

            <div className="mt-3 space-y-3">
              <textarea
                rows={3}
                value={aiRawText}
                onChange={(e) => setAiRawText(e.target.value)}
                placeholder={
                  aiMode === 'fix_syntax'
                    ? 'ჩაწერეთ თქვენი მზა ტექსტი — AI მხოლოდ გრამატიკას და პუნქტუაციას გაასწორებს...'
                    : 'ჩაწერეთ მოკლე იდეა (მაგ: მაისის აქცია -15% ფრენჩზე და პედიკურზე სახლში ვიზიტით)...'
                }
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800"
              />

              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <Upload className="h-3.5 w-3.5 text-rose-600" />
                  <span>ფოტოს მიმაგრება</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handlePostFileUpload(e, 'ai')}
                    className="hidden"
                  />
                </label>
                <input
                  type="text"
                  value={aiPhotoUrl.startsWith('data:image/') ? '' : aiPhotoUrl}
                  onChange={(e) => setAiPhotoUrl(e.target.value)}
                  placeholder="ან ფოტოს / Drive ბმული..."
                  className="min-w-[200px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="button"
                  disabled={aiBusy}
                  onClick={() => void handleGenerateAiDraft()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-rose-600 dark:hover:bg-rose-700"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{aiBusy ? 'მზადდება...' : 'მონახაზის მომზადება'}</span>
                </button>
              </div>

              {aiError && (
                <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                  {aiError}
                </p>
              )}

              {/* MANDATORY Draft Preview Card */}
              {aiDraft && aiDraft.kind === 'post' && (
                <div className="mt-3 rounded-2xl border-2 border-rose-300 bg-white p-4 shadow-sm dark:border-rose-700 dark:bg-slate-900">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-rose-600">
                      მონახაზის გადახედვა — ჯერ არ არის გამოქვეყნებული
                    </span>
                    <span className="text-[11px] font-medium text-slate-500">
                      {aiDraft.mode === 'fix_syntax' ? 'მხოლოდ სინტაქსი' : 'AI პოსტი'}
                    </span>
                  </div>

                  {aiDraft.imageUrl && (
                    <img
                      src={aiDraft.imageUrl}
                      alt="მონახაზის ფოტო"
                      className="mt-3 max-h-52 w-full rounded-xl object-cover"
                    />
                  )}

                  <h4 className="mt-3 text-base font-bold text-slate-900 dark:text-white">
                    {aiDraft.title}
                  </h4>
                  <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    {aiDraft.body}
                  </p>

                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <button
                      type="button"
                      disabled={postBusy}
                      onClick={() => void handlePublishAiDraft()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>გამოქვეყნება / შენახვა</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleMoveAiDraftToEditor}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      <span>ჩასწორება</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setAiDraft(null)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>გაუქმება</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Manual Post Editor + Published List */}
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:col-span-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  {editingPostId ? 'პოსტის რედაქტირება' : 'პოსტის ხელით დამატება'}
                </h3>
                {editingPostId && (
                  <button
                    type="button"
                    onClick={resetPostForm}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800"
                  >
                    გაუქმება
                  </button>
                )}
              </div>

              <form onSubmit={handlePostSubmit} className="mt-4 space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    სათაური *
                  </label>
                  <input
                    type="text"
                    required
                    value={postTitle}
                    onChange={(e) => setPostTitle(e.target.value)}
                    placeholder="პოსტის სათაური"
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600 dark:text-slate-300">
                    ტექსტი *
                  </label>
                  <textarea
                    rows={5}
                    required
                    value={postBody}
                    onChange={(e) => setPostBody(e.target.value)}
                    placeholder="პოსტის სრული ტექსტი..."
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                      <Upload className="h-3.5 w-3.5 text-rose-600" />
                      <span>ფოტო</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handlePostFileUpload(e, 'manual')}
                        className="hidden"
                      />
                    </label>
                    <input
                      type="text"
                      value={postImageInput.startsWith('data:image/') ? '' : postImageInput}
                      onChange={(e) => setPostImageInput(e.target.value)}
                      placeholder="ან ფოტოს / Drive ბმული (არასავალდებულო)"
                      className="min-w-[160px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  {convertedPostPreview && (
                    <img
                      src={convertedPostPreview}
                      alt="პოსტის ფოტო"
                      className="max-h-36 w-full rounded-xl object-cover"
                    />
                  )}
                </div>

                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={postPublished}
                    onChange={(e) => setPostPublished(e.target.checked)}
                    className="h-4 w-4 accent-rose-600"
                  />
                  <span>გამოქვეყნებულია საჯარო საიტზე</span>
                </label>

                {postFeedback && (
                  <p className="rounded-xl bg-slate-100 px-3 py-2 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                    {postFeedback}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={postBusy}
                  className="w-full rounded-xl bg-rose-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {postBusy ? 'ინახება...' : editingPostId ? 'განახლება' : 'პოსტის შენახვა'}
                </button>
              </form>
            </div>

            {/* Existing Posts */}
            <div className="space-y-3 lg:col-span-7">
              {posts.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900">
                  ღრუბელში ჯერ პოსტები არ არის დამატებული (საიტზე ჩანს საწყისი სიახლეები).
                </div>
              ) : (
                posts.map((post) => (
                  <div
                    key={post.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span
                          className={`text-[11px] font-semibold ${
                            post.published ? 'text-emerald-600' : 'text-amber-600'
                          }`}
                        >
                          {post.published ? 'გამოქვეყნებულია' : 'დამალულია (დრაფტი)'}
                        </span>
                        <h4 className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white">
                          {post.title}
                        </h4>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleEditPost(post)}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeletePost(post.id)}
                          className="rounded-lg border border-rose-200 bg-rose-50 p-1.5 text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-2 line-clamp-3 whitespace-pre-line text-xs text-slate-600 dark:text-slate-300">
                      {post.body}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 4: TELEGRAM CONTROL PANEL (READ-ONLY LOCKED) ================= */}
      {subTab === 'telegram' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <div className="flex items-center gap-2">
                <Send className="h-4 w-4 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Telegram შეტყობინებების მართვა
                </h3>
                {!tgEditing && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                    <Lock className="h-3 w-3" />
                    დაცულია
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                მიიღეთ მყისიერი შეტყობინება Telegram-ში ახალი შეკვეთის, რეგისტრაციის ან გაუქმების დროს.
              </p>
            </div>

            {!tgEditing ? (
              <button
                type="button"
                onClick={() => {
                  setTgDraft(telegramConfig);
                  setTgEditing(true);
                  setTgFeedback(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>რედაქტირება</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={tgSaving}
                  onClick={() => void handleSaveTelegram()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{tgSaving ? 'ინახება...' : 'შენახვა'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTgDraft(telegramConfig);
                    setTgEditing(false);
                    setTgFeedback(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>გაუქმება</span>
                </button>
              </div>
            )}
          </div>

          <div className="mt-5 space-y-5">
            {/* Last Telegram Delivery Status Diagnostic Card */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/35">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  ბოლო Telegram შეტყობინების სტატუსი
                </p>
                {lastTelegramStatus ? (
                  <span
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-semibold ${
                      !lastTelegramStatus.ok
                        ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                        : lastTelegramStatus.skipped
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    }`}
                  >
                    {!lastTelegramStatus.ok
                      ? '✕ შეცდომა'
                      : lastTelegramStatus.skipped
                        ? 'გამოტოვებულია'
                        : '✓ გაიგზავნა'}
                  </span>
                ) : (
                  <span className="rounded-lg bg-slate-200/80 px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:bg-slate-700 dark:text-slate-300">
                    ჩანაწერი ჯერ არ არის
                  </span>
                )}
              </div>
              {lastTelegramStatus ? (
                <div className="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-300">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      <strong className="text-slate-800 dark:text-slate-100">მოვლენა:</strong>{' '}
                      {TELEGRAM_EVENT_LABELS[lastTelegramStatus.event] || lastTelegramStatus.event}
                    </span>
                    <span>
                      <strong className="text-slate-800 dark:text-slate-100">დრო:</strong>{' '}
                      {(() => {
                        try {
                          return new Date(lastTelegramStatus.timestamp).toLocaleString('ka-GE', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          });
                        } catch {
                          return lastTelegramStatus.timestamp;
                        }
                      })()}
                    </span>
                    {typeof lastTelegramStatus.httpStatus === 'number' && (
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        HTTP {lastTelegramStatus.httpStatus}
                      </span>
                    )}
                  </div>
                  {lastTelegramStatus.reason && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words">
                      {lastTelegramStatus.reason}
                    </p>
                  )}
                </div>
              ) : (
                <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  როგორც კი საიტიდან ახალი შეკვეთა შემოვა ან სატესტო შეტყობინებას გააგზავნით, ზუსტი სტატუსი აქ გამოჩნდება.
                </p>
              )}
            </div>

            {/* Master Enabled Toggle */}
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    ყველა Telegram შეტყობინება აქტიურია
                  </p>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                      tgDraft.enabled
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {tgToggleBusy === 'master'
                      ? 'ინახება...'
                      : tgDraft.enabled
                        ? 'ჩართულია'
                        : 'გამორთულია'}
                  </span>
                  {!tgEditing && (
                    <span className="rounded-md bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                      მყისიერი გადართვა
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                  გამორთვისას Telegram-ში შეტყობინებები ერთიანად შეჩერდება ყველა მიმღებისთვის.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={tgDraft.enabled}
                aria-label="ყველა Telegram შეტყობინება აქტიურია"
                disabled={tgToggleBusy !== null}
                onClick={() => void handleToggleTelegramMaster()}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${
                  tgDraft.enabled ? 'bg-rose-600' : 'bg-slate-300 dark:bg-slate-600'
                } ${tgToggleBusy !== null ? 'cursor-wait opacity-60' : 'cursor-pointer'}`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    tgDraft.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Bot Token */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Bot Token (@BotFather)
              </label>
              <div className="flex gap-2">
                <input
                  type={showBotToken ? 'text' : 'password'}
                  data-no-ka="true"
                  disabled={!tgEditing}
                  value={tgDraft.botToken}
                  onChange={(e) => setTgDraft((prev) => ({ ...prev, botToken: e.target.value }))}
                  placeholder="123456789:AAH..."
                  className="flex-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-rose-500 disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:disabled:bg-slate-800/60"
                />
                <button
                  type="button"
                  onClick={() => setShowBotToken((v) => !v)}
                  className="rounded-xl border border-slate-200 px-3 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                  title={showBotToken ? 'დამალვა' : 'ჩვენება'}
                >
                  {showBotToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {/* Multi-recipient Chat IDs + Per-Recipient Toggle Switches + Auto-Detect */}
            {(() => {
              const enabledRecipientsCount = tgDraft.recipients.filter((r) => r.enabled).length;
              return (
                <div className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          მიმღები Chat ID-ები ({enabledRecipientsCount}/{tgDraft.recipients.length}{' '}
                          აქტიური)
                        </p>
                        {!tgEditing && tgDraft.recipients.length > 0 && (
                          <span className="rounded-md bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                            ინდივიდუალური გადართვა
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        ჩართეთ ან გამორთეთ თითოეული მიმღები დამოუკიდებლად — შეტყობინებები მხოლოდ ჩართულებს გაეგზავნებათ.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={!tgEditing || tgDetectBusy}
                      onClick={() => void handleDetectChats()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300"
                    >
                      <Search className="h-3.5 w-3.5" />
                      <span>{tgDetectBusy ? 'ეძებს...' : 'Chat ID-ის ავტო-პოვნა'}</span>
                    </button>
                  </div>

                  {tgDraft.recipients.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400">
                      მიმღები ჯერ არ არის დამატებული — დააჭირეთ „რედაქტირებას“ და გამოიყენეთ „Chat ID-ის ავტო-პოვნა“ ან დაამატეთ ხელით.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {tgDraft.recipients.map((item) => {
                        const isBusy = tgToggleBusy === item.chatId;
                        return (
                          <div
                            key={item.chatId}
                            className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-xs transition-colors ${
                              item.enabled
                                ? 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-800/70'
                                : 'border-slate-200/70 bg-slate-50/80 opacity-75 dark:border-slate-800 dark:bg-slate-900/50'
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                              {tgEditing ? (
                                <input
                                  type="text"
                                  value={item.name}
                                  onChange={(e) =>
                                    handleRenameChatRecipient(item.chatId, e.target.value)
                                  }
                                  placeholder="მიმღები (მაგ: ეკო)"
                                  aria-label={`მიმღების სახელი ${item.chatId}`}
                                  className="w-36 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-900 outline-none focus:border-rose-500 dark:border-slate-600 dark:bg-slate-900 dark:text-white sm:w-44"
                                />
                              ) : (
                                <span
                                  className={`font-bold ${
                                    item.enabled
                                      ? 'text-slate-900 dark:text-white'
                                      : 'text-slate-500 line-through dark:text-slate-400'
                                  }`}
                                >
                                  {item.name || 'მიმღები'}
                                </span>
                              )}
                              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {item.chatId}
                              </span>
                              <span
                                className={`rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                                  item.enabled
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                    : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                                }`}
                              >
                                {isBusy
                                  ? 'ინახება...'
                                  : item.enabled
                                    ? 'აქტიურია'
                                    : 'გამორთულია'}
                              </span>
                            </div>

                            <div className="flex items-center gap-2.5">
                              <button
                                type="button"
                                role="switch"
                                aria-checked={item.enabled}
                                aria-label={`${item.name || 'მიმღები'} (${item.chatId}) შეტყობინებები`}
                                disabled={tgToggleBusy !== null}
                                onClick={() => void handleToggleRecipientEnabled(item.chatId)}
                                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${
                                  item.enabled
                                    ? 'bg-emerald-500'
                                    : 'bg-slate-300 dark:bg-slate-600'
                                } ${tgToggleBusy !== null ? 'cursor-wait opacity-60' : 'cursor-pointer'}`}
                              >
                                <span
                                  className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition-transform ${
                                    item.enabled ? 'translate-x-6' : 'translate-x-1'
                                  }`}
                                />
                              </button>

                              <button
                                type="button"
                                disabled={!tgEditing}
                                onClick={() => handleRemoveChatRecipient(item.chatId)}
                                title={
                                  tgEditing
                                    ? 'მიმღების წაშლა'
                                    : 'წასაშლელად დააჭირეთ „რედაქტირებას“'
                                }
                                aria-label={`წაშლა ${item.name || item.chatId}`}
                                className="rounded-lg p-1.5 text-rose-600 transition-colors hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-35 dark:hover:bg-rose-950/50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {tgDraft.recipients.length > 0 && enabledRecipientsCount === 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-[11px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                      ყველა მიმღები გამორთულია — შეტყობინებები არავის გაეგზავნება, სანამ მინიმუმ ერთ მიმღებს არ ჩართავთ.
                    </div>
                  )}

                  {tgEditing && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <input
                        type="text"
                        value={newChatLabel}
                        onChange={(e) => setNewChatLabel(e.target.value)}
                        placeholder="სახელი (არასავალდებულო, მაგ: ეკო)"
                        className="min-w-[160px] flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800"
                      />
                      <input
                        type="text"
                        data-no-ka="true"
                        value={newChatId}
                        onChange={(e) => setNewChatId(e.target.value)}
                        placeholder="Chat ID (მაგ: 512345678)"
                        className="w-48 rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-xs outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800"
                      />
                      <button
                        type="button"
                        onClick={handleAddChatRecipient}
                        className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-rose-600"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>დამატება</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Event Toggles */}
            <div>
              <p className="mb-2 text-xs font-bold text-slate-900 dark:text-white">
                მოვლენების არჩევა
              </p>
              <div className="grid gap-2 sm:grid-cols-3">
                {TELEGRAM_EVENTS_META.map((ev) => (
                  <label
                    key={ev.key}
                    className="flex items-start gap-2.5 rounded-xl border border-slate-200 p-3 dark:border-slate-800"
                  >
                    <input
                      type="checkbox"
                      disabled={!tgEditing}
                      checked={Boolean(tgDraft.events[ev.key])}
                      onChange={(e) =>
                        setTgDraft((prev) => ({
                          ...prev,
                          events: { ...prev.events, [ev.key]: e.target.checked },
                        }))
                      }
                      className="mt-0.5 h-4 w-4 accent-rose-600 disabled:opacity-60"
                    />
                    <span className="text-xs">
                      <span className="block font-semibold text-slate-900 dark:text-white">
                        {ev.label}
                      </span>
                      <span className="text-[11px] text-slate-500">{ev.desc}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>

            {/* Template + Clickable Variable Chips */}
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-900 dark:text-white">
                  შეტყობინების შაბლონი
                </label>
                <div className="mb-2 flex flex-wrap gap-1.5">
                  {TELEGRAM_TEMPLATE_VARIABLES.map((token) => (
                    <button
                      key={token}
                      type="button"
                      disabled={!tgEditing}
                      onClick={() => handleInsertTemplateVar(token)}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    >
                      {token}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={7}
                  disabled={!tgEditing}
                  value={tgDraft.template}
                  onChange={(e) => setTgDraft((prev) => ({ ...prev, template: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 font-mono text-xs outline-none focus:border-rose-500 disabled:bg-slate-100 disabled:text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:disabled:bg-slate-800/60"
                />
              </div>

              <div>
                <p className="mb-1.5 text-xs font-bold text-slate-900 dark:text-white">
                  წინასწარი ნახვა (ნიმუში)
                </p>
                <div className="whitespace-pre-line rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-200">
                  {sampleRenderedTelegram}
                </div>
              </div>
            </div>

            {tgFeedback && (
              <div
                className={`rounded-xl border px-4 py-3 text-xs font-medium ${
                  tgFeedback.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                    : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                }`}
              >
                {tgFeedback.text}
              </div>
            )}

            {/* Test Button */}
            <div className="flex justify-end border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                disabled={tgTestBusy}
                onClick={() => void handleSendTestTelegram()}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-slate-800 disabled:opacity-60 dark:bg-rose-600 dark:hover:bg-rose-700"
              >
                <Send className="h-3.5 w-3.5" />
                <span>
                  {tgTestBusy ? 'იგზავნება...' : 'სატესტო შეტყობინების გაგზავნა'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= TAB 5: PUBLIC AI CONSULTANT (READ-ONLY LOCKED) ================= */}
      {subTab === 'public_ai' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Bot className="h-4 w-4 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  🤖 საჯარო AI კონსულტანტი (ვებსაიტის ჩატი)
                </h3>
                {!publicAiEditing && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                    <Lock className="h-3 w-3" />
                    დაცულია
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                მართეთ საიტის მარჯვენა ქვედა ჩატი („✨ ეკოს კონსულტანტი“), მისალმება და შეკვეთის პირობები კოდის გარეშე. კონსულტანტს არ აქვს წვდომა პირად განრიგზე ან მომხმარებელთა ბაზაზე.
              </p>
            </div>

            {!publicAiEditing ? (
              <button
                type="button"
                onClick={() => {
                  setPublicAiDraft(publicAiConfig);
                  setPublicAiEditing(true);
                  setPublicAiFeedback(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>✏️ რედაქტირება</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={publicAiSaving}
                  onClick={() => void handleSavePublicAiConfig()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{publicAiSaving ? 'ინახება...' : '✓ შენახვა'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPublicAiDraft(publicAiConfig);
                    setPublicAiEditing(false);
                    setPublicAiFeedback(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>✕ გაუქმება</span>
                </button>
              </div>
            )}
          </div>

          <div className="mt-5 space-y-4">
            {/* Toggle 1: Enable Public AI Chat */}
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    საჯარო AI კონსულტანტი ჩართულია
                  </p>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                      publicAiConfig.enabled
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {publicAiToggleBusy
                      ? 'ინახება...'
                      : publicAiConfig.enabled
                        ? 'ჩართულია'
                        : 'გამორთულია'}
                  </span>
                  <span className="rounded-md bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                    მყისიერი გადართვა
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  ჩართულ მდგომარეობაში საიტზე ჩანს „✨ ეკოს კონსულტანტი“ ჩატი. გამორთვისას ღილაკი და ფანჯარა მყისიერად იმალება.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={publicAiConfig.enabled}
                aria-label="საჯარო AI კონსულტანტი ჩართულია"
                disabled={publicAiToggleBusy}
                onClick={() => void handleQuickTogglePublicAiEnabled()}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${
                  publicAiConfig.enabled ? 'bg-rose-600' : 'bg-slate-300 dark:bg-slate-600'
                } ${publicAiToggleBusy ? 'cursor-wait opacity-60' : 'cursor-pointer'}`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    publicAiConfig.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Toggle 2: Allow Booking / Callback Request via Chat */}
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    შეკვეთის / ზარის მოთხოვნის მიღება ჩატით (დაურეგისტრირებლისთვისაც)
                  </p>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                      publicAiDraft.allowChatBooking
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {publicAiDraft.allowChatBooking ? 'ჩართულია' : 'გამორთულია'}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  AI აგროვებს სახელს, ნომერს, პროცედურასა და უბანს, ხოლო დადასტურების შემდეგ შეკვეთა იგზავნება როგორც ადმინ-პანელში, ისე Telegram-ში.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={publicAiDraft.allowChatBooking}
                aria-label="შეკვეთის / ზარის მოთხოვნის მიღება ჩატით"
                disabled={!publicAiEditing}
                onClick={() =>
                  setPublicAiDraft((prev) => ({
                    ...prev,
                    allowChatBooking: !prev.allowChatBooking,
                  }))
                }
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${
                  publicAiDraft.allowChatBooking ? 'bg-rose-600' : 'bg-slate-300 dark:bg-slate-600'
                } ${!publicAiEditing ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    publicAiDraft.allowChatBooking ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Welcome Message */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-900 dark:text-white">
                  მისალმების ტექსტი
                </label>
                {publicAiEditing && (
                  <button
                    type="button"
                    onClick={() =>
                      setPublicAiDraft((prev) => ({
                        ...prev,
                        welcomeMessage: DEFAULT_PUBLIC_AI_WELCOME_MESSAGE,
                      }))
                    }
                    className="text-[11px] font-semibold text-rose-600 hover:underline"
                  >
                    სტანდარტულის აღდგენა
                  </button>
                )}
              </div>
              <textarea
                rows={3}
                disabled={!publicAiEditing}
                maxLength={1000}
                value={publicAiDraft.welcomeMessage}
                onChange={(e) =>
                  setPublicAiDraft((prev) => ({
                    ...prev,
                    welcomeMessage: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 outline-none focus:border-rose-500 disabled:bg-slate-100 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800/60"
              />
            </div>

            {/* AI Rules & Booking Instructions */}
            <div>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-900 dark:text-white">
                  AI-ის პირობები და ინსტრუქცია შეკვეთისას
                </label>
                {publicAiEditing && (
                  <button
                    type="button"
                    onClick={() =>
                      setPublicAiDraft((prev) => ({
                        ...prev,
                        bookingRules: DEFAULT_PUBLIC_AI_BOOKING_RULES,
                      }))
                    }
                    className="text-[11px] font-semibold text-rose-600 hover:underline"
                  >
                    სტანდარტულის აღდგენა
                  </button>
                )}
              </div>
              <textarea
                rows={6}
                disabled={!publicAiEditing}
                maxLength={4000}
                value={publicAiDraft.bookingRules}
                onChange={(e) =>
                  setPublicAiDraft((prev) => ({
                    ...prev,
                    bookingRules: e.target.value,
                  }))
                }
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 outline-none focus:border-rose-500 disabled:bg-slate-100 disabled:text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:disabled:bg-slate-800/60"
              />
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                შეგიძლიათ ნებისმიერ დროს შეცვალოთ ტონი, აქციების პირობები ან დამატებითი შეკითხვები, რომლებსაც კონსულტანტი სტუმარს დაუსვამს.
              </p>
            </div>

            {!publicAiEditing && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                პარამეტრების შესაცვლელად დააჭირეთ ღილაკს „✏️ რედაქტირება“ ზედა მარჯვენა კუთხეში.
              </p>
            )}

            {publicAiFeedback && (
              <div
                className={`rounded-xl border px-4 py-3 text-xs font-medium ${
                  publicAiFeedback.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                    : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                }`}
              >
                {publicAiFeedback.text}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= TAB 6: PUBLIC SITE SETTINGS (READ-ONLY LOCKED) ================= */}
      {subTab === 'settings' && (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <Settings className="h-4 w-4 text-rose-600" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  ⚙️ საიტის პარამეტრები
                </h3>
                {!siteSettingsEditing && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500">
                    <Lock className="h-3 w-3" />
                    დაცულია
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                ცვლილებები ინახება ღრუბელში და საჯარო საიტზე მყისიერად აისახება რეალურ დროში.
              </p>
            </div>

            {!siteSettingsEditing ? (
              <button
                type="button"
                onClick={() => {
                  setSiteSettingsDraft(siteSettings);
                  setSiteSettingsEditing(true);
                  setSiteSettingsFeedback(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>✏️ რედაქტირება</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={siteSettingsSaving}
                  onClick={() => void handleSaveSiteSettings()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{siteSettingsSaving ? 'ინახება...' : '✓ შენახვა'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSiteSettingsDraft(siteSettings);
                    setSiteSettingsEditing(false);
                    setSiteSettingsFeedback(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>✕ გაუქმება</span>
                </button>
              </div>
            )}
          </div>

          <div className="mt-5 space-y-4">
            {/* Instant Toggle: Public AI Consultant Enabled */}
            {permissions.canManageGemini && (
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-rose-200/80 bg-rose-50/50 p-4 dark:border-rose-900/60 dark:bg-rose-950/20">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    🤖 საჯარო AI კონსულტანტი ჩართულია
                  </p>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                      publicAiConfig.enabled
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {publicAiToggleBusy
                      ? 'ინახება...'
                      : publicAiConfig.enabled
                        ? 'ჩართულია'
                        : 'გამორთულია'}
                  </span>
                  <span className="rounded-md bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                    მყისიერი გადართვა
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  გამორთულ მდგომარეობაში საჯარო საიტზე „✨ ეკოს კონსულტანტი“ ღილაკი და ჩატი მყისიერად იმალება (შენახვა ავტომატურია).
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={publicAiConfig.enabled}
                aria-label="საჯარო AI კონსულტანტი ჩართულია"
                disabled={publicAiToggleBusy}
                onClick={() => void handleQuickTogglePublicAiEnabled()}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${
                  publicAiConfig.enabled ? 'bg-rose-600' : 'bg-slate-300 dark:bg-slate-600'
                } ${publicAiToggleBusy ? 'cursor-wait opacity-60' : 'cursor-pointer'}`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    publicAiConfig.enabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
            )}

            {/* Toggle 1: Show Prices on Public Site */}
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    ფასების ჩვენება საჯარო საიტზე
                  </p>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                      siteSettingsDraft.showPricesOnPublicSite
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {siteSettingsDraft.showPricesOnPublicSite ? 'ჩართულია' : 'გამორთულია'}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  გამორთულ მდგომარეობაში საიტზე მომსახურების ფასები (₾) დამალულია.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={siteSettingsDraft.showPricesOnPublicSite}
                aria-label="ფასების ჩვენება საჯარო საიტზე"
                disabled={!siteSettingsEditing}
                onClick={() =>
                  setSiteSettingsDraft((prev) => ({
                    ...prev,
                    showPricesOnPublicSite: !prev.showPricesOnPublicSite,
                  }))
                }
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${
                  siteSettingsDraft.showPricesOnPublicSite
                    ? 'bg-rose-600'
                    : 'bg-slate-300 dark:bg-slate-600'
                } ${!siteSettingsEditing ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    siteSettingsDraft.showPricesOnPublicSite ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {/* Toggle 2: Allow Guest Booking */}
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">
                    დაურეგისტრირებელი მომხმარებლის ჩაწერა
                  </p>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                      siteSettingsDraft.allowGuestBooking
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {siteSettingsDraft.allowGuestBooking ? 'ჩართულია' : 'გამორთულია'}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  გამორთულ მდგომარეობაში ონლაინ შეკვეთას მხოლოდ რეგისტრირებული მომხმარებელი გააგზავნის.
                </p>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={siteSettingsDraft.allowGuestBooking}
                aria-label="დაურეგისტრირებელი მომხმარებლის ჩაწერა"
                disabled={!siteSettingsEditing}
                onClick={() =>
                  setSiteSettingsDraft((prev) => ({
                    ...prev,
                    allowGuestBooking: !prev.allowGuestBooking,
                  }))
                }
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors focus:outline-none focus:ring-2 focus:ring-rose-500/40 ${
                  siteSettingsDraft.allowGuestBooking
                    ? 'bg-rose-600'
                    : 'bg-slate-300 dark:bg-slate-600'
                } ${!siteSettingsEditing ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
                    siteSettingsDraft.allowGuestBooking ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {!siteSettingsEditing && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                პარამეტრების შესაცვლელად დააჭირეთ ღილაკს „✏️ რედაქტირება“ ზედა მარჯვენა კუთხეში.
              </p>
            )}

            {siteSettingsFeedback && (
              <div
                className={`rounded-xl border px-4 py-3 text-xs font-medium ${
                  siteSettingsFeedback.type === 'ok'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                    : 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                }`}
              >
                {siteSettingsFeedback.text}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ================= MODAL 1: REJECT ORDER CONFIRMATION ================= */}
      {rejectTargetBooking && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => {
            if (bookingActionId !== rejectTargetBooking.id) setRejectTargetBooking(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="შეკვეთის უარყოფა"
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:max-w-md sm:rounded-3xl"
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                დარწმუნებული ხართ, რომ გსურთ „{rejectTargetBooking.customerName}“-ის შეკვეთის უარყოფა?
              </h3>
              <button
                type="button"
                disabled={bookingActionId === rejectTargetBooking.id}
                onClick={() => setRejectTargetBooking(null)}
                aria-label="დახურვა"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {rejectTargetBooking.serviceName} · {rejectTargetBooking.date}
              {rejectTargetBooking.time && !rejectTargetBooking.timeUnknown
                ? ` · ${rejectTargetBooking.time}`
                : ''}
            </p>

            <div className="mt-4">
              <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                მიზეზი / კომენტარი — არასავალდებულო
              </label>
              <textarea
                rows={3}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="მაგ: ამ დღეს თავისუფალი დრო აღარ გვაქვს, სცადეთ ხვალინდელი თარიღი..."
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={bookingActionId === rejectTargetBooking.id}
                onClick={() => setRejectTargetBooking(null)}
                className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
              >
                <span>✕ გაუქმება</span>
              </button>
              <button
                type="button"
                disabled={bookingActionId === rejectTargetBooking.id}
                onClick={() => void handleConfirmReject()}
                className="inline-flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
              >
                <span>
                  {bookingActionId === rejectTargetBooking.id
                    ? 'იგზავნება...'
                    : '✓ დიახ, უარყოფა'}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================= MODAL 2: ADMIN ORDER EDIT / COUNTER-PROPOSAL ================= */}
      {editTargetBooking && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
          onClick={() => {
            if (bookingActionId !== editTargetBooking.id) setEditTargetBooking(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="შეკვეთის კორექტირება"
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900 sm:max-w-lg sm:rounded-3xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  ✏️ შეკვეთის კორექტირება
                </h3>
                <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                  {editTargetBooking.customerName} · {editTargetBooking.customerPhone}
                </p>
              </div>
              <button
                type="button"
                disabled={bookingActionId === editTargetBooking.id}
                onClick={() => setEditTargetBooking(null)}
                aria-label="დახურვა"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => void handleSaveEditBooking(e)}
              className="flex-1 space-y-4 overflow-y-auto px-5 py-4"
            >
              {editModalError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300">
                  {editModalError}
                </div>
              )}

              {/* Date & Time with Custom Touch Pickers */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    თარიღი
                  </label>
                  <TouchDatePicker value={editDate} onChange={setEditDate} />
                </div>
                <div>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      დრო
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editTimeUnknown}
                        onChange={(e) => setEditTimeUnknown(e.target.checked)}
                        className="h-3.5 w-3.5 accent-rose-600"
                      />
                      <span>დასაზუსტებელია</span>
                    </label>
                  </div>
                  <TouchTimePicker
                    value={editTimeUnknown ? '' : editTime}
                    isUnknown={editTimeUnknown}
                    onClearUnknown={() => setEditTimeUnknown(false)}
                    onChange={(nextTime) => {
                      setEditTime(nextTime);
                      if (editTimeUnknown) setEditTimeUnknown(false);
                    }}
                  />
                </div>
              </div>

              {/* Services catalog quick select + editable name */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  პროცედურა / მომსახურებები
                </label>
                {services.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {services.map((svc) => {
                      const active = editSelectedServiceIds.includes(svc.id);
                      return (
                        <button
                          key={svc.id}
                          type="button"
                          onClick={() => handleToggleEditService(svc)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                            active
                              ? 'border-rose-600 bg-rose-600 text-white'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-rose-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {svc.name} ({svc.durationMinutes} წთ)
                        </button>
                      );
                    })}
                  </div>
                )}
                <input
                  type="text"
                  required
                  value={editServiceName}
                  onChange={(e) => setEditServiceName(e.target.value)}
                  placeholder="მაგ: გელ-ლაქი + მოხსნა"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              {/* Duration & Price */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    ხანგრძლივობა (წთ)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={600}
                    step={5}
                    value={editDurationMinutes}
                    onChange={(e) => setEditDurationMinutes(Number(e.target.value) || 60)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {EDIT_DURATION_PRESETS.map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setEditDurationMinutes(mins)}
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold cursor-pointer ${
                          editDurationMinutes === mins
                            ? 'bg-slate-900 text-white dark:bg-rose-600'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                      >
                        {mins} წთ
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    ფასი (₾)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={editServicePrice}
                    onChange={(e) => setEditServicePrice(Number(e.target.value) || 0)}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>

              {/* Status */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  სტატუსი
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { id: 'pending', label: '⏳ მოლოდინში' },
                      { id: 'confirmed', label: '✅ დადასტურებული' },
                      { id: 'modified', label: '✏️ კორექტირებული' },
                      { id: 'rejected', label: '✕ უარყოფილი' },
                    ] as { id: PublicBookingStatus; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEditStatus(opt.id)}
                      className={`min-h-[38px] rounded-xl border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        editStatus === opt.id
                          ? 'border-rose-600 bg-rose-600 text-white shadow-xs'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Admin Comment */}
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  ადმინის კომენტარი (გამოჩნდება მომხმარებლის კაბინეტში)
                </label>
                <textarea
                  rows={3}
                  value={editAdminComment}
                  onChange={(e) => setEditAdminComment(e.target.value)}
                  placeholder="მაგ: 15:15-ის ნაცვლად 16:30-ზე შეგვიძლია"
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-rose-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  disabled={bookingActionId === editTargetBooking.id}
                  onClick={() => setEditTargetBooking(null)}
                  className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                >
                  გაუქმება
                </button>
                <button
                  type="submit"
                  disabled={bookingActionId === editTargetBooking.id}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-rose-700 disabled:opacity-60 cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>
                    {bookingActionId === editTargetBooking.id
                      ? 'ინახება...'
                      : 'ცვლილებების შენახვა'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
