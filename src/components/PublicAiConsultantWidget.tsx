import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  Minus,
  Pencil,
  RotateCcw,
  Send,
  Smile,
  X,
} from 'lucide-react';
import {
  CustomerProfile,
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
  PublicAiConsultantError,
  PublicAiDiagnosticInfo,
  formatAdminDiagnosticLine,
  sendPublicAiConsultantMessage,
} from '../services/publicAiConsultant';
import { EkoLogo } from './EkoLogo';
import { TouchDatePicker, TouchTimePicker } from './TouchDateTimePickers';

export interface PublicAiConsultantWidgetProps {
  publicAiConfig: PublicAiConfig;
  siteSettings: PublicSiteSettings;
  services: PublicServiceCatalogItem[];
  posts: PublicPost[];
  customerProfile: CustomerProfile | null;
  customerDisplayName?: string;
  geminiModel?: string;
  isAdmin?: boolean;
  onConfirmAiBooking: (draft: PublicAiBookingDraft) => Promise<void>;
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
  services,
  posts,
  customerProfile,
  customerDisplayName,
  geminiModel,
  isAdmin = false,
  onConfirmAiBooking,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [isLauncherExpanded, setIsLauncherExpanded] = useState(false);
  const [messages, setMessages] = useState<PublicAiMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [errorDiagnostic, setErrorDiagnostic] = useState<PublicAiDiagnosticInfo | null>(null);
  const [isEmojiOpen, setIsEmojiOpen] = useState(false);
  const [emojiCategoryIdx, setEmojiCategoryIdx] = useState(0);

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
  const inputRef = useRef<HTMLInputElement | null>(null);
  const emojiPopoverRef = useRef<HTMLDivElement | null>(null);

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

  // Immediately collapse popup & popovers if admin disables Public AI in real time
  useEffect(() => {
    if (!publicAiConfig.enabled) {
      setIsOpen(false);
      setIsMinimized(false);
      setIsEmojiOpen(false);
    }
  }, [publicAiConfig.enabled]);

  const isPopupVisible = isOpen && !isMinimized;

  useEffect(() => {
    if (isPopupVisible) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isPopupVisible, messages, isLoading]);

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

  if (!publicAiConfig.enabled) {
    return null;
  }

  const handleOpenChat = () => {
    setIsLauncherExpanded(false);
    setIsOpen(true);
    setIsMinimized(false);
    window.setTimeout(() => inputRef.current?.focus(), 80);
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
    setInputValue('');
  };

