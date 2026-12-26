import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BarChart3,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileText,
  Loader2,
  MapPin,
  Maximize2,
  MessageCircle,
  Mic,
  MicOff,
  Minimize2,
  Minus,
  Paperclip,
  Pencil,
  RotateCcw,
  Send,
  Settings,
  Smile,
  Sparkles,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import {
  AiCmsDraft,
  AssistantAction,
  AssistantMessage,
  ChatAttachment,
  DirectChatMessage,
  DirectChatThread,
  PublicPortfolioCategory,
} from '../types';
import { ka } from '../locales/ka';
import {
  isVoiceRecognitionSupported,
  startGeorgianVoiceRecognition,
} from '../utils/voiceRecognition';
import {
  PORTFOLIO_CATEGORIES,
  extractFirstImageUrlFromText,
  getPortfolioCategoryLabel,
} from '../utils/cmsUtils';
import { CustomSelect } from './CustomSelect';
import {
  MESSENGER_EMOJI_CATEGORIES,
  formatFileSizeKa,
  insertEmojiAtCursor,
  processChatAttachmentFiles,
} from '../utils/chatAttachments';
import {
  markDirectChatReadCloud,
  sendDirectChatMessageCloud,
  subscribeAdminDirectChats,
  subscribeDirectChatMessages,
} from '../services/directChats';
import {
  AI_TTS_SETTINGS_EVENT,
  AI_TTS_STORAGE_KEY,
  AzureTtsPlayer,
  createAzureTtsPlayer,
  loadAiTtsEnabled,
  loadAiTtsSpeed,
  loadAiTtsVoice,
  saveAiTtsEnabled,
} from '../services/azureTts';

type MessengerTab = 'ai' | 'customers';

export interface DirectChatOpenTarget {
  customerUid: string;
  customerName: string;
  customerEmail?: string;
  customerPhone?: string;
  nonce: number;
}

export interface AssistantLiveStatus {
  isListening: boolean;
  isLoading: boolean;
  isSpeaking: boolean;
  hasUnreadReply: boolean;
  quickVoiceListening: boolean;
  quickVoiceTranscript: string;
}

export interface FloatingMessengerHandle {
  startQuickVoice: () => void;
  cancelQuickVoice: () => void;
  unlockTts: () => void;
}

export interface FloatingMessengerProps {
  open: boolean;
  minimized?: boolean;
  onMinimizedChange?: (minimized: boolean) => void;
  hideLauncher?: boolean;
  hasActiveWorkspaceModal?: boolean;
  onOpenChange: (open: boolean) => void;
  messages: AssistantMessage[];
  isLoading: boolean;
  error: string | null;
  prefillPrompt?: { text: string; nonce: number } | null;
  openDirectChatTarget?: DirectChatOpenTarget | null;
  onlineCustomerUids?: Set<string>;
  onUnreadCustomersCountChange?: (totalUnread: number, byUid: Record<string, number>) => void;
  onSendMessage: (text: string, attachments?: ChatAttachment[]) => Promise<void>;
  onRetryLastMessage?: () => Promise<void> | void;
  onClearChat: () => void;
  onExecuteAction: (action: AssistantAction) => void;
  onApproveCmsDraft?: (messageId: string, draft: AiCmsDraft) => Promise<void>;
  onCancelCmsDraft?: (messageId: string) => void;
  currentUserUid?: string | null;
  currentUserName?: string;
  isAdminAuthorized?: boolean;
  canUseAdminChat?: boolean;
  canUseAiAssistant?: boolean;
  adminChatOnline?: boolean;
  onToggleAdminChatOnline?: () => void;
  ttsApiBaseUrl?: string;
  ttsApiKey?: string;
  onStatusChange?: (status: AssistantLiveStatus) => void;
  onQuickVoiceError?: (message: string) => void;
}

function getActionIcon(type: AssistantAction['type']) {
  switch (type) {
    case 'open_new_booking':
    case 'open_booking':
      return <CalendarPlus className="w-3.5 h-3.5 shrink-0" />;
    case 'open_edit_booking':
      return <Pencil className="w-3.5 h-3.5 shrink-0" />;
    case 'open_schedule':
      return <Calendar className="w-3.5 h-3.5 shrink-0" />;
    case 'open_bookings':
      return <ClipboardList className="w-3.5 h-3.5 shrink-0" />;
    case 'open_clients':
      return <Users className="w-3.5 h-3.5 shrink-0" />;
    case 'open_districts':
      return <MapPin className="w-3.5 h-3.5 shrink-0" />;
    case 'open_stats':
      return <BarChart3 className="w-3.5 h-3.5 shrink-0" />;
    case 'open_settings':
      return <Settings className="w-3.5 h-3.5 shrink-0" />;
    case 'shift_appointment':
      return <Clock className="w-3.5 h-3.5 shrink-0" />;
    case 'open_whatsapp':
      return <MessageCircle className="w-3.5 h-3.5 shrink-0" />;
    case 'complete_appointment':
      return <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
    case 'cancel_appointment':
      return <XCircle className="w-3.5 h-3.5 shrink-0" />;
  }
}

function formatShortTime(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('ka-GE', { hour: '2-digit', minute: '2-digit' });
}

