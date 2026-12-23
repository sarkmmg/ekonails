import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Bot,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  LogIn,
  MessageCircle,
  Minus,
  Pencil,
  RotateCcw,
  Send,
  Smile,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import {
  CustomerProfile,
  DirectChatMessage,
  DirectChatThread,
  PublicAiBookingDraft,
  PublicAiConfig,
  PublicAiMessage,
  PublicPost,
  PublicSiteSettings,
} from '../types';
import { getLocalIsoDate } from '../data/sampleData';
import { MESSENGER_EMOJI_CATEGORIES, insertEmojiAtCursor } from '../utils/chatAttachments';
import { normalizeGeorgianPhone } from '../utils/cmsUtils';
import { PublicServiceCatalogItem } from '../services/publicSiteFirebase';
import {
  markDirectChatReadCloud,
  sendDirectChatMessageCloud,
  subscribeCustomerDirectChatThread,
  subscribeDirectChatMessages,
} from '../services/directChats';
import {
  PublicAiConsultantError,
  PublicAiDiagnosticInfo,
  formatAdminDiagnosticLine,
  sendPublicAiConsultantMessage,
} from '../services/publicAiConsultant';
import { CustomSelect } from './CustomSelect';
import { EkoLogo } from './EkoLogo';
import { TouchDatePicker, TouchTimePicker } from './TouchDateTimePickers';

export interface PublicAiConsultantWidgetProps {
  publicAiConfig: PublicAiConfig;
  siteSettings: PublicSiteSettings;
  workingHoursLabel?: string;
  services: PublicServiceCatalogItem[];
  posts: PublicPost[];
  customerProfile: CustomerProfile | null;
  customerDisplayName?: string;
  firebaseUser?: User | null;
  geminiModel?: string;
  isAdmin?: boolean;
  onConfirmAiBooking: (draft: PublicAiBookingDraft) => Promise<void>;
  onOpenAuthModal?: () => void;
}

const CONFIRMATION_SUCCESS_MESSAGE =
  '✅ თქვენი მოთხოვნა მიღებულია! ეკო მალე დაგიკავშირდებათ მითითებულ ნომერზე.';