  const handleSend = async (overrideText?: string) => {
    const clean = (overrideText ?? inputValue).trim();
    if (!clean || isLoading) return;

    setErrorText(null);
    setErrorDiagnostic(null);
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

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setIsLoading(true);

    try {
      const response = await sendPublicAiConsultantMessage({
        message: clean,
        history: messages,
        services,
        posts,
        siteSettings,
        publicAiConfig,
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
      console.error('[PublicAiConsultantWidget] AI request failed:', err);
      if (err instanceof PublicAiConsultantError) {
        setErrorText(err.message);
        setErrorDiagnostic(err.diagnostic);
      } else {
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
          </span>
        </button>
      )}

      {/* Floating Messenger-Style Popup */}
      {isPopupVisible && (
        <section
          aria-label="ეკოს კონსულტანტი"
          className="fixed bottom-3 right-3 z-[70] flex h-[min(570px,calc(100vh-84px))] w-[min(390px,calc(100vw-24px))] flex-col overflow-hidden rounded-[20px] border border-[#E5DDD8] bg-[#FAF8F6] text-[#1E1B1E] shadow-[0_20px_54px_-14px_rgba(30,27,30,0.42)] sm:bottom-5 sm:right-5"
        >
          {/* Header */}
          <div className="flex shrink-0 items-center justify-between gap-2 bg-gradient-to-r from-[#9E2A4A] to-[#741A33] px-4 py-3 text-white">
            <div className="flex min-w-0 items-center gap-2.5">
              <EkoLogo variant="public" className="h-9 w-9 shrink-0" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h3 className="truncate text-sm font-bold leading-tight">
                    ✨ ეკოს კონსულტანტი
                  </h3>
                  <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-400" />
                </div>
                <p className="truncate text-[11px] text-rose-100/90">
                  ონლაინ კონსულტაცია და ჩაწერა
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {messages.length > 1 && (
                <button
                  type="button"
                  onClick={handleResetChat}
                  title="ახალი დიალოგი"
                  className="rounded-lg p-1.5 text-rose-100 transition-colors hover:bg-white/15 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsMinimized(true)}
                title="ჩაკეცვა"
                aria-label="ჩაკეცვა"
                className="rounded-lg p-1.5 text-rose-100 transition-colors hover:bg-white/15 hover:text-white"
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
                className="rounded-lg p-1.5 text-rose-100 transition-colors hover:bg-white/15 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Messages Body */}
          <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5">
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
                        : 'rounded-bl-md border border-[#EAE3DF] bg-white text-[#1E1B1E]'
                    }`}
                  >
                    <p className="whitespace-pre-line break-words">{msg.text}</p>
                    <p
                      className={`mt-1 text-right text-[10px] ${
                        isUser ? 'text-rose-100/80' : 'text-[#8C8086]'
                      }`}
                    >
                      {formatShortTime(msg.createdAt)}
                    </p>
                  </div>

                  {/* Inline Booking Confirmation Card */}
                  {!isUser && draft && (
                    <div className="mt-2 w-full max-w-[95%] overflow-hidden rounded-2xl border border-[#DFC7BF] bg-white shadow-sm">
                      <div className="flex items-center justify-between gap-2 border-b border-[#EFE9E5] bg-[#FBF4F0] px-3.5 py-2.5">
                        <div className="flex items-center gap-1.5">
                          <ClipboardCheck className="h-4 w-4 text-[#9E2A4A]" />
                          <span className="text-xs font-bold text-[#1E1B1E]">
                            📋 შეკვეთის დადასტურება
                          </span>
                        </div>
                        {draft.status === 'submitted' && (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                            <CheckCircle2 className="h-3 w-3" />
                            გაგზავნილია
                          </span>
                        )}
                      </div>

                      {isEditingThis && editDraft ? (
                        <div className="space-y-2.5 p-3 text-xs">
                          <div>
                            <label className="mb-1 block font-semibold text-[#574E52]">
                              სახელი *
                            </label>
                            <input
                              type="text"
                              value={editDraft.customerName}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, customerName: e.target.value })
                              }
                              className="w-full rounded-lg border border-[#DED5D0] px-2.5 py-1.5 text-xs outline-none focus:border-[#9E2A4A]"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-semibold text-[#574E52]">
                              ტელეფონი (5XX XX XX XX) *
                            </label>
                            <input
                              type="tel"
                              value={editDraft.customerPhone}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, customerPhone: e.target.value })
                              }
                              placeholder="599 12 34 56"
                              className="w-full rounded-lg border border-[#DED5D0] px-2.5 py-1.5 text-xs outline-none focus:border-[#9E2A4A]"
                            />
                          </div>
                          <div>
                            <label className="mb-1 block font-semibold text-[#574E52]">
                              პროცედურა
                            </label>
                            <select
                              value={editDraft.serviceId || 'unknown'}
                              onChange={(e) => {
                                const val = e.target.value;
                                const found = services.find((s) => s.id === val);
                                setEditDraft({
                                  ...editDraft,
                                  serviceId: found ? found.id : '',
                                  serviceName: found ? found.name : 'ჯერ არ ვიცი',
                                  servicePrice: found ? found.price : 0,
                                });
                              }}
                              className="w-full rounded-lg border border-[#DED5D0] bg-white px-2.5 py-1.5 text-xs outline-none focus:border-[#9E2A4A]"
                            >
                              <option value="unknown">ჯერ არ ვიცი</option>
                              {services.map((svc) => (
                                <option key={svc.id} value={svc.id}>
                                  {siteSettings.showPricesOnPublicSite
                                    ? `${svc.name} (${svc.price} ₾)`
                                    : svc.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="mb-1 block font-semibold text-[#574E52]">
                                უბანი
                              </label>
                              <input
                                type="text"
                                value={editDraft.district}
                                onChange={(e) =>
                                  setEditDraft({ ...editDraft, district: e.target.value })
                                }
                                placeholder="მაგ: საბურთალო"
                                className="w-full rounded-lg border border-[#DED5D0] px-2.5 py-1.5 text-xs outline-none focus:border-[#9E2A4A]"
                              />
                            </div>
                            <div>
                              <label className="mb-1 block font-semibold text-[#574E52]">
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
                            <label className="mb-1 block font-semibold text-[#574E52]">
                              მისამართი
                            </label>
                            <input
                              type="text"
                              value={editDraft.address}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, address: e.target.value })
                              }
                              placeholder="ქუჩა, კორპუსი / ბინა"
                              className="w-full rounded-lg border border-[#DED5D0] px-2.5 py-1.5 text-xs outline-none focus:border-[#9E2A4A]"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="mb-1 block font-semibold text-[#574E52]">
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
                                className={`w-full rounded-lg px-2 py-1.5 text-[11px] font-semibold ${
                                  editDraft.timeUnknown
                                    ? 'bg-[#9E2A4A] text-white'
                                    : 'bg-[#F3ECE8] text-[#574E52]'
                                }`}
                              >
                                დასაზუსტებელია
                              </button>
                            </div>
                          </div>
                          <div>
                            <label className="mb-1 block font-semibold text-[#574E52]">
                              შენიშვნა
                            </label>
                            <input
                              type="text"
                              value={editDraft.note}
                              onChange={(e) =>
                                setEditDraft({ ...editDraft, note: e.target.value })
                              }
                              placeholder="დამატებითი სურვილი..."
                              className="w-full rounded-lg border border-[#DED5D0] px-2.5 py-1.5 text-xs outline-none focus:border-[#9E2A4A]"
                            />
                          </div>

                          {editError && (
                            <p className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700">
                              {editError}
                            </p>
                          )}

                          <div className="flex items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => handleSaveEditDraft(msg.id)}
                              className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl bg-[#1E1B1E] px-3 py-2 text-xs font-semibold text-white hover:bg-[#342E34]"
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
                              className="rounded-xl border border-[#DED5D0] px-3 py-2 text-xs font-semibold text-[#574E52] hover:bg-[#F5F0ED]"
                            >
                              გაუქმება
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-1.5 p-3.5 text-xs text-[#4A4146]">
                          <p>
                            <span className="font-semibold text-[#1E1B1E]">სახელი:</span>{' '}
                            {draft.customerName}
                          </p>
                          <p>
                            <span className="font-semibold text-[#1E1B1E]">ტელეფონი:</span>{' '}
                            <span className="font-semibold text-[#9E2A4A]">
                              {draft.customerPhone}
                            </span>
                          </p>
                          <p>
                            <span className="font-semibold text-[#1E1B1E]">პროცედურა:</span>{' '}
                            {draft.serviceName || 'ჯერ არ ვიცი'}
                            {siteSettings.showPricesOnPublicSite && draft.servicePrice > 0
                              ? ` (${draft.servicePrice} ₾)`
                              : ''}
                          </p>
                          <p>
                            <span className="font-semibold text-[#1E1B1E]">მისამართი:</span>{' '}
                            {[draft.city, draft.district, draft.address]
                              .filter(Boolean)
                              .join(', ') || 'დასაზუსტებელია'}
                          </p>
                          <p>
                            <span className="font-semibold text-[#1E1B1E]">თარიღი / დრო:</span>{' '}
                            {draft.date || 'დასაზუსტებელია'} ·{' '}
                            {draft.timeUnknown || !draft.time ? 'დრო დასაზუსტებელია' : draft.time}
                          </p>
                          {draft.note && (
                            <p>
                              <span className="font-semibold text-[#1E1B1E]">შენიშვნა:</span>{' '}
                              {draft.note}
                            </p>
                          )}

                          {draft.status === 'pending' && (
                            <div className="mt-3 flex flex-wrap gap-2 border-t border-[#EFE9E5] pt-2.5">
                              <button
                                type="button"
                                disabled={isSubmittingThis}
                                onClick={() => void handleConfirmDraft(msg.id, draft)}
                                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#9E2A4A] px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#84203C] disabled:opacity-60"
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
                                className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#D9CFC9] bg-[#FAF8F6] px-3 py-2 text-xs font-semibold text-[#1E1B1E] transition-colors hover:border-[#9E2A4A] hover:text-[#9E2A4A] disabled:opacity-60"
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
                    className="rounded-xl border border-[#DFC7BF] bg-white px-3 py-1.5 text-xs font-medium text-[#7C1D38] transition-colors hover:bg-[#FBF1EE]"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

            {isLoading && (
              <div className="flex items-start">
                <div className="inline-flex items-center gap-2 rounded-2xl rounded-bl-md border border-[#EAE3DF] bg-white px-3.5 py-2.5 text-xs text-[#6B6166] shadow-xs">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#9E2A4A]" />
                  <span>კონსულტანტი წერს...</span>
                </div>
              </div>
            )}

            {errorText && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 space-y-1">
                <div>{errorText}</div>
                {isAdmin && errorDiagnostic && (
                  <div className="rounded-lg bg-rose-100/80 px-2 py-1 font-mono text-[10px] leading-snug text-rose-900 break-words">
                    დიაგნოსტიკა: {formatAdminDiagnosticLine(errorDiagnostic)}
                  </div>
                )}
              </div>
            )}

            <div ref={scrollEndRef} />
          </div>

          {/* Composer Footer with Emoji Picker */}
          <div className="relative shrink-0 border-t border-[#EAE3DF] bg-white px-3 py-2.5">
            {isEmojiOpen && (
              <div
                ref={emojiPopoverRef}
                className="absolute bottom-full left-3 right-3 mb-2 rounded-2xl border border-[#E5DDD8] bg-white p-2.5 shadow-xl"
              >
                <div className="mb-2 flex items-center gap-1 border-b border-[#EFE9E5] pb-1.5">
                  {MESSENGER_EMOJI_CATEGORIES.map((cat, idx) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setEmojiCategoryIdx(idx)}
                      className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
                        emojiCategoryIdx === idx
                          ? 'bg-[#9E2A4A] text-white'
                          : 'text-[#574E52] hover:bg-[#F5F0ED]'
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
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-base transition-colors hover:bg-[#F5F0ED]"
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
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                  isEmojiOpen
                    ? 'border-[#9E2A4A] bg-[#FBF1EE] text-[#9E2A4A]'
                    : 'border-[#E5DDD8] bg-[#FAF8F6] text-[#6B6166] hover:border-[#9E2A4A]/40 hover:text-[#9E2A4A]'
                }`}
              >
                <Smile className="h-4 w-4" />
              </button>

              <input
                ref={inputRef}
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder="დაწერეთ შეკითხვა..."
                disabled={isLoading}
                className="min-w-0 flex-1 rounded-xl border border-[#E5DDD8] bg-[#FAF8F6] px-3 py-2 text-xs text-[#1E1B1E] outline-none placeholder:text-[#94888E] focus:border-[#9E2A4A] focus:bg-white sm:text-sm"
              />

              <button
                type="submit"
                disabled={isLoading || !inputValue.trim()}
                aria-label="გაგზავნა"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#9E2A4A] text-white transition-colors hover:bg-[#84203C] disabled:opacity-45"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </div>
        </section>
      )}
    </>
  );
};