export const FloatingMessenger = forwardRef<FloatingMessengerHandle, FloatingMessengerProps>(
  (
    {
      open,
      minimized,
      onMinimizedChange,
      hideLauncher = false,
      hasActiveWorkspaceModal = false,
      onOpenChange,
      messages,
      isLoading,
      error,
      prefillPrompt,
      openDirectChatTarget = null,
      onlineCustomerUids,
      onUnreadCustomersCountChange,
      onSendMessage,
      onRetryLastMessage,
      onClearChat,
      onExecuteAction,
      onApproveCmsDraft,
      onCancelCmsDraft,
      currentUserUid = null,
      currentUserName = 'ეკოNail',
      isAdminAuthorized = false,
      canUseAdminChat = true,
      canUseAiAssistant = true,
      adminChatOnline = true,
      onToggleAdminChatOnline,
      ttsApiBaseUrl,
      ttsApiKey,
      onStatusChange,
      onQuickVoiceError,
    },
    ref
  ) => {
  const [activeTab, setActiveTab] = useState<MessengerTab>(() =>
    canUseAiAssistant ? 'ai' : 'customers'
  );
  const effectiveTab: MessengerTab =
    activeTab === 'ai' && !canUseAiAssistant
      ? 'customers'
      : activeTab === 'customers' && !canUseAdminChat
        ? 'ai'
        : activeTab;
  const [internalMinimized, setInternalMinimized] = useState(false);
  const isMinimized = typeof minimized === 'boolean' ? minimized : internalMinimized;
  const setMinimized = useCallback(
    (next: boolean) => {
      if (typeof minimized !== 'boolean') {
        setInternalMinimized(next);
      }
      onMinimizedChange?.(next);
    },
    [minimized, onMinimizedChange]
  );

  const [isExpanded, setIsExpanded] = useState(false);

  // Online Georgian Azure TTS state (persisted in localStorage, default ON)
  const [ttsEnabled, setTtsEnabled] = useState<boolean>(() => loadAiTtsEnabled());
  const [isTtsSpeaking, setIsTtsSpeaking] = useState(false);
  const [hasUnreadAiReply, setHasUnreadAiReply] = useState(false);

  // Long-press quick voice command state (works while minimized — auto-sends directly without opening chat)
  const [quickVoiceListening, setQuickVoiceListening] = useState(false);
  const [quickVoiceTranscript, setQuickVoiceTranscript] = useState('');

  const [inputValue, setInputValue] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [isEmojiOpen, setIsEmojiOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  // CMS draft editing state
  const [editingDraftMsgId, setEditingDraftMsgId] = useState<string | null>(null);
  const [draftEditTitle, setDraftEditTitle] = useState('');
  const [draftEditBody, setDraftEditBody] = useState('');
  const [draftEditCategory, setDraftEditCategory] = useState<PublicPortfolioCategory>('gel_polish');
  const [approvingMsgId, setApprovingMsgId] = useState<string | null>(null);

  // Customer direct chats state (Firestore `direct_chats`)
  const [directThreads, setDirectThreads] = useState<DirectChatThread[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [draftThreadMeta, setDraftThreadMeta] = useState<DirectChatThread | null>(null);
  const [directMessages, setDirectMessages] = useState<DirectChatMessage[]>([]);
  const [sendingDirect, setSendingDirect] = useState(false);

  const recognitionHandleRef = useRef<{ stop: () => void } | null>(null);
  const quickVoiceHandleRef = useRef<{ stop: () => void } | null>(null);
  const quickVoiceLatestRef = useRef('');
  const quickVoiceCancelledRef = useRef(false);
  const quickVoiceSentRef = useRef(false);
  const desktopLongPressTimerRef = useRef<number | null>(null);
  const desktopLongPressTriggeredRef = useRef(false);
  const ttsPlayerRef = useRef<AzureTtsPlayer | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const directScrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const emojiPopoverRef = useRef<HTMLDivElement | null>(null);
  const emojiToggleBtnRef = useRef<HTMLButtonElement | null>(null);

  const voiceSupported = isVoiceRecognitionSupported();
  const isPopupVisible = open && !isMinimized;

  const ttsEnabledRef = useRef(ttsEnabled);
  ttsEnabledRef.current = ttsEnabled;
  const ttsApiBaseUrlRef = useRef(ttsApiBaseUrl);
  ttsApiBaseUrlRef.current = ttsApiBaseUrl;
  const ttsApiKeyRef = useRef(ttsApiKey);
  ttsApiKeyRef.current = ttsApiKey;
  const isPopupVisibleRef = useRef(isPopupVisible);
  isPopupVisibleRef.current = isPopupVisible;
  const effectiveTabRef = useRef(effectiveTab);
  effectiveTabRef.current = effectiveTab;
  const onSendMessageRef = useRef(onSendMessage);
  onSendMessageRef.current = onSendMessage;
  const onQuickVoiceErrorRef = useRef(onQuickVoiceError);
  onQuickVoiceErrorRef.current = onQuickVoiceError;
  const isLoadingRef = useRef(isLoading);
  isLoadingRef.current = isLoading;
  const canUseAiAssistantRef = useRef(canUseAiAssistant);
  canUseAiAssistantRef.current = canUseAiAssistant;

  // Initialize single online Azure TTS player (never uses window.speechSynthesis)
  useEffect(() => {
    const player = createAzureTtsPlayer((speaking) => {
      setIsTtsSpeaking(speaking);
    });
    ttsPlayerRef.current = player;
    return () => {
      player.stop();
      ttsPlayerRef.current = null;
    };
  }, []);

  // Track latest seen assistant message ID so existing history is not re-spoken on mount
  const lastSeenAssistantMsgIdRef = useRef<string | null>(
    (() => {
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i].role === 'assistant') return messages[i].id;
      }
      return null;
    })()
  );

  // Sync live TTS toggle changes made in Settings or another tab
  useEffect(() => {
    const syncTtsEnabled = () => {
      const next = loadAiTtsEnabled();
      setTtsEnabled(next);
      if (!next) {
        ttsPlayerRef.current?.stop();
      }
    };
    const handleStorage = (e: StorageEvent) => {
      if (!e.key || e.key === AI_TTS_STORAGE_KEY) {
        syncTtsEnabled();
      }
    };
    window.addEventListener(AI_TTS_SETTINGS_EVENT, syncTtsEnabled);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(AI_TTS_SETTINGS_EVENT, syncTtsEnabled);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  // Speak new AI assistant replies online using saved voice & speed & flag unread dot if minimized
  useEffect(() => {
    if (messages.length === 0) {
      lastSeenAssistantMsgIdRef.current = null;
      return;
    }
    const latest = messages[messages.length - 1];
    if (!latest || latest.role !== 'assistant') return;
    if (latest.id === lastSeenAssistantMsgIdRef.current) return;

    lastSeenAssistantMsgIdRef.current = latest.id;

    if (!isPopupVisibleRef.current || effectiveTabRef.current !== 'ai') {
      setHasUnreadAiReply(true);
    }

    if (ttsEnabledRef.current && latest.text.trim()) {
      void ttsPlayerRef.current?.speak({
        text: latest.text,
        voice: loadAiTtsVoice(),
        speed: loadAiTtsSpeed(),
        apiBaseUrl: ttsApiBaseUrlRef.current,
        apiKey: ttsApiKeyRef.current,
      });
    }
  }, [messages]);

  // Clear unread AI reply indicator once user views AI tab
  useEffect(() => {
    if (isPopupVisible && effectiveTab === 'ai' && hasUnreadAiReply) {
      setHasUnreadAiReply(false);
    }
  }, [isPopupVisible, effectiveTab, hasUnreadAiReply]);

  const handleToggleTts = () => {
    const next = !ttsEnabled;
    setTtsEnabled(next);
    saveAiTtsEnabled(next);
    if (!next) {
      ttsPlayerRef.current?.stop();
    } else {
      ttsPlayerRef.current?.unlock();
    }
  };

  // Report live AI assistant status up to TopBar AI icon
  useEffect(() => {
    onStatusChange?.({
      isListening: isListening || quickVoiceListening,
      isLoading,
      isSpeaking: isTtsSpeaking,
      hasUnreadReply: hasUnreadAiReply,
      quickVoiceListening,
      quickVoiceTranscript,
    });
  }, [
    onStatusChange,
    isListening,
    quickVoiceListening,
    quickVoiceTranscript,
    isLoading,
    isTtsSpeaking,
    hasUnreadAiReply,
  ]);

  const cancelQuickVoice = useCallback(() => {
    quickVoiceCancelledRef.current = true;
    quickVoiceLatestRef.current = '';
    quickVoiceHandleRef.current?.stop();
    quickVoiceHandleRef.current = null;
    setQuickVoiceListening(false);
    setQuickVoiceTranscript('');
  }, []);

  const startQuickVoice = useCallback(() => {
    if (!canUseAiAssistantRef.current || isLoadingRef.current) return;

    // If already listening in quick-voice mode, stop so onEnd sends current transcript
    if (quickVoiceHandleRef.current) {
      quickVoiceHandleRef.current.stop();
      return;
    }

    // Stop any in-chat recognition or active TTS playback first, and unlock mobile audio
    if (recognitionHandleRef.current) {
      recognitionHandleRef.current.stop();
      recognitionHandleRef.current = null;
      setIsListening(false);
    }
    ttsPlayerRef.current?.stop();
    if (ttsEnabledRef.current) {
      ttsPlayerRef.current?.unlock();
    }

    quickVoiceLatestRef.current = '';
    quickVoiceCancelledRef.current = false;
    quickVoiceSentRef.current = false;
    setQuickVoiceTranscript('');

    const handle = startGeorgianVoiceRecognition({
      onStart: () => {
        setQuickVoiceListening(true);
      },
      onTranscript: (transcript) => {
        if (quickVoiceCancelledRef.current) return;
        quickVoiceLatestRef.current = transcript.trim();
        setQuickVoiceTranscript(transcript.trim());
      },
      onEnd: () => {
        setQuickVoiceListening(false);
        quickVoiceHandleRef.current = null;
        const finalSpoken = quickVoiceLatestRef.current.trim();
        setQuickVoiceTranscript('');
        if (!quickVoiceCancelledRef.current && !quickVoiceSentRef.current && finalSpoken) {
          quickVoiceSentRef.current = true;
          quickVoiceLatestRef.current = '';
          // Auto-send directly to AI assistant without opening chat or putting text in editor
          void onSendMessageRef.current(finalSpoken);
        }
      },
      onError: (msg) => {
        quickVoiceCancelledRef.current = true;
        quickVoiceLatestRef.current = '';
        setQuickVoiceListening(false);
        setQuickVoiceTranscript('');
        quickVoiceHandleRef.current = null;
        onQuickVoiceErrorRef.current?.(msg);
      },
    });

    if (handle) {
      quickVoiceHandleRef.current = handle;
      setQuickVoiceListening(true);
    }
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      startQuickVoice,
      cancelQuickVoice,
      unlockTts: () => {
        if (ttsEnabledRef.current) {
          ttsPlayerRef.current?.unlock();
        }
      },
    }),
    [startQuickVoice, cancelQuickVoice]
  );

  const activeThread = useMemo(() => {
    if (!activeThreadId) return null;
    const found = directThreads.find((t) => t.id === activeThreadId);
    if (found) return found;
    if (draftThreadMeta && draftThreadMeta.id === activeThreadId) return draftThreadMeta;
    return null;
  }, [directThreads, activeThreadId, draftThreadMeta]);

  const totalUnreadCustomers = useMemo(
    () => directThreads.reduce((sum, t) => sum + (t.unreadByAdmin || 0), 0),
    [directThreads]
  );

  // Report unread customer counts up to App/ClientsDirectoryView/TopBar
  useEffect(() => {
    if (!onUnreadCustomersCountChange) return;
    const byUid: Record<string, number> = {};
    for (const t of directThreads) {
      if (t.unreadByAdmin > 0) {
        byUid[t.customerUid] = t.unreadByAdmin;
      }
    }
    onUnreadCustomersCountChange(totalUnreadCustomers, byUid);
  }, [directThreads, totalUnreadCustomers, onUnreadCustomersCountChange]);

  // Un-minimize only when `open` transitions from false -> true
  const prevOpenRef = useRef(open);
  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setMinimized(false);
    }
    prevOpenRef.current = open;
  }, [open, setMinimized]);

  // Keep activeTab aligned with live admin permissions
  useEffect(() => {
    if (activeTab === 'ai' && !canUseAiAssistant && canUseAdminChat) {
      setActiveTab('customers');
    } else if (activeTab === 'customers' && !canUseAdminChat && canUseAiAssistant) {
      setActiveTab('ai');
    }
  }, [activeTab, canUseAiAssistant, canUseAdminChat]);

  useEffect(() => {
    if (prefillPrompt?.text && canUseAiAssistant) {
      setActiveTab('ai');
      setMinimized(false);
      setInputValue(prefillPrompt.text);
      window.setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [prefillPrompt, canUseAiAssistant, setMinimized]);

  // Jump directly into a specific customer's thread when triggered from ClientsDirectoryView
  useEffect(() => {
    if (!canUseAdminChat || !openDirectChatTarget?.customerUid) return;
    setActiveTab('customers');
    setMinimized(false);
    setActiveThreadId(openDirectChatTarget.customerUid);
    const nowIso = new Date().toISOString();
    setDraftThreadMeta({
      id: openDirectChatTarget.customerUid,
      customerUid: openDirectChatTarget.customerUid,
      customerName: openDirectChatTarget.customerName || 'მომხმარებელი',
      customerEmail: openDirectChatTarget.customerEmail || '',
      customerPhone: openDirectChatTarget.customerPhone || '',
      lastMessageText: '',
      lastMessageSenderRole: 'admin',
      lastMessageAt: '',
      unreadByAdmin: 0,
      unreadByCustomer: 0,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
    window.setTimeout(() => inputRef.current?.focus(), 80);
  }, [canUseAdminChat, openDirectChatTarget?.nonce, openDirectChatTarget?.customerUid]);

  // Subscribe to Firestore direct_chats threads for authorized admins with chat permission
  useEffect(() => {
    if (!isAdminAuthorized || !currentUserUid || !canUseAdminChat) {
      setDirectThreads([]);
      return;
    }
    const unsub = subscribeAdminDirectChats(
      (threads) => setDirectThreads(threads),
      () => {
        // Keep silent if offline or uninitialized
      }
    );
    return () => unsub();
  }, [isAdminAuthorized, currentUserUid, canUseAdminChat]);

  // Subscribe to selected thread's messages
  useEffect(() => {
    if (!activeThreadId || !isAdminAuthorized || !currentUserUid || !canUseAdminChat) {
      setDirectMessages([]);
      return;
    }
    const unsub = subscribeDirectChatMessages(
      activeThreadId,
      (msgs) => setDirectMessages(msgs),
      () => {
        // Ignore transient offline errors
      }
    );
    return () => unsub();
  }, [activeThreadId, isAdminAuthorized, currentUserUid, canUseAdminChat]);

  // Reset admin unread counter when opening a thread with unread messages
  useEffect(() => {
    if (
      isPopupVisible &&
      activeTab === 'customers' &&
      activeThread &&
      activeThread.unreadByAdmin > 0
    ) {
      void markDirectChatReadCloud(activeThread.id, 'admin').catch(() => {});
    }
  }, [isPopupVisible, activeTab, activeThread]);

  // Scroll to bottom on new messages or when expanding from minimized
  useEffect(() => {
    if (isPopupVisible && effectiveTab === 'ai') {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isPopupVisible, effectiveTab, messages, isLoading]);

  useEffect(() => {
    if (isPopupVisible && effectiveTab === 'customers' && activeThreadId) {
      directScrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [isPopupVisible, effectiveTab, activeThreadId, directMessages]);

  // Stop voice recognition when hidden
  useEffect(() => {
    if (!isPopupVisible && isListening) {
      recognitionHandleRef.current?.stop();
      recognitionHandleRef.current = null;
      setIsListening(false);
    }
  }, [isPopupVisible, isListening]);

  // Close emoji popover on outside click (ignore clicks on the toggle button itself)
  useEffect(() => {
    if (!isEmojiOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        emojiPopoverRef.current?.contains(target) ||
        emojiToggleBtnRef.current?.contains(target)
      ) {
        return;
      }
      setIsEmojiOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isEmojiOpen]);

  // Escape minimizes popup (preserving chat & TTS) unless workspace modal is open
  useEffect(() => {
    if (!isPopupVisible) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isEmojiOpen) {
          setIsEmojiOpen(false);
          return;
        }
        if (!hasActiveWorkspaceModal) {
          setMinimized(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPopupVisible, isEmojiOpen, hasActiveWorkspaceModal, setMinimized]);

  useEffect(() => {
    return () => {
      recognitionHandleRef.current?.stop();
      quickVoiceHandleRef.current?.stop();
      if (desktopLongPressTimerRef.current !== null) {
        window.clearTimeout(desktopLongPressTimerRef.current);
      }
    };
  }, []);

  const addFilesToAttachments = async (files: FileList | File[]) => {
    if (!files || files.length === 0) return;
    setLocalError(null);
    const { attachments: nextItems, errors } = await processChatAttachmentFiles(
      files,
      attachments.length
    );
    if (nextItems.length > 0) {
      setAttachments((prev) => [...prev, ...nextItems]);
    }
    if (errors.length > 0) {
      setLocalError(errors[0]);
    }
  };

  const handleFileInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      await addFilesToAttachments(files);
    }
    e.target.value = '';
  };

  const handleRemoveAttachment = (attId: string) => {
    setAttachments((prev) => prev.filter((item) => item.id !== attId));
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement | HTMLElement>) => {
    const items = e.clipboardData?.items;
    if (!items || items.length === 0) return;
    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const item = items[i];
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }
    if (imageFiles.length > 0) {
      e.preventDefault();
      void addFilesToAttachments(imageFiles);
    }
  };

  const handleDragOver = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDragOver) setIsDragOver(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.currentTarget === e.target) {
      setIsDragOver(false);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      void addFilesToAttachments(files);
    }
  };

  const handleInsertEmoji = (emoji: string) => {
    const el = inputRef.current;
    const { nextValue, nextCursor } = insertEmojiAtCursor(
      inputValue,
      emoji,
      el?.selectionStart ?? null,
      el?.selectionEnd ?? null
    );
    setInputValue(nextValue);
    window.setTimeout(() => {
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    }, 0);
  };

  const handleToggleVoice = () => {
    if (isListening) {
      recognitionHandleRef.current?.stop();
      recognitionHandleRef.current = null;
      setIsListening(false);
      return;
    }

    // Stop any playing TTS before activating microphone so it does not pick up its own voice
    ttsPlayerRef.current?.stop();
    setLocalError(null);
    const handle = startGeorgianVoiceRecognition({
      onStart: () => setIsListening(true),
      onTranscript: (transcript) => {
        setInputValue(transcript);
      },
      onEnd: () => {
        setIsListening(false);
        recognitionHandleRef.current = null;
        inputRef.current?.focus();
      },
      onError: (msg) => {
        setLocalError(msg);
        setIsListening(false);
        recognitionHandleRef.current = null;
      },
    });
    recognitionHandleRef.current = handle;
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = inputValue.trim();

    if (effectiveTab === 'customers') {
      if (!activeThread || !currentUserUid || sendingDirect) return;
      if (!trimmed && attachments.length === 0) return;
      if (isListening) {
        recognitionHandleRef.current?.stop();
        setIsListening(false);
      }
      setLocalError(null);
      setIsEmojiOpen(false);
      const pendingAtts = [...attachments];
      setInputValue('');
      setAttachments([]);
      setSendingDirect(true);
      try {
        await sendDirectChatMessageCloud({
          chatId: activeThread.id,
          customerName: activeThread.customerName,
          customerEmail: activeThread.customerEmail,
          customerPhone: activeThread.customerPhone,
          senderUid: currentUserUid,
          senderName: currentUserName,
          senderRole: 'admin',
          text: trimmed,
          attachments: pendingAtts,
        });
      } catch (err) {
        setLocalError(
          err instanceof Error ? err.message : 'შეტყობინების გაგზავნა ვერ მოხერხდა.'
        );
      } finally {
        setSendingDirect(false);
      }
      return;
    }

    // AI Assistant tab
    const pastedUrl =
      attachments.every((a) => a.kind !== 'image') ? extractFirstImageUrlFromText(trimmed) : '';
    const outgoingAttachments: ChatAttachment[] = [...attachments];
    if (pastedUrl) {
      outgoingAttachments.push({
        id: `att-url-${Date.now()}`,
        name: 'ბმულის ფოტო',
        mimeType: 'image/jpeg',
        sizeBytes: 0,
        kind: 'image',
        dataUrl: pastedUrl,
      });
    }

    if ((!trimmed && outgoingAttachments.length === 0) || isLoading) return;
    if (isListening) {
      recognitionHandleRef.current?.stop();
      setIsListening(false);
    }
    // Stop previous TTS audio and unlock mobile audio context before sending a new prompt
    ttsPlayerRef.current?.stop();
    if (ttsEnabledRef.current) {
      ttsPlayerRef.current?.unlock();
    }

    setLocalError(null);
    setIsEmojiOpen(false);
    setInputValue('');
    setAttachments([]);

    const fallbackText =
      outgoingAttachments.some((a) => a.kind === 'image')
        ? 'მომიმზადე მონახაზი ამ ფოტოსთვის (ნამუშევარი ან სიახლე საიტისთვის)'
        : 'გააანალიზე მიმაგრებული ფაილი და ამოიღე საჭირო ინფორმაცია';

    await onSendMessage(trimmed || fallbackText, outgoingAttachments);
  };

  const startEditingDraft = (msgId: string, draft: AiCmsDraft) => {
    setEditingDraftMsgId(msgId);
    setDraftEditTitle(draft.title);
    setDraftEditBody(draft.kind === 'portfolio' ? draft.description : draft.body);
    setDraftEditCategory(draft.kind === 'portfolio' ? draft.category : 'gel_polish');
  };

  const confirmDraft = async (msgId: string, draft: AiCmsDraft) => {
    if (!onApproveCmsDraft) return;
    setApprovingMsgId(msgId);
    try {
      let finalDraft: AiCmsDraft = draft;
      if (editingDraftMsgId === msgId) {
        if (draft.kind === 'portfolio') {
          finalDraft = {
            ...draft,
            title: draftEditTitle.trim() || draft.title,
            description: draftEditBody.trim() || draft.description,
            category: draftEditCategory,
          };
        } else {
          finalDraft = {
            ...draft,
            title: draftEditTitle.trim() || draft.title,
            body: draftEditBody.trim() || draft.body,
          };
        }
      }
      await onApproveCmsDraft(msgId, finalDraft);
      setEditingDraftMsgId(null);
    } finally {
      setApprovingMsgId(null);
    }
  };

  if (!canUseAiAssistant && !canUseAdminChat) {
    return null;
  }

  const showComposer = effectiveTab === 'ai' || Boolean(activeThread);
  const isBusy = effectiveTab === 'ai' ? isLoading : sendingDirect;

  const clearDesktopLongPress = () => {
    if (desktopLongPressTimerRef.current !== null) {
      window.clearTimeout(desktopLongPressTimerRef.current);
      desktopLongPressTimerRef.current = null;
    }
  };

  const handleDesktopLauncherPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!canUseAiAssistant) return;
    desktopLongPressTriggeredRef.current = false;
    clearDesktopLongPress();
    desktopLongPressTimerRef.current = window.setTimeout(() => {
      desktopLongPressTimerRef.current = null;
      desktopLongPressTriggeredRef.current = true;
      try {
        navigator.vibrate?.(35);
      } catch {
        // ignore
      }
      startQuickVoice();
    }, 450);
  };

  const handleDesktopLauncherClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (desktopLongPressTriggeredRef.current) {
      e.preventDefault();
      e.stopPropagation();
      desktopLongPressTriggeredRef.current = false;
      return;
    }
    setMinimized(false);
    onOpenChange(true);
  };

  return (
    <>
      {/* Desktop md+ Quick-Voice Listening Indicator (when minimized & triggered via long press) */}
      {quickVoiceListening && !isPopupVisible && !hideLauncher && (
        <div
          data-testid="desktop-quick-voice-bar"
          className="hidden md:flex fixed right-[20px] bottom-[max(84px,calc(64px+env(safe-area-inset-bottom)))] z-[85] max-w-[340px] items-center gap-2 rounded-2xl border border-rose-500/40 bg-surface-card/95 backdrop-blur-md px-3 py-2 shadow-lg"
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-500 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
          </span>
          <div className="min-w-0 flex-1">
            <span className="text-xs font-bold text-rose-600 dark:text-rose-400">გისმენთ…</span>
            {quickVoiceTranscript && (
              <p className="text-xs text-on-surface truncate mt-0.5">{quickVoiceTranscript}</p>
            )}
          </div>
          <button
            type="button"
            onClick={cancelQuickVoice}
            aria-label="გაუქმება"
            title="გაუქმება"
            className="w-6 h-6 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-variant transition-colors shrink-0 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Sleek Bottom-Right Floating Messenger Launcher (Desktop md+ web ONLY — mobile/APK uses TopBar AI icon exclusively) */}
      {!isPopupVisible && !hideLauncher && (
        <button
          type="button"
          onPointerDown={handleDesktopLauncherPointerDown}
          onPointerUp={clearDesktopLongPress}
          onPointerCancel={clearDesktopLongPress}
          onPointerLeave={clearDesktopLongPress}
          onContextMenu={(e) => e.preventDefault()}
          onClick={handleDesktopLauncherClick}
          aria-label={canUseAiAssistant ? ka.assistant.launcherAria : 'ეკოსთან ჩატი'}
          title={
            canUseAiAssistant
              ? `${ka.assistant.title} • ხანგრძლივი დაჭერა: ხმოვანი ბრძანება`
              : 'ეკოსთან ჩატი'
          }
          data-testid="floating-messenger-launcher"
          className={`hidden md:flex fixed right-[20px] bottom-[max(20px,env(safe-area-inset-bottom))] z-[70] h-13 px-4 rounded-full shadow-[0_10px_28px_rgba(158,82,66,0.42)] border items-center gap-2 hover:brightness-105 hover:scale-[1.03] active:scale-95 transition-all cursor-pointer select-none touch-manipulation ${
            quickVoiceListening || isListening
              ? 'bg-rose-500 text-white border-rose-300 animate-pulse'
              : 'bg-primary-deep text-on-primary-deep border-white/20'
          }`}
        >
          <span className="relative flex items-center justify-center">
            {quickVoiceListening || isListening ? (
              <Mic className="w-5 h-5 shrink-0" />
            ) : isTtsSpeaking ? (
              <span
                className="flex items-end gap-[2.5px] h-4 w-5 justify-center"
                aria-hidden="true"
              >
                <span className="w-[3px] h-2 rounded-full bg-white animate-pulse" />
                <span
                  className="w-[3px] h-4 rounded-full bg-white animate-pulse"
                  style={{ animationDelay: '150ms' }}
                />
                <span
                  className="w-[3px] h-2.5 rounded-full bg-white animate-pulse"
                  style={{ animationDelay: '300ms' }}
                />
              </span>
            ) : isLoading ? (
              <Loader2 className="w-5 h-5 shrink-0 animate-spin" />
            ) : canUseAiAssistant ? (
              <Sparkles className="w-5 h-5 shrink-0" />
            ) : (
              <MessageCircle className="w-5 h-5 shrink-0" />
            )}
            {hasUnreadAiReply && (
              <span className="absolute -top-1.5 -right-1.5 flex h-3 w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-300 opacity-75" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-amber-300 ring-2 ring-primary-deep" />
              </span>
            )}
            {!hasUnreadAiReply && totalUnreadCustomers > 0 && (
              <span className="absolute -top-2 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center ring-2 ring-primary-deep bg-emerald-500 text-white">
                {totalUnreadCustomers}
              </span>
            )}
          </span>
          <span className="text-xs sm:text-[13px] font-bold tracking-tight whitespace-nowrap">
            {quickVoiceListening || isListening
              ? 'გისმენთ…'
              : isTtsSpeaking
                ? 'ხმოვანი პასუხი'
                : isLoading
                  ? 'ფიქრობს...'
                  : canUseAiAssistant
                    ? 'AI ჩატი'
                    : 'ეკოსთან ჩატი'}
          </span>
        </button>
      )}

      {/* Facebook Messenger Web–style Floating Chat Card (NEVER pushes or squeezes main workspace) */}
      {isPopupVisible && (
        <section
          role="dialog"
          aria-modal="false"
          aria-label={ka.assistant.title}
          data-testid="floating-messenger-popup"
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onPaste={handlePaste}
          className={`fixed right-[12px] sm:right-[20px] bottom-[max(12px,env(safe-area-inset-bottom))] sm:bottom-[max(20px,env(safe-area-inset-bottom))] z-[80] flex flex-col overflow-hidden rounded-[18px] border border-outline/90 bg-surface-card shadow-[0_16px_48px_rgba(0,0,0,0.35)] transition-[width,height] duration-200 max-h-[90dvh] ${
            isExpanded
              ? 'w-[min(560px,calc(100vw-24px))] h-[min(740px,calc(100dvh-48px))]'
              : 'w-[min(390px,calc(100vw-24px))] h-[min(560px,calc(100dvh-96px))]'
          }`}
        >
          {/* Drag & Drop Visual Overlay */}
          {isDragOver && (
            <div className="pointer-events-none absolute inset-0 z-40 bg-primary-deep/90 text-white flex flex-col items-center justify-center gap-2 p-6 text-center backdrop-blur-[2px]">
              <Paperclip className="w-8 h-8" />
              <p className="text-sm font-bold">ჩააგდე ფოტო ან ფაილი აქ</p>
              <p className="text-xs opacity-90">ფოტოები (JPG/PNG/WebP), .txt, .csv, .pdf</p>
            </div>
          )}

          {/* Messenger Header */}
          <header className="shrink-0 bg-surface-variant/80 border-b border-outline px-2.5 sm:px-3.5 pt-2.5 sm:pt-3 pb-2.5 space-y-2.5">
            <div className="flex items-center justify-between gap-1.5 sm:gap-2 min-w-0">
              <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                <div className="relative w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-primary-deep text-on-primary-deep flex items-center justify-center shrink-0 shadow-xs">
                  {effectiveTab === 'ai' ? (
                    <Sparkles className="w-4 h-4" />
                  ) : (
                    <MessageCircle className="w-4 h-4" />
                  )}
                  <span
                    className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-surface-card ${
                      effectiveTab === 'customers' && !adminChatOnline
                        ? 'bg-stone-400'
                        : 'bg-emerald-500'
                    }`}
                  />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[13px] sm:text-[13.5px] font-bold text-on-surface truncate leading-tight">
                    {effectiveTab === 'ai'
                      ? ka.assistant.title
                      : activeThread
                        ? activeThread.customerName
                        : 'ეკოსთან ჩატი'}
                  </h2>
                  <p className="text-[10.5px] sm:text-[11px] text-on-surface-variant truncate leading-tight mt-0.5">
                    {effectiveTab === 'ai'
                      ? isTtsSpeaking
                        ? 'ხმოვანი პასუხი უკრავს...'
                        : ka.assistant.subtitle
                      : activeThread
                        ? activeThread.customerPhone || activeThread.customerEmail || 'პირდაპირი მიმოწერა'
                        : 'მომხმარებლების შეტყობინებები'}
                  </p>
                </div>
              </div>

              {/* Header Window Controls */}
              <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                {canUseAdminChat && onToggleAdminChatOnline && effectiveTab === 'customers' && (
                  <button
                    type="button"
                    onClick={onToggleAdminChatOnline}
                    title={
                      adminChatOnline
                        ? 'ეკოსთან ჩატი: ონლაინ — დააჭირეთ ოფლაინზე გადასასვლელად'
                        : 'ეკოსთან ჩატი: ოფლაინ — დააჭირეთ ონლაინზე გადასასვლელად'
                    }
                    className={`h-7 px-2 rounded-full border text-[10.5px] font-bold inline-flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                      adminChatOnline
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                        : 'bg-surface-card text-on-surface-variant border-outline'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        adminChatOnline ? 'bg-emerald-500' : 'bg-rose-400'
                      }`}
                    />
                    <span>{adminChatOnline ? 'ონლაინ' : 'ოფლაინ'}</span>
                  </button>
                )}
                {effectiveTab === 'ai' && canUseAiAssistant && (
                  <button
                    type="button"
                    onClick={handleToggleTts}
                    data-testid="ai-tts-toggle-btn"
                    aria-pressed={ttsEnabled}
                    title={
                      ttsEnabled
                        ? 'ხმოვანი პასუხი ჩართულია — დააჭირეთ გამორთვისთვის'
                        : 'ხმოვანი პასუხი გამორთულია — დააჭირეთ ჩართვისთვის'
                    }
                    aria-label={
                      ttsEnabled ? 'ხმოვანი პასუხის გამორთვა' : 'ხმოვანი პასუხის ჩართვა'
                    }
                    className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                      ttsEnabled
                        ? isTtsSpeaking
                          ? 'bg-primary-deep/15 text-primary-deep ring-1 ring-primary-deep/35'
                          : 'text-primary-deep hover:bg-surface-card'
                        : 'text-on-surface-variant/70 hover:text-on-surface hover:bg-surface-card'
                    }`}
                  >
                    {ttsEnabled ? (
                      <Volume2 className={`w-3.5 h-3.5 ${isTtsSpeaking ? 'animate-pulse' : ''}`} />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5" />
                    )}
                  </button>
                )}
                {effectiveTab === 'ai' && messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      ttsPlayerRef.current?.stop();
                      setHasUnreadAiReply(false);
                      onClearChat();
                    }}
                    title={ka.assistant.clearChat}
                    aria-label={ka.assistant.clearChat}
                    className="w-7 h-7 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-card transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setIsEmojiOpen(false);
                    setMinimized(true);
                  }}
                  title="ჩაკეცვა"
                  aria-label="ჩაკეცვა"
                  data-testid="floating-messenger-minimize-btn"
                  className="flex w-7 h-7 rounded-lg items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-card transition-colors cursor-pointer"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsExpanded((v) => !v)}
                  title={isExpanded ? 'კომპაქტური ზომა' : 'გადიდება'}
                  aria-label={isExpanded ? 'კომპაქტური ზომა' : 'გადიდება'}
                  className="hidden sm:flex w-7 h-7 rounded-lg items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-card transition-colors cursor-pointer"
                >
                  {isExpanded ? (
                    <Minimize2 className="w-3.5 h-3.5" />
                  ) : (
                    <Maximize2 className="w-3.5 h-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    ttsPlayerRef.current?.stop();
                    setHasUnreadAiReply(false);
                    setMinimized(false);
                    setIsEmojiOpen(false);
                    onOpenChange(false);
                  }}
                  title={ka.common.close}
                  aria-label={ka.common.close}
                  className="w-7 h-7 rounded-lg flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-card transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Compact Top Switcher: Shown only when BOTH AI and Customer Chat are enabled */}
            {canUseAiAssistant && canUseAdminChat && (
              <div
                role="tablist"
                aria-label="ჩატის არხები"
                className="grid grid-cols-2 gap-1 w-full min-w-0 p-1 rounded-xl bg-surface/80 border border-outline/70"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveTab === 'ai'}
                  onClick={() => setActiveTab('ai')}
                  className={`min-w-0 w-full h-8 px-1.5 sm:px-2.5 rounded-lg text-[11px] sm:text-[11.5px] font-bold flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer overflow-hidden ${
                    effectiveTab === 'ai'
                      ? 'bg-primary-deep text-on-primary-deep shadow-xs'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-card/70'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">AI ასისტენტი</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={effectiveTab === 'customers'}
                  onClick={() => setActiveTab('customers')}
                  className={`min-w-0 w-full h-8 px-1.5 sm:px-2.5 rounded-lg text-[11px] sm:text-[11.5px] font-bold flex items-center justify-center gap-1 sm:gap-1.5 transition-all cursor-pointer overflow-hidden ${
                    effectiveTab === 'customers'
                      ? 'bg-primary-deep text-on-primary-deep shadow-xs'
                      : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-card/70'
                  }`}
                >
                  <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">მომხმარებლები</span>
                  {totalUnreadCustomers > 0 && (
                    <span
                      className={`shrink-0 min-w-[16px] h-[16px] px-1 rounded-full text-[9.5px] font-bold inline-flex items-center justify-center tabular-nums ${
                        effectiveTab === 'customers'
                          ? 'bg-white/25 text-white'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      {totalUnreadCustomers}
                    </span>
                  )}
                </button>
              </div>
            )}
          </header>

          {/* TAB 1: AI ASSISTANT CONVERSATION */}
          {effectiveTab === 'ai' ? (
            <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-3.5 py-3.5 space-y-3 bg-surface/50">
              {messages.length === 0 && (
                <div className="space-y-2.5 min-w-0">
                  <div className="min-w-0 max-w-full p-3 rounded-2xl rounded-tl-sm bg-surface-card border border-outline text-xs leading-relaxed text-on-surface shadow-xs break-words [overflow-wrap:anywhere]">
                    {ka.assistant.welcomeGreeting}
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {ka.assistant.starterPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={isLoading}
                        onClick={() => {
                          ttsPlayerRef.current?.stop();
                          if (ttsEnabledRef.current) {
                            ttsPlayerRef.current?.unlock();
                          }
                          void onSendMessage(prompt);
                        }}
                        className="text-left px-3 py-2 rounded-xl border border-outline bg-surface-card hover:border-primary/60 hover:bg-primary-container/50 text-xs font-medium text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                const draft = msg.cmsDraft;
                const isEditingThisDraft = editingDraftMsgId === msg.id;
                const msgAttachments = msg.attachments || [];
                const imageUrls =
                  msgAttachments.filter((a) => a.kind === 'image' && a.dataUrl).length > 0
                    ? msgAttachments
                        .filter((a) => a.kind === 'image' && a.dataUrl)
                        .map((a) => ({ id: a.id, url: a.dataUrl!, name: a.name }))
                    : msg.imagePreviewUrl
                      ? [{ id: `${msg.id}-img`, url: msg.imagePreviewUrl, name: 'ფოტო' }]
                      : [];
                const fileAtts = msgAttachments.filter((a) => a.kind === 'file');

                return (
                  <div
                    key={msg.id}
                    className={`min-w-0 w-full flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    {imageUrls.length > 0 && (
                      <div className="mb-1.5 flex flex-wrap justify-end gap-1.5 max-w-[86%]">
                        {imageUrls.map((img) => (
                          <img
                            key={img.id}
                            src={img.url}
                            alt={img.name}
                            className="max-h-36 max-w-[180px] rounded-2xl border border-outline object-cover"
                          />
                        ))}
                      </div>
                    )}

                    {fileAtts.length > 0 && (
                      <div className="mb-1.5 flex flex-wrap justify-end gap-1.5 max-w-[86%]">
                        {fileAtts.map((f) => (
                          <span
                            key={f.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-surface-card border border-outline text-[11px] font-medium text-on-surface"
                          >
                            <FileText className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                            <span className="truncate max-w-[150px]">{f.name}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    <div
                      className={`min-w-0 max-w-[88%] px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
                        isUser
                          ? 'rounded-2xl rounded-tr-sm bg-primary-deep text-on-primary-deep font-medium'
                          : 'rounded-2xl rounded-tl-sm bg-surface-card border border-outline text-on-surface shadow-xs'
                      }`}
                    >
                      {msg.text}
                    </div>

                    {/* Inline CMS Draft Preview Card */}
                    {!isUser && draft && (
                      <div className="mt-2 min-w-0 w-full max-w-[95%] rounded-2xl border-2 border-primary/40 bg-surface-card p-3 shadow-sm space-y-2 break-words [overflow-wrap:anywhere]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-primary-deep">
                            {draft.kind === 'portfolio'
                              ? 'გალერეის მონახაზი'
                              : 'პოსტის მონახაზი'}
                          </span>
                          <span className="text-[10px] font-semibold text-on-surface-variant">
                            {draft.status === 'published'
                              ? '✓ გამოქვეყნებულია'
                              : draft.status === 'cancelled'
                                ? 'გაუქმებულია'
                                : 'გადახედვა'}
                          </span>
                        </div>

                        {draft.imageUrl && (
                          <img
                            src={draft.imageUrl}
                            alt={draft.title}
                            className="max-h-36 w-full rounded-xl object-cover"
                          />
                        )}

                        {isEditingThisDraft ? (
                          <div className="space-y-2">
                            <input
                              type="text"
                              value={draftEditTitle}
                              onChange={(e) => setDraftEditTitle(e.target.value)}
                              className="w-full rounded-lg border border-outline bg-surface-variant px-2.5 py-1.5 text-xs font-bold text-on-surface"
                            />
                            {draft.kind === 'portfolio' && (
                              <CustomSelect
                                size="xs"
                                ariaLabel="კატეგორია"
                                value={draftEditCategory}
                                onChange={(val) =>
                                  setDraftEditCategory(val as PublicPortfolioCategory)
                                }
                                options={PORTFOLIO_CATEGORIES.map((c) => ({
                                  value: c.id,
                                  label: c.label,
                                }))}
                              />
                            )}
                            <textarea
                              rows={3}
                              value={draftEditBody}
                              onChange={(e) => setDraftEditBody(e.target.value)}
                              className="w-full rounded-lg border border-outline bg-surface-variant px-2.5 py-1.5 text-xs text-on-surface"
                            />
                          </div>
                        ) : (
                          <div>
                            {draft.kind === 'portfolio' && draft.category && (
                              <p className="text-[10px] font-semibold text-primary-deep">
                                {getPortfolioCategoryLabel(draft.category)}
                              </p>
                            )}
                            <p className="text-xs font-bold text-on-surface">{draft.title}</p>
                            {(draft.kind === 'portfolio' ? draft.description : draft.body) && (
                              <p className="mt-1 whitespace-pre-line text-xs text-on-surface-variant">
                                {draft.kind === 'portfolio' ? draft.description : draft.body}
                              </p>
                            )}
                          </div>
                        )}

                        {draft.status === 'pending' && (
                          <div className="flex flex-wrap gap-1.5 pt-1 border-t border-outline/60">
                            <button
                              type="button"
                              disabled={approvingMsgId === msg.id}
                              onClick={() => void confirmDraft(msg.id, draft)}
                              className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-60 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>გამოქვეყნება / შენახვა</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                isEditingThisDraft
                                  ? setEditingDraftMsgId(null)
                                  : startEditingDraft(msg.id, draft)
                              }
                              className="inline-flex items-center gap-1 rounded-xl border border-outline bg-surface-variant px-2.5 py-1.5 text-[11px] font-semibold text-on-surface cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>{isEditingThisDraft ? 'დასრულება' : 'ჩასწორება'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingDraftMsgId(null);
                                onCancelCmsDraft?.(msg.id);
                              }}
                              className="inline-flex items-center gap-1 rounded-xl border border-conflict/30 bg-conflict-container px-2.5 py-1.5 text-[11px] font-semibold text-on-conflict-container cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                              <span>გაუქმება</span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Action Chips */}
                    {!isUser && msg.actions && msg.actions.length > 0 && (
                      <div className="mt-2 flex flex-wrap gap-1.5 max-w-[92%]">
                        {msg.actions.map((action, idx) => {
                          const isDanger = action.type === 'cancel_appointment';
                          const isWhatsapp = action.type === 'open_whatsapp';
                          return (
                            <button
                              key={`${msg.id}-act-${idx}`}
                              type="button"
                              onClick={() => onExecuteAction(action)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer ${
                                isDanger
                                  ? 'border-conflict/30 bg-conflict-container text-on-conflict-container hover:brightness-95'
                                  : isWhatsapp
                                    ? 'border-fits/35 bg-fits-container text-on-fits-container hover:brightness-95'
                                    : 'border-primary/35 bg-primary-container text-on-primary-container hover:brightness-95'
                              }`}
                            >
                              {getActionIcon(action.type)}
                              <span>{action.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {isLoading && (
                <div className="flex items-start">
                  <div className="px-3.5 py-2.5 rounded-2xl rounded-tl-sm bg-surface-card border border-outline text-xs text-on-surface-variant flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-primary-deep" />
                    <span>{ka.assistant.thinking}</span>
                  </div>
                </div>
              )}

              {(error || localError) && (
                <div className="min-w-0 max-w-full overflow-hidden p-2.5 rounded-xl bg-conflict-container border border-conflict/30 text-xs text-on-conflict-container space-y-2">
                  <div className="flex items-start gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-conflict" />
                    <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                      {error || localError}
                    </span>
                  </div>
                  {error && onRetryLastMessage && !isLoading && (
                    <button
                      type="button"
                      onClick={() => {
                        ttsPlayerRef.current?.stop();
                        if (ttsEnabledRef.current) {
                          ttsPlayerRef.current?.unlock();
                        }
                        void onRetryLastMessage();
                      }}
                      data-testid="admin-ai-retry-btn"
                      className="inline-flex items-center gap-1.5 rounded-lg bg-conflict px-2.5 py-1 text-[11px] font-semibold text-white hover:brightness-95 transition-all cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3 shrink-0" />
                      <span>ხელახლა ცდა</span>
                    </button>
                  )}
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>
          ) : (
            /* TAB 2: CUSTOMERS DIRECT CHAT INBOX (Firestore `direct_chats`) */
            <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden bg-surface/50 flex flex-col">
              {activeThread ? (
                <>
                  <div className="shrink-0 px-3 py-2 border-b border-outline/70 bg-surface-card/90 flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setActiveThreadId(null)}
                        aria-label="დიალოგების სიაში დაბრუნება"
                        className="w-7 h-7 rounded-lg bg-surface-variant hover:bg-outline/50 flex items-center justify-center text-on-surface cursor-pointer shrink-0"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-bold text-on-surface truncate">
                            {activeThread.customerName}
                          </span>
                          {onlineCustomerUids?.has(activeThread.customerUid) && (
                            <span
                              title="Online"
                              className="w-2 h-2 rounded-full bg-emerald-500 shrink-0"
                            />
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] text-on-surface-variant truncate">
                          <span className="truncate">
                            {activeThread.customerPhone || activeThread.customerEmail || 'პირდაპირი ჩატი'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 min-w-0 overflow-y-auto overflow-x-hidden px-3.5 py-3 space-y-2.5">
                    {directMessages.length === 0 ? (
                      <div className="py-10 text-center text-xs text-on-surface-variant">
                        ჯერ შეტყობინებები არ არის. მიწერეთ მომხმარებელს ქვემოთ.
                      </div>
                    ) : (
                      directMessages.map((msg) => {
                        const isMine = msg.senderRole === 'admin';
                        return (
                          <div
                            key={msg.id}
                            className={`min-w-0 w-full flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                          >
                            {msg.attachments.length > 0 && (
                              <div className="mb-1 flex flex-wrap gap-1.5 max-w-[85%]">
                                {msg.attachments.map((att) =>
                                  att.kind === 'image' && att.dataUrl ? (
                                    <img
                                      key={att.id}
                                      src={att.dataUrl}
                                      alt={att.name}
                                      className="max-h-36 max-w-[170px] rounded-xl border border-outline object-cover"
                                    />
                                  ) : (
                                    <span
                                      key={att.id}
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-surface-card border border-outline text-[11px] text-on-surface"
                                    >
                                      <FileText className="w-3.5 h-3.5 text-primary-deep shrink-0" />
                                      <span className="truncate max-w-[140px]">{att.name}</span>
                                    </span>
                                  )
                                )}
                              </div>
                            )}
                            {msg.text && (
                              <div
                                className={`min-w-0 max-w-[86%] px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
                                  isMine
                                    ? 'rounded-2xl rounded-tr-sm bg-primary-deep text-on-primary-deep font-medium'
                                    : 'rounded-2xl rounded-tl-sm bg-surface-card border border-outline text-on-surface'
                                }`}
                              >
                                {msg.text}
                              </div>
                            )}
                            <span className="text-[10px] text-on-surface-variant/75 mt-0.5 px-1 tabular-nums">
                              {formatShortTime(msg.createdAt)}
                            </span>
                          </div>
                        );
                      })
                    )}

                    {localError && (
                      <div className="min-w-0 max-w-full overflow-hidden p-2.5 rounded-xl bg-conflict-container border border-conflict/30 text-xs text-on-conflict-container flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-conflict" />
                        <span className="min-w-0 flex-1 break-words [overflow-wrap:anywhere]">
                          {localError}
                        </span>
                      </div>
                    )}

                    <div ref={directScrollEndRef} />
                  </div>
                </>
              ) : directThreads.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2.5">
                  <div className="w-12 h-12 rounded-2xl bg-primary-container/70 text-primary-deep flex items-center justify-center">
                    <MessageCircle className="w-6 h-6" />
                  </div>
                  <p className="text-xs font-bold text-on-surface">
                    მომხმარებლების შეტყობინებები აქ გამოჩნდება
                  </p>
                  <p className="text-[11px] text-on-surface-variant max-w-[260px] leading-relaxed">
                    საიტზე დარეგისტრირებული მომხმარებლების პირადი მიმოწერები, ფოტოები და ფაილები
                    ავტომატურად სინქრონდება ამ ფანჯარაში.
                  </p>
                </div>
              ) : (
                <div className="p-2.5 space-y-1.5">
                  {directThreads.map((thread) => {
                    const isOnline = Boolean(onlineCustomerUids?.has(thread.customerUid));
                    return (
                      <button
                        key={thread.id}
                        type="button"
                        onClick={() => setActiveThreadId(thread.id)}
                        className="w-full p-2.5 rounded-xl bg-surface-card border border-outline hover:border-primary/50 text-left flex items-center gap-2.5 transition-colors cursor-pointer"
                      >
                        <div className="relative shrink-0">
                          <div className="w-9 h-9 rounded-full bg-primary-container text-primary-deep text-xs font-bold flex items-center justify-center">
                            {(thread.customerName || 'მ').slice(0, 1).toUpperCase()}
                          </div>
                          {isOnline && (
                            <span
                              title="Online"
                              className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-surface-card"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-bold text-on-surface truncate">
                              {thread.customerName}
                            </span>
                            <span className="text-[10px] text-on-surface-variant tabular-nums shrink-0">
                              {formatShortTime(thread.lastMessageAt)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5">
                            <p className="text-[11px] text-on-surface-variant truncate">
                              {thread.lastMessageText || 'ახალი დიალოგი'}
                            </p>
                            <div className="flex items-center gap-1 shrink-0">
                              {thread.unreadByAdmin > 0 && (
                                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold inline-flex items-center justify-center tabular-nums">
                                  {thread.unreadByAdmin}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Composer Area (Attachment Preview Chips + Emoji Popover + Action Row) */}
          {showComposer && (
            <div className="shrink-0 relative border-t border-outline bg-surface-card">
              {/* Compact Emoji Picker Popover */}
              {isEmojiOpen && (
                <div
                  ref={emojiPopoverRef}
                  data-testid="messenger-emoji-popover"
                  className="absolute bottom-full left-2.5 right-2.5 mb-2 rounded-2xl border border-[#DCD2CA] dark:border-[#3D3430] bg-[#FFFFFF] dark:bg-[#1E1A18] text-[#261D19] dark:text-[#F5EFEA] shadow-2xl p-3 space-y-2.5 z-[9999]"
                >
                  {MESSENGER_EMOJI_CATEGORIES.map((cat) => (
                    <div key={cat.id} className="space-y-1.5">
                      <div className="text-[10.5px] font-bold text-on-surface-variant">
                        {cat.label}
                      </div>
                      <div className="grid grid-cols-8 sm:grid-cols-10 gap-1">
                        {cat.emojis.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => handleInsertEmoji(emoji)}
                            className="h-8 w-8 rounded-lg hover:bg-surface-variant text-base flex items-center justify-center transition-transform active:scale-90 cursor-pointer"
                            aria-label={`ემოჯი ${emoji}`}
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Compact Attachment Preview Chips Strip */}
              {attachments.length > 0 && (
                <div className="px-3 pt-2.5 pb-1 flex flex-wrap gap-1.5 bg-surface-variant/45 border-b border-outline/60">
                  {attachments.map((att) => (
                    <div
                      key={att.id}
                      className="inline-flex items-center gap-1.5 pl-1.5 pr-1 py-1 rounded-xl bg-surface-card border border-outline max-w-[180px]"
                    >
                      {att.kind === 'image' && att.dataUrl ? (
                        <img
                          src={att.dataUrl}
                          alt={att.name}
                          className="w-7 h-7 rounded-lg object-cover shrink-0 border border-outline/60"
                        />
                      ) : (
                        <div className="w-7 h-7 rounded-lg bg-primary-container/70 text-primary-deep flex items-center justify-center shrink-0">
                          <FileText className="w-3.5 h-3.5" />
                        </div>
                      )}
                      <div className="min-w-0 leading-tight">
                        <div className="text-[10.5px] font-semibold text-on-surface truncate">
                          {att.name}
                        </div>
                        {att.sizeBytes > 0 && (
                          <div className="text-[9.5px] text-on-surface-variant tabular-nums">
                            {formatFileSizeKa(att.sizeBytes)}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveAttachment(att.id)}
                        aria-label={`წაშლა: ${att.name}`}
                        className="w-5 h-5 rounded-md flex items-center justify-center text-on-surface-variant hover:text-conflict hover:bg-conflict-container/60 shrink-0 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              {/* Single-Row Composer Bar: 📎 Attach | 😊 Emoji | Text Input | 🎤 Mic | ➤ Send */}
              <form
                onSubmit={handleSubmit}
                className="px-2.5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] flex items-center gap-1.5"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,.txt,.pdf,.csv"
                  onChange={handleFileInputChange}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="ფოტოს ან ფაილის მიმაგრება"
                  aria-label="ფოტოს ან ფაილის მიმაგრება"
                  className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 bg-surface-variant text-on-surface-variant border border-outline hover:border-primary hover:text-primary-deep transition-colors cursor-pointer"
                >
                  <Paperclip className="w-4 h-4" />
                </button>

                <button
                  ref={emojiToggleBtnRef}
                  type="button"
                  onClick={() => setIsEmojiOpen((v) => !v)}
                  title="ემოჯის არჩევა"
                  aria-label="ემოჯის არჩევა"
                  aria-expanded={isEmojiOpen}
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border transition-colors cursor-pointer ${
                    isEmojiOpen
                      ? 'bg-primary-container text-primary-deep border-primary/50'
                      : 'bg-surface-variant text-on-surface-variant border-outline hover:border-primary hover:text-primary-deep'
                  }`}
                >
                  <Smile className="w-4 h-4" />
                </button>

                <input
                  ref={inputRef}
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder={
                    isListening
                      ? ka.assistant.listeningPlaceholder
                      : effectiveTab === 'customers'
                        ? 'მიწერე მომხმარებელს...'
                        : ka.assistant.placeholder
                  }
                  disabled={isBusy}
                  className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-surface-variant border border-outline text-xs text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none focus:border-primary"
                />

                <button
                  type="button"
                  onClick={handleToggleVoice}
                  aria-label={
                    isListening ? ka.assistant.voiceStopAria : ka.assistant.voiceStartAria
                  }
                  title={isListening ? ka.assistant.voiceStopAria : ka.assistant.voiceStartAria}
                  className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border transition-all cursor-pointer ${
                    isListening
                      ? 'bg-conflict text-white border-conflict animate-pulse shadow-sm'
                      : voiceSupported
                        ? 'bg-surface-variant text-on-surface-variant border-outline hover:border-primary hover:text-primary-deep'
                        : 'bg-surface-variant text-on-surface-variant border-outline opacity-60'
                  }`}
                >
                  {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>

                <button
                  type="submit"
                  disabled={isBusy || (!inputValue.trim() && attachments.length === 0)}
                  aria-label={ka.assistant.sendAria}
                  className="w-8 h-8 rounded-xl bg-primary-deep text-on-primary-deep flex items-center justify-center shrink-0 hover:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer"
                >
                  {isBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                </button>
              </form>
            </div>
          )}
        </section>
      )}
    </>
  );
  }
);

FloatingMessenger.displayName = 'FloatingMessenger';