function formatShortTime(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString('ka-GE', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

export const PublicAiConsultantWidget: React.FC<PublicAiConsultantWidgetProps> = ({
  publicAiConfig,
  siteSettings,
  workingHoursLabel,
  services,
  posts,
  customerProfile,
  customerDisplayName,
  firebaseUser = null,
  geminiModel,
  isAdmin = false,
  onConfirmAiBooking,
  onOpenAuthModal,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isLauncherExpanded, setIsLauncherExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<'ai' | 'direct'>(
    publicAiConfig.enabled ? 'ai' : 'direct'
  );
  const [messages, setMessages] = useState<PublicAiMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [errorDiagnostic, setErrorDiagnostic] = useState<PublicAiDiagnosticInfo | null>(null);
  const [lastFailedAiRequest, setLastFailedAiRequest] = useState<{
    text: string;
    history: PublicAiMessage[];
  } | null>(null);
  const [isEmojiOpen, setIsEmojiOpen] = useState(false);
  const [emojiCategoryIdx, setEmojiCategoryIdx] = useState(0);

  // Direct 1-on-1 chat with Eko (`direct_chats/{uid}`)
  const [directThread, setDirectThread] = useState<DirectChatThread | null>(null);
  const [directMessages, setDirectMessages] = useState<DirectChatMessage[]>([]);
  const [directSending, setDirectSending] = useState(false);
  const [directError, setDirectError] = useState<string | null>(null);

  const normalizedWelcomeMessage = useMemo(
    () =>
      (publicAiConfig.welcomeMessage || '')
        .replace(/EkoNails\s*[•·]\s*ეკო/gi, 'ეკოNail')
        .replace(/EkoNail\s*[•·]\s*ეკო/gi, 'ეკოNail')
        .replace(/EkoNails/gi, 'ეკოNail')
        .replace(/EkoNail/gi, 'ეკოNail'),
    [publicAiConfig.welcomeMessage]
  );

  // Confirmation card inline edit & submit states
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<PublicAiBookingDraft | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [submittingMsgId, setSubmittingMsgId] = useState<string | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const directScrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const emojiPopoverRef = useRef<HTMLDivElement | null>(null);

  const resolvedCustomerName =
    customerProfile?.name || customerDisplayName || firebaseUser?.displayName || 'მომხმარებელი';
  const resolvedCustomerEmail = customerProfile?.email || firebaseUser?.email || '';
  const resolvedCustomerPhone = customerProfile?.phone || '';

  // Subscribe to customer's own direct chat thread & messages when signed in
  useEffect(() => {
    if (!firebaseUser?.uid) {
      setDirectThread(null);
      setDirectMessages([]);
      return;
    }
    const unsubThread = subscribeCustomerDirectChatThread(
      firebaseUser.uid,
      (thread) => setDirectThread(thread),
      () => {
        // Ignore transient offline errors
      }
    );
    const unsubMsgs = subscribeDirectChatMessages(
      firebaseUser.uid,
      (msgs) => setDirectMessages(msgs),
      () => {
        // Ignore transient offline errors
      }
    );
    return () => {
      unsubThread();
      unsubMsgs();
    };
  }, [firebaseUser?.uid]);

  // Sync welcome greeting when chat starts or admin updates welcomeMessage before user types
  useEffect(() => {
    setMessages((prev) => {
      if (prev.length === 0) {
        return [
          {
            id: 'welcome-0',
            role: 'assistant',
            text: normalizedWelcomeMessage,
            isWelcome: true,
            createdAt: new Date().toISOString(),
          },
        ];
      }
      if (prev.length === 1 && prev[0].id === 'welcome-0') {
        return [
          {
            ...prev[0],
            text: normalizedWelcomeMessage,
            isWelcome: true,
          },
        ];
      }
      return prev;
    });
  }, [normalizedWelcomeMessage]);

  // If AI is disabled in real time, switch to direct tab for signed-in users or close for guests
  useEffect(() => {
    if (!publicAiConfig.enabled) {
      if (firebaseUser) {
        setActiveTab('direct');
      } else {
        setIsOpen(false);
        setIsMinimized(false);
        setIsEmojiOpen(false);
      }
    }
  }, [publicAiConfig.enabled, firebaseUser]);

  const isPopupVisible = isOpen && !isMinimized;
  const unreadByCustomer = directThread?.unreadByCustomer || 0;
  const isAdminTakeover = Boolean(firebaseUser && directThread?.mode === 'admin');

  // Auto-mark direct messages as read when customer views the direct chat tab
  useEffect(() => {
    if (
      isPopupVisible &&
      activeTab === 'direct' &&
      firebaseUser?.uid &&
      unreadByCustomer > 0
    ) {
      void markDirectChatReadCloud(firebaseUser.uid, 'customer').catch(() => {});
    }
  }, [isPopupVisible, activeTab, firebaseUser?.uid, unreadByCustomer]);

  useEffect(() => {
    if (isPopupVisible && activeTab === 'ai') {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isPopupVisible, activeTab, messages, isLoading]);

  useEffect(() => {
    if (isPopupVisible && activeTab === 'direct') {
      directScrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isPopupVisible, activeTab, directMessages, directSending]);

  // Close emoji popover on outside click or Escape
  useEffect(() => {
    if (!isEmojiOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (emojiPopoverRef.current && !emojiPopoverRef.current.contains(e.target as Node)) {
        setIsEmojiOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsEmojiOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isEmojiOpen]);

  const visitorPrefill = useMemo(() => {
    if (!customerProfile && !customerDisplayName) return null;
    return {
      name: customerProfile?.name || customerDisplayName || '',
      phone: customerProfile?.phone || '',
      city: customerProfile?.city || '',
      district: customerProfile?.district || '',
      address: customerProfile?.address || '',
    };
  }, [customerProfile, customerDisplayName]);

  const quickChips = useMemo(() => {
    const chips = ['რა მომსახურებები გაქვთ?'];
    if (publicAiConfig.allowChatBooking) {
      chips.push('მინდა ჩაწერა');
    }
    chips.push('როგორ მუშაობთ გამოძახებით?');
    return chips;
  }, [publicAiConfig.allowChatBooking]);

  if (!publicAiConfig.enabled && !firebaseUser) {
    return null;
  }

  const handleOpenChat = () => {
    setIsLauncherExpanded(false);
    setIsOpen(true);
    setIsMinimized(false);
    if (!publicAiConfig.enabled) {
      setActiveTab('direct');
    } else if (unreadByCustomer > 0 || isAdminTakeover) {
      setActiveTab('direct');
    }
    window.setTimeout(() => inputRef.current?.focus(), 80);
  };

  const handleSelectDirectTab = () => {
    setActiveTab('direct');
    setDirectError(null);
    setIsEmojiOpen(false);
    window.setTimeout(() => inputRef.current?.focus(), 60);
  };

  const handleResetChat = () => {
    setMessages([
      {
        id: 'welcome-0',
        role: 'assistant',
        text: normalizedWelcomeMessage,
        isWelcome: true,
        createdAt: new Date().toISOString(),
      },
    ]);
    setEditingMsgId(null);
    setEditDraft(null);
    setErrorText(null);
    setErrorDiagnostic(null);
    setLastFailedAiRequest(null);
    setInputValue('');
  };

  const handleSendDirectMessage = async (cleanText: string) => {
    if (!firebaseUser?.uid || !cleanText || directSending) return;
    setDirectError(null);
    setIsEmojiOpen(false);
    setInputValue('');
    setDirectSending(true);
    try {
      await sendDirectChatMessageCloud({
        chatId: firebaseUser.uid,
        customerName: resolvedCustomerName,
        customerEmail: resolvedCustomerEmail,
        customerPhone: resolvedCustomerPhone,
        senderUid: firebaseUser.uid,
        senderName: resolvedCustomerName,
        senderRole: 'customer',
        text: cleanText,
        attachments: [],
      });
    } catch (err) {
      console.error('[PublicAiConsultantWidget] Direct chat send failed:', err);
      setDirectError(
        err instanceof Error
          ? err.message
          : 'შეტყობინების გაგზავნა ვერ მოხერხდა. სცადეთ კიდევ ერთხელ.'
      );
      setInputValue(cleanText);
    } finally {
      setDirectSending(false);
    }
  };

  const handleSend = async (overrideText?: string) => {
    const clean = (overrideText ?? inputValue).trim();
    if (!clean) return;

    // Direct chat tab OR Admin human-takeover active: route directly to Eko, AI stays 100% silent!
    if (activeTab === 'direct' || isAdminTakeover) {
      if (!firebaseUser?.uid) {
        onOpenAuthModal?.();
        return;
      }
      if (activeTab !== 'direct') {
        setActiveTab('direct');
      }
      await handleSendDirectMessage(clean);
      return;
    }

    if (isLoading) return;

    setErrorText(null);
    setErrorDiagnostic(null);
    setLastFailedAiRequest(null);
    setIsEmojiOpen(false);
    if (overrideText === undefined) {
      setInputValue('');
    }

    const userMsg: PublicAiMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
      createdAt: new Date().toISOString(),
    };

    const prevHistory = messages;
    const nextHistory = [...prevHistory, userMsg];
    setMessages(nextHistory);
    setIsLoading(true);

    try {
      const response = await sendPublicAiConsultantMessage({
        message: clean,
        history: prevHistory,
        services,
        posts,
        siteSettings,
        publicAiConfig,
        workingHours: workingHoursLabel,
        visitorPrefill,
        preferredModel: geminiModel,
      });

      const assistantMsg: PublicAiMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: response.reply,
        bookingDraft: response.bookingDraft,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      setLastFailedAiRequest({ text: clean, history: prevHistory });
      if (err instanceof PublicAiConsultantError) {
        if (err.diagnostic.status === 402 || err.diagnostic.status === 429) {
          console.info('[PublicAiConsultantWidget] AI service limited:', err.diagnostic);
        } else {
          console.error('[PublicAiConsultantWidget] AI request failed:', err);
        }
        setErrorText(err.message);
        setErrorDiagnostic(err.diagnostic);
      } else {
        console.error('[PublicAiConsultantWidget] AI request failed:', err);
        const rawMsg =
          err instanceof Error
            ? err.message
            : 'კავშირი დროებით შეწყდა. გთხოვთ სცადოთ კიდევ ერთხელ.';
        setErrorText(rawMsg);
        setErrorDiagnostic({
          code: 'UNKNOWN',
          status: null,
          reason: rawMsg,
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleRetryLastAiMessage = async () => {
    if (!lastFailedAiRequest || isLoading) return;
    const { text, history: prevHistory } = lastFailedAiRequest;
    setErrorText(null);
    setErrorDiagnostic(null);
    setIsLoading(true);

    try {
      const response = await sendPublicAiConsultantMessage({
        message: text,
        history: prevHistory,
        services,
        posts,
        siteSettings,
        publicAiConfig,
        workingHours: workingHoursLabel,
        visitorPrefill,
        preferredModel: geminiModel,
      });

      const assistantMsg: PublicAiMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        text: response.reply,
        bookingDraft: response.bookingDraft,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);
      setLastFailedAiRequest(null);
    } catch (err) {
      if (err instanceof PublicAiConsultantError) {
        if (err.diagnostic.status === 402 || err.diagnostic.status === 429) {
          console.info('[PublicAiConsultantWidget] AI retry limited:', err.diagnostic);
        } else {
          console.error('[PublicAiConsultantWidget] AI retry failed:', err);
        }
        setErrorText(err.message);
        setErrorDiagnostic(err.diagnostic);
      } else {
        console.error('[PublicAiConsultantWidget] AI retry failed:', err);
        const rawMsg =
          err instanceof Error
            ? err.message
            : 'კავშირი დროებით შეწყდა. გთხოვთ სცადოთ კიდევ ერთხელ.';
        setErrorText(rawMsg);
        setErrorDiagnostic({
          code: 'UNKNOWN',
          status: null,
          reason: rawMsg,
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const handleInsertEmoji = (emoji: string) => {
    const input = inputRef.current;
    const start = input?.selectionStart ?? inputValue.length;
    const end = input?.selectionEnd ?? inputValue.length;
    const { nextValue, nextCursor } = insertEmojiAtCursor(inputValue, emoji, start, end);
    setInputValue(nextValue);
    window.setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        inputRef.current.setSelectionRange(nextCursor, nextCursor);
      }
    }, 10);
  };

  const handleStartEditDraft = (msgId: string, draft: PublicAiBookingDraft) => {
    setEditingMsgId(msgId);
    setEditDraft({ ...draft });
    setEditError(null);
  };

  const handleSaveEditDraft = (msgId: string) => {
    if (!editDraft) return;
    if (!editDraft.customerName.trim()) {
      setEditError('მიუთითეთ თქვენი სახელი.');
      return;
    }
    const phoneCheck = normalizeGeorgianPhone(editDraft.customerPhone);
    if (!phoneCheck.valid) {
      setEditError('შეიყვანეთ ქართული ნომერი (მაგ: 599 12 34 56).');
      return;
    }

    const updatedDraft: PublicAiBookingDraft = {
      ...editDraft,
      customerName: editDraft.customerName.trim(),
      customerPhone: phoneCheck.formatted,
      city: editDraft.city.trim() || 'თბილისი',
      district: editDraft.district.trim(),
      address: editDraft.address.trim(),
      note: editDraft.note.trim(),
      time: editDraft.timeUnknown ? '' : editDraft.time,
    };

    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, bookingDraft: updatedDraft } : m))
    );
    setEditingMsgId(null);
    setEditDraft(null);
    setEditError(null);
  };

  const handleConfirmDraft = async (msgId: string, draft: PublicAiBookingDraft) => {
    if (draft.status === 'submitted' || submittingMsgId) return;
    const phoneCheck = normalizeGeorgianPhone(draft.customerPhone);
    if (!draft.customerName.trim() || !phoneCheck.valid) {
      handleStartEditDraft(msgId, draft);
      setEditError('გთხოვთ შეამოწმოთ სახელი და მობილურის ნომერი (5XX XX XX XX).');
      return;
    }

    setSubmittingMsgId(msgId);
    setErrorText(null);
    try {
      await onConfirmAiBooking({
        ...draft,
        customerPhone: phoneCheck.formatted,
      });

      setMessages((prev) => [
        ...prev.map((m) =>
          m.id === msgId && m.bookingDraft
            ? { ...m, bookingDraft: { ...m.bookingDraft, status: 'submitted' as const } }
            : m
        ),
        {
          id: `confirm-${Date.now()}`,
          role: 'assistant',
          text: CONFIRMATION_SUCCESS_MESSAGE,
          createdAt: new Date().toISOString(),
        },
      ]);
      setEditingMsgId(null);
      setEditDraft(null);
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : 'მოთხოვნის გაგზავნა ვერ მოხერხდა. სცადეთ კიდევ ერთხელ.'
      );
    } finally {
      setSubmittingMsgId(null);
    }
  };

  const activeEmojiCategory =
    MESSENGER_EMOJI_CATEGORIES[emojiCategoryIdx] || MESSENGER_EMOJI_CATEGORIES[0];

  return (
    <>
      {/* Compact Circular Floating Bottom-Right Launcher (Expands Left on Mouse & S-Pen Hover) */}
      {!isPopupVisible && (
        <button
          type="button"
          onClick={handleOpenChat}
          onPointerEnter={(e) => {
            if (e.pointerType !== 'touch') {
              setIsLauncherExpanded(true);
            }
          }}
          onPointerLeave={() => setIsLauncherExpanded(false)}
          onFocus={() => setIsLauncherExpanded(true)}
          onBlur={() => setIsLauncherExpanded(false)}
          aria-label="ეკოს კონსულტანტი"
          title="ეკოს კონსულტანტი"
          data-testid="public-ai-launcher-btn"
          className="group fixed bottom-[18px] right-[18px] z-[70] flex h-[54px] min-w-[54px] items-center justify-end rounded-full border border-[#DFC7BF]/55 bg-gradient-to-br from-[#9E2A4A] to-[#741A33] p-0 text-white shadow-[0_14px_34px_-8px_rgba(116,26,51,0.62)] transition-all duration-[280ms] ease-out hover:-translate-y-0.5 hover:shadow-[0_18px_40px_-8px_rgba(116,26,51,0.75)] active:scale-95 cursor-pointer"
        >
          <span
            className={`overflow-hidden whitespace-nowrap text-[13px] font-bold tracking-tight transition-[max-width,padding,opacity] duration-[280ms] ease-out ${
              isLauncherExpanded
                ? 'max-w-[180px] pl-4 pr-1 opacity-100'
                : 'max-w-0 pl-0 pr-0 opacity-0'
            }`}
          >
            ეკოს კონსულტანტი
          </span>

          <span className="relative flex h-[54px] w-[54px] shrink-0 items-center justify-center rounded-full">
            <EkoLogo variant="public" className="h-9 w-9 rounded-full shadow-xs" />
            <span
              aria-hidden="true"
              className="absolute left-1 top-1 flex h-[17px] w-[17px] items-center justify-center rounded-full bg-white/95 text-[10px] leading-none shadow-sm ring-1 ring-[#9E2A4A]/20"
            >
              ✨
            </span>
            <span
              aria-hidden="true"
              className="absolute right-1.5 top-1.5 h-2.5 w-2.5 rounded-full border-2 border-[#7C1D38] bg-emerald-400 shadow-xs"
            />
            {unreadByCustomer > 0 && (
              <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white shadow-md ring-2 ring-white tabular-nums">
                {unreadByCustomer > 9 ? '9+' : unreadByCustomer}
              </span>
            )}
          </span>
        </button>
      )}

      {/* Floating Messenger-Style Popup */}
      {isPopupVisible && (
        <section
          aria-label="ეკოს კონსულტანტი და ჩატი"
          className="fixed bottom-3 right-3 z-[70] flex h-[min(580px,calc(100vh-84px))] w-[min(395px,calc(100vw-24px))] flex-col overflow-hidden rounded-[20px] border border-[#E5DDD8] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#110E0D] text-[#1E1B1E] dark:text-[#F5EFEA] shadow-[0_20px_54px_-14px_rgba(30,27,30,0.42)] dark:shadow-[0_20px_54px_-14px_rgba(0,0,0,0.75)] sm:bottom-5 sm:right-5"
        >
          {/* Header */}
          <div className="shrink-0 bg-gradient-to-r from-[#9E2A4A] to-[#741A33] px-4 pt-3 pb-2.5 text-white">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <EkoLogo variant="public" className="h-9 w-9 shrink-0" />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h3 className="truncate text-sm font-bold leading-tight">
                      {activeTab === 'direct' ? '💬 ეკოსთან ჩატი' : '✨ ეკოს კონსულტანტი'}
                    </h3>
                    <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                  </div>
                  <p className="truncate text-[11px] text-rose-100/90">
                    {activeTab === 'direct'
                      ? 'პირდაპირი კავშირი ოსტატთან'
                      : isAdminTakeover
                        ? 'ეკო ჩართულია · AI დაპაუზებულია'
                        : 'ონლაინ კონსულტაცია და ჩაწერა'}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {activeTab === 'ai' && messages.length > 1 && (
                  <button
                    type="button"
                    onClick={handleResetChat}
                    title="ახალი დიალოგი"
                    className="rounded-lg p-1.5 text-rose-100 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsMinimized(true)}
                  title="ჩაკეცვა"
                  aria-label="ჩაკეცვა"
                  className="rounded-lg p-1.5 text-rose-100 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
                >
                  <Minus className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsOpen(false);
                    setIsMinimized(false);
                    setIsEmojiOpen(false);
                  }}
                  title="დახურვა"
                  aria-label="დახურვა"
                  className="rounded-lg p-1.5 text-rose-100 transition-colors hover:bg-white/15 hover:text-white cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Two Crisp Mode Tabs: AI Consultant vs Direct Chat with Eko */}
            <div className="mt-2.5 grid grid-cols-2 gap-1 rounded-xl bg-black/20 p-1">
              {publicAiConfig.enabled && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('ai');
                    setIsEmojiOpen(false);
                  }}
                  data-testid="public-widget-tab-ai"
                  className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11.5px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    activeTab === 'ai'
                      ? 'bg-white text-[#741A33] shadow-xs'
                      : 'text-rose-100 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">AI კონსულტანტი</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleSelectDirectTab}
                data-testid="public-widget-tab-direct"
                className={`flex items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-[11.5px] font-semibold transition-all cursor-pointer whitespace-nowrap ${
                  !publicAiConfig.enabled ? 'col-span-2' : ''
                } ${
                  activeTab === 'direct'
                    ? 'bg-white text-[#741A33] shadow-xs'
                    : 'text-rose-100 hover:bg-white/10 hover:text-white'
                }`}
              >
                <MessageCircle className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">ეკოსთან ჩატი</span>
                {unreadByCustomer > 0 ? (
                  <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white tabular-nums">
                    {unreadByCustomer > 9 ? '9+' : unreadByCustomer}
                  </span>
                ) : isAdminTakeover ? (
                  <span
                    className="h-2 w-2 rounded-full bg-emerald-400 shrink-0"
                    title="ეკო ჩართულია"
                  />
                ) : null}
              </button>
            </div>
          </div>

          {/* Messages Body */}
          {activeTab === 'ai' ? (
          <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
            {isAdminTakeover && (
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 px-3 py-2.5 text-xs text-emerald-900 dark:text-emerald-100 space-y-2">
                <div className="flex items-start gap-2">
                  <UserCheck className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400 mt-0.5" />
                  <p className="leading-snug">
                    <span className="font-bold">ეკო პირადად არის ჩართული დიალოგში</span> — AI
                    დროებით დაპაუზებულია, რომ ორმაგი პასუხი არ მიიღოთ.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSelectDirectTab}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-1.5 text-[11.5px] font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  <span>გადასვლა ეკოსთან ჩატში</span>
                </button>
              </div>
            )}
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              const draft = msg.bookingDraft;
              const isEditingThis = editingMsgId === msg.id && editDraft !== null;
              const isSubmittingThis = submittingMsgId === msg.id;

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed shadow-xs ${
                      isUser
                        ? 'rounded-br-md bg-[#9E2A4A] text-white'
                        : 'rounded-bl-md border border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] text-[#1E1B1E] dark:text-[#F5EFEA]'
                    }`}
                  >
                    <p className="whitespace-pre-line break-words">{msg.text}</p>
                    <p
                      className={`mt-1 text-right text-[10px] ${
                        isUser ? 'text-rose-100/80' : 'text-[#8C8086] dark:text-[#A89990]'
                      }`}
                    >
                      {formatShortTime(msg.createdAt)}
                    </p>
                  </div>

                  {/* Inline Booking Confirmation Card */}
                  {!isUser && draft && (
                    <div className="mt-2 w-full max-w-[95%] overflow-hidden rounded-2xl border border-[#DFC7BF] dark:border-[#3D302B] bg-white dark:bg-[#1B1614] shadow-sm">
                      <div className="flex items-center justify-between gap-2 border-b border-[#EFE9E5] dark:border-[#322A26] bg-[#FBF4F0] dark:bg-[#251F1C] px-3.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <ClipboardCheck className="h-4 w-4 text-[#9E2A4A] dark:text-[#F4B6C9]" />
                          <span className="text-xs font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
                            📋 შეკვეთის დადასტურება
                          </span>
                        </div>
                        {draft.status === 'submitted' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 dark:bg-emerald-950/60 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:text-emerald-200">
                            <CheckCircle2 className="h-3 w-3" />
                            გაგზავნილია
                          </span>
                        )}
                      </div>

                      {isEditingThis && editDraft ? (
                        <div className="space-y-2.5 p-3 text-xs">
                          <div>
                            <label className="mb-1 block font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                              სახელი *
                            </label>
                            <input
                              type="text"
                              value={editDraft.customerName}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, customerName: e.target.value })
                              }
                              className="w-full rounded-lg border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-2.5 py-1.5 text-xs text-[#1E1B1E] dark:text-[#F5EFEA] outline-none focus:border-[#9E2A4A] dark:focus:border-[#E598AC]"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                              ტელეფონი (5XX XX XX XX) *
                            </label>
                            <input
                              type="tel"
                              value={editDraft.customerPhone}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, customerPhone: e.target.value })
                              }
                              placeholder="599 12 34 56"
                              className="w-full rounded-lg border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-2.5 py-1.5 text-xs text-[#1E1B1E] dark:text-[#F5EFEA] outline-none focus:border-[#9E2A4A] dark:focus:border-[#E598AC]"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                              პროცედურა
                            </label>
                            <CustomSelect
                              variant="public"
                              size="xs"
                              ariaLabel="პროცედურა"
                              value={editDraft.serviceId || 'unknown'}
                              onChange={(val) => {
                                const found = services.find((s) => s.id === val);
                                setEditDraft({
                                  ...editDraft,
                                  serviceId: found ? found.id : '',
                                  serviceName: found ? found.name : 'ჯერ არ ვიცი',
                                  servicePrice: found ? found.price : 0,
                                });
                              }}
                              options={[
                                { value: 'unknown', label: 'ჯერ არ ვიცი' },
                                ...services.map((svc) => ({
                                  value: svc.id,
                                  label: siteSettings.showPricesOnPublicSite
                                    ? `${svc.name} (${svc.price} ₾)`
                                    : svc.name,
                                })),
                              ]}
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="mb-1 block font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                                უბანი
                              </label>
                              <input
                                type="text"
                                value={editDraft.district}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, district: e.target.value })
                                }
                                placeholder="მაგ: საბურთალო"
                                className="w-full rounded-lg border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-2.5 py-1.5 text-xs text-[#1E1B1E] dark:text-[#F5EFEA] outline-none focus:border-[#9E2A4A] dark:focus:border-[#E598AC]"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                                თარიღი
                              </label>
                              <TouchDatePicker
                                minDate={getLocalIsoDate(0)}
                                value={editDraft.date}
                                onChange={(nextDate) =>
                                  setEditDraft({ ...editDraft, date: nextDate })
                                }
                                compact
                                showQuickChips={false}
                                variant="public"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="mb-1 block font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                              მისამართი
                            </label>
                            <input
                              type="text"
                              value={editDraft.address}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, address: e.target.value })
                              }
                              placeholder="ქუჩა, კორპუსი / ბინა"
                              className="w-full rounded-lg border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-2.5 py-1.5 text-xs text-[#1E1B1E] dark:text-[#F5EFEA] outline-none focus:border-[#9E2A4A] dark:focus:border-[#E598AC]"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="mb-1 block font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                                დრო
                              </label>
                              <TouchTimePicker
                                value={editDraft.timeUnknown ? '' : editDraft.time}
                                isUnknown={editDraft.timeUnknown}
                                onClearUnknown={() =>
                                  setEditDraft({ ...editDraft, timeUnknown: false })
                                }
                                onChange={(nextTime) =>
                                  setEditDraft({
                                    ...editDraft,
                                    time: nextTime,
                                    timeUnknown: !nextTime,
                                  })
                                }
                                compact
                                variant="public"
                              />
                            </div>
                            <div className="flex items-end">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditDraft({
                                    ...editDraft,
                                    timeUnknown: !editDraft.timeUnknown,
                                    time: !editDraft.timeUnknown ? '' : editDraft.time,
                                  })
                                }
                                className={`w-full rounded-lg px-2 py-1.5 text-[11px] font-semibold cursor-pointer ${
                                  editDraft.timeUnknown
                                    ? 'bg-[#9E2A4A] text-white'
                                    : 'bg-[#F3ECE8] dark:bg-[#251F1C] text-[#574E52] dark:text-[#C2B3AA]'
                                }`}
                              >
                                დასაზუსტებელია
                              </button>
                            </div>
                          </div>
                          <div>
                            <label className="mb-1 block font-semibold text-[#574E52] dark:text-[#C2B3AA]">
                              შენიშვნა
                            </label>
                            <input
                              type="text"
                              value={editDraft.note}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, note: e.target.value })
                              }
                              placeholder="დამატებითი სურვილი..."
                              className="w-full rounded-lg border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-2.5 py-1.5 text-xs text-[#1E1B1E] dark:text-[#F5EFEA] outline-none focus:border-[#9E2A4A] dark:focus:border-[#E598AC]"
                            />
                          </div>

                          {editError && (
                            <p className="rounded-lg bg-rose-50 dark:bg-rose-950/50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 dark:text-rose-200">
                              {editError}
                            </p>
                          )}

                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => handleSaveEditDraft(msg.id)}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#1E1B1E] dark:bg-[#9E2A4A] px-3 py-2 text-xs font-semibold text-white hover:bg-[#342E34] dark:hover:bg-[#84203C] cursor-pointer"
                            >
                              <Check className="h-3.5 w-3.5" />
                              <span>შენახვა</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsgId(null);
                                setEditDraft(null);
                                setEditError(null);
                              }}
                              className="rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-3 py-2 text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA] hover:bg-[#F5F0ED] dark:hover:bg-[#322A26] cursor-pointer"
                            >
                              გაუქმება
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5 p-3.5 text-xs text-[#4A4146] dark:text-[#C2B3AA]">
                          <p>
                            <span className="font-semibold text-[#1E1B1E] dark:text-[#F5EFEA]">სახელი:</span>{' '}
                            {draft.customerName}
                          </p>
                          <p>
                            <span className="font-semibold text-[#1E1B1E] dark:text-[#F5EFEA]">ტელეფონი:</span>{' '}
                            <span className="font-semibold text-[#9E2A4A] dark:text-[#F4B6C9]">
                              {draft.customerPhone}
                            </span>
                          </p>
                          <p>
                            <span className="font-semibold text-[#1E1B1E] dark:text-[#F5EFEA]">პროცედურა:</span>{' '}
                            {draft.serviceName || 'ჯერ არ ვიცი'}
                            {siteSettings.showPricesOnPublicSite && draft.servicePrice > 0
                              ? ` (${draft.servicePrice} ₾)`
                              : ''}
                          </p>
                          <p>
                            <span className="font-semibold text-[#1E1B1E] dark:text-[#F5EFEA]">მისამართი:</span>{' '}
                            {[draft.city, draft.district, draft.address]
                              .filter(Boolean)
                              .join(', ') || 'დასაზუსტებელია'}
                          </p>
                          <p>
                            <span className="font-semibold text-[#1E1B1E] dark:text-[#F5EFEA]">თარიღი / დრო:</span>{' '}
                            {draft.date || 'დასაზუსტებელია'} ·{' '}
                            {draft.timeUnknown || !draft.time ? 'დრო დასაზუსტებელია' : draft.time}
                          </p>
                          {draft.note && (
                            <p>
                              <span className="font-semibold text-[#1E1B1E] dark:text-[#F5EFEA]">შენიშვნა:</span>{' '}
                              {draft.note}
                            </p>
                          )}

                          {draft.status === 'pending' && (
                            <div className="mt-3 flex flex-wrap gap-2 border-t border-[#EFE9E5] dark:border-[#322A26] pt-2.5">
                              <button
                                type="button"
                                disabled={isSubmittingThis}
                                onClick={() => void handleConfirmDraft(msg.id, draft)}
                                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#9E2A4A] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#84203C] disabled:opacity-60 cursor-pointer"
                              >
                                {isSubmittingThis ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Check className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {isSubmittingThis
                                    ? 'იგზავნება...'
                                    : '✓ დადასტურება და გაგზავნა'}
                                </span>
                              </button>
                              <button
                                type="button"
                                disabled={isSubmittingThis}
                                onClick={() => handleStartEditDraft(msg.id, draft)}
                                className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#D9CFC9] dark:border-[#3D332E] bg-[#FAF8F6] dark:bg-[#251F1C] px-3 py-2 text-xs font-semibold text-[#1E1B1E] dark:text-[#F5EFEA] transition-colors hover:border-[#9E2A4A] dark:hover:border-[#E598AC] hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9] disabled:opacity-60 cursor-pointer"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>✏️ ჩასწორება</span>
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Quick-start chips before user has sent any message */}
            {messages.length === 1 && !isLoading && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {quickChips.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => void handleSend(chip)}
                    className="rounded-xl border border-[#DFC7BF] dark:border-[#4A3631] bg-white dark:bg-[#1B1614] px-3 py-1.5 text-xs font-medium text-[#7C1D38] dark:text-[#F4B6C9] transition-colors hover:bg-[#FBF1EE] dark:hover:bg-[#251F1C] cursor-pointer"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

            {isLoading && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md border border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] px-3.5 py-2.5 text-xs text-[#6B6166] dark:text-[#C2B3AA] shadow-xs">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9E2A4A] dark:text-[#F4B6C9]" />
                  <span>კონსულტანტი წერს...</span>
                </div>
              </div>
            )}

            {errorText && (
              <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-200 space-y-2">
                <div>{errorText}</div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {lastFailedAiRequest && !isLoading && errorDiagnostic?.status !== 402 && (
                    <button
                      type="button"
                      onClick={() => void handleRetryLastAiMessage()}
                      data-testid="public-ai-retry-btn"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#9E2A4A] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#84203C] transition-colors cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3 shrink-0" />
                      <span>ხელახლა ცდა</span>
                    </button>
                  )}
                  {(errorDiagnostic?.status === 402 ||
                    errorDiagnostic?.status === 401 ||
                    errorDiagnostic?.status === 403 ||
                    errorDiagnostic?.status === 503) && (
                    <button
                      type="button"
                      onClick={handleSelectDirectTab}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
                    >
                      <MessageCircle className="h-3 w-3 shrink-0" />
                      <span>მიწერეთ ეკოს პირდაპირ</span>
                    </button>
                  )}
                </div>
                {isAdmin && errorDiagnostic && (
                  <div className="rounded-lg bg-rose-100/80 dark:bg-rose-900/50 px-2 py-1 font-mono text-[10px] leading-snug text-rose-900 dark:text-rose-100 break-words">
                    დიაგნოსტიკა: {formatAdminDiagnosticLine(errorDiagnostic)}
                  </div>
                )}
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>
          ) : (
            /* Direct 1-on-1 Chat Tab with Eko */
            <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
              {!firebaseUser ? (
                <div className="flex h-full flex-col items-center justify-center text-center px-4 py-6 space-y-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F9EDE9] dark:bg-[#3A202B] text-[#9E2A4A] dark:text-[#F4B6C9]">
                    <MessageCircle className="h-6 w-6" />
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
                      პირადი ჩატი ეკოსთან
                    </p>
                    <p className="text-xs leading-relaxed text-[#6B6166] dark:text-[#C2B3AA]">
                      ეკოსთან პირდაპირ მისაწერად და მიმოწერის ისტორიის შესანახად, შედით თქვენს
                      ანგარიშში.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenAuthModal?.()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#9E2A4A] px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-[#84203C] transition-colors cursor-pointer"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    <span>შესვლა / რეგისტრაცია</span>
                  </button>
                </div>
              ) : (
                <>
                  {directThread && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] px-3 py-2 text-[11px] text-[#574E52] dark:text-[#C2B3AA]">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        {directThread.mode === 'admin' ? (
                          <>
                            <UserCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                            <span>ეკო პირადად გპასუხობთ (AI დაპაუზებულია)</span>
                          </>
                        ) : (
                          <>
                            <Bot className="h-3.5 w-3.5 text-[#9E2A4A] dark:text-[#F4B6C9] shrink-0" />
                            <span>AI კონსულტანტიც აქტიურია</span>
                          </>
                        )}
                      </span>
                    </div>
                  )}

                  {directMessages.length === 0 ? (
                    <div className="rounded-2xl border border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] p-4 text-center space-y-1.5">
                      <p className="text-xs font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
                        მიწერეთ ეკოს პირდაპირ 💬
                      </p>
                      <p className="text-[11.5px] leading-relaxed text-[#6B6166] dark:text-[#C2B3AA]">
                        თქვენი შეტყობინება მაშინვე გამოჩნდება ეკოს ადმინ-პანელში და პასუხს აქვე
                        მიიღებთ.
                      </p>
                    </div>
                  ) : (
                    directMessages.map((msg) => {
                      const isMine = msg.senderRole === 'customer';
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                        >
                          {!isMine && (
                            <span className="mb-0.5 px-1 text-[10px] font-semibold text-[#7C1D38] dark:text-[#F4B6C9]">
                              {msg.senderName || 'ეკოNail'}
                            </span>
                          )}
                          <div
                            className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed shadow-xs ${
                              isMine
                                ? 'rounded-br-md bg-[#9E2A4A] text-white'
                                : 'rounded-bl-md border border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] text-[#1E1B1E] dark:text-[#F5EFEA]'
                            }`}
                          >
                            {msg.attachments && msg.attachments.length > 0 && (
                              <div className="mb-1.5 space-y-1.5">
                                {msg.attachments.map((att) =>
                                  att.kind === 'image' && att.dataUrl ? (
                                    <img
                                      key={att.id}
                                      src={att.dataUrl}
                                      alt={att.name || 'ფოტო'}
                                      className="max-h-48 w-full rounded-xl object-cover"
                                    />
                                  ) : (
                                    <div
                                      key={att.id}
                                      className="rounded-lg bg-black/10 dark:bg-white/10 px-2 py-1 text-[11px] font-medium truncate"
                                    >
                                      📎 {att.name || 'ფაილი'}
                                    </div>
                                  )
                                )}
                              </div>
                            )}
                            {msg.text && (
                              <p className="whitespace-pre-line break-words">{msg.text}</p>
                            )}
                            <p
                              className={`mt-1 text-right text-[10px] ${
                                isMine ? 'text-rose-100/80' : 'text-[#8C8086] dark:text-[#A89990]'
                              }`}
                            >
                              {formatShortTime(msg.createdAt)}
                            </p>
                          </div>
                        </div>
                      );
                    })
                  )}

                  {directError && (
                    <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/50 px-3 py-2 text-xs font-medium text-rose-700 dark:text-rose-200">
                      {directError}
                    </div>
                  )}

                  <div ref={directScrollEndRef} />
                </>
              )}
            </div>
          )}

          {/* Composer Footer with Emoji Picker */}
          {(activeTab === 'ai' || Boolean(firebaseUser)) && (
          <div className="relative shrink-0 border-t border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] px-3 py-2.5">
            {isEmojiOpen && (
              <div
                ref={emojiPopoverRef}
                className="absolute bottom-full left-3 right-3 z-[9999] mb-2 rounded-2xl border border-[#DCD2CA] dark:border-[#3D3430] bg-[#FFFFFF] dark:bg-[#1E1A18] p-2.5 shadow-2xl"
              >
                <div className="mb-2 flex items-center gap-1 border-b border-[#EFE9E5] dark:border-[#2C2420] pb-1.5">
                  {MESSENGER_EMOJI_CATEGORIES.map((cat, idx) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setEmojiCategoryIdx(idx)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                        emojiCategoryIdx === idx
                          ? 'bg-[#9E2A4A] text-white'
                          : 'text-[#574E52] dark:text-[#C2B3AA] hover:bg-[#F5F0ED] dark:hover:bg-[#251F1C]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-8 gap-1">
                  {activeEmojiCategory.emojis.map((emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => handleInsertEmoji(emoji)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-base transition-colors hover:bg-[#F5F0ED] dark:hover:bg-[#251F1C] cursor-pointer"
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="flex items-center gap-2"
            >
              <button
                type="button"
                onClick={() => setIsEmojiOpen((v) => !v)}
                aria-label="ემოჯების არჩევა"
                title="ემოჯები"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors cursor-pointer ${
                  isEmojiOpen
                    ? 'border-[#9E2A4A] bg-[#FBF1EE] dark:bg-[#3A202B] text-[#9E2A4A] dark:text-[#F4B6C9]'
                    : 'border-[#E5DDD8] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#251F1C] text-[#6B6166] dark:text-[#C2B3AA] hover:border-[#9E2A4A]/40 dark:hover:border-[#E598AC]/50 hover:text-[#9E2A4A] dark:hover:text-[#F4B6C9]'
                }`}
              >
                <Smile className="h-4 w-4" />
              </button>

              <input
                ref={inputRef}
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder={
                  activeTab === 'direct' || isAdminTakeover
                    ? 'მიწერეთ ეკოს...'
                    : 'დაწერეთ შეკითხვა...'
                }
                disabled={activeTab === 'direct' ? directSending : isLoading}
                className="min-w-0 flex-1 rounded-xl border border-[#E5DDD8] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#251F1C] px-3 py-2 text-xs text-[#1E1B1E] dark:text-[#F5EFEA] outline-none placeholder:text-[#94888E] dark:placeholder:text-[#8E7F78] focus:border-[#9E2A4A] dark:focus:border-[#E598AC] focus:bg-white dark:focus:bg-[#1B1614] sm:text-sm"
              />

              <button
                type="submit"
                disabled={(activeTab === 'direct' ? directSending : isLoading) || !inputValue.trim()}
                aria-label="გაგზავნა"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#9E2A4A] text-white transition-colors hover:bg-[#84203C] disabled:opacity-45 cursor-pointer"
              >
                {activeTab === 'direct' && directSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </button>
            </form>
          </div>
          )}
        </section>
      )}
    </>
  );
};
