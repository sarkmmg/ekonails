import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  Eye,
  EyeOff,
  Lock,
  Plus,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  TelegramConfig,
  TelegramDeliveryStatus,
  TelegramEventKey,
} from '../types';
import {
  DEFAULT_TELEGRAM_TEMPLATE,
  TELEGRAM_TEMPLATE_VARIABLES,
  deriveEnabledTelegramChatIds,
  renderTelegramTemplate,
} from '../utils/cmsUtils';
import {
  detectTelegramChats,
  sendTelegramTestMessage,
} from '../services/telegram';

interface TelegramSettingsPanelProps {
  telegramConfig: TelegramConfig;
  lastTelegramStatus?: TelegramDeliveryStatus | null;
  waApiBaseUrl?: string;
  waApiKey?: string;
  onSaveTelegramConfig: (config: TelegramConfig) => Promise<void>;
  onTelegramStatusChange?: (status: TelegramDeliveryStatus) => void;
}

const TELEGRAM_EVENT_LABELS: Record<TelegramDeliveryStatus['event'], string> = {
  new_booking: 'ახალი შეკვეთა',
  new_registration: 'ახალი რეგისტრაცია',
  booking_cancelled: 'შეკვეთის გაუქმება',
  test: 'სატესტო შეტყობინება',
};

const TELEGRAM_EVENTS_META: { key: TelegramEventKey; label: string; desc: string }[] = [
  { key: 'new_booking', label: 'ახალი შეკვეთა', desc: 'როცა მომხმარებელი საიტიდან დაჯავშნის ვიზიტს' },
  { key: 'new_registration', label: 'ახალი რეგისტრაცია', desc: 'როცა ახალი მომხმარებელი დაამატებს ნომერს' },
  { key: 'booking_cancelled', label: 'შეკვეთის გაუქმება', desc: 'როცა მომხმარებელი გააუქმებს თავის შეკვეთას' },
];

export const TelegramSettingsPanel: React.FC<TelegramSettingsPanelProps> = ({
  telegramConfig,
  lastTelegramStatus = null,
  waApiBaseUrl = '',
  waApiKey = '',
  onSaveTelegramConfig,
  onTelegramStatusChange,
}) => {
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

  useEffect(() => {
    if (!tgEditing) {
      setTgDraft(telegramConfig);
    }
  }, [telegramConfig, tgEditing]);

  const sampleRenderedTelegram = useMemo(() => {
    return renderTelegramTemplate(tgDraft.template || DEFAULT_TELEGRAM_TEMPLATE, {
      name: 'ნინო კაპანაძე',
      phone: '+995 599 12 34 56',
      district: 'თბილისი, საბურთალო',
      address: 'პეკინის გამზირი 24',
      service: 'გელ-ლაქი + მოხსნა',
      date: '2026-05-15',
      time: '14:00',
      note: 'ნეიტრალური რძისფერი ტონი',
    });
  }, [tgDraft.template]);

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

  const enabledRecipientsCount = tgDraft.recipients.filter((r) => r.enabled).length;

  return (
    <div
      data-testid="telegram-notifications-settings-card"
      data-readonly={tgEditing ? 'false' : 'true'}
      className="rounded-2xl bg-surface-variant/45 border border-outline/80 p-3.5 sm:p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-outline/60 pb-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Send className="h-4 w-4 text-primary-deep shrink-0" />
            <h3 className="text-xs sm:text-[13px] font-bold text-on-surface">
              📲 Telegram შეტყობინებები
            </h3>
            {!tgEditing && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-on-surface-variant">
                <Lock className="h-3 w-3" />
                დაცულია
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-on-surface-variant">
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
            className="h-7 px-2.5 rounded-lg bg-surface-card border border-outline/80 hover:bg-primary-container hover:text-primary-deep text-on-surface text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer shrink-0"
          >
            <Edit3 className="h-3 w-3" />
            <span>რედაქტირება</span>
          </button>
        ) : (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={tgSaving}
              onClick={() => void handleSaveTelegram()}
              className="h-8 px-3 rounded-xl bg-[#9E5242] hover:bg-[#8A4436] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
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
              className="h-8 px-2.5 rounded-xl bg-surface-card border border-outline hover:bg-surface-variant text-on-surface text-xs font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              <span>გაუქმება</span>
            </button>
          </div>
        )}
      </div>

      {/* Last Telegram Delivery Status */}
      <div className="rounded-xl bg-surface-card/85 border border-outline/60 p-3 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold text-on-surface">
            ბოლო Telegram შეტყობინების სტატუსი
          </span>
          {lastTelegramStatus ? (
            <span
              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10.5px] font-bold ${
                !lastTelegramStatus.ok
                  ? 'bg-conflict-container text-on-conflict-container'
                  : lastTelegramStatus.skipped
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'bg-fits-container text-on-fits-container'
              }`}
            >
              {!lastTelegramStatus.ok
                ? '✕ შეცდომა'
                : lastTelegramStatus.skipped
                  ? 'გამოტოვებულია'
                  : '✓ გაიგზავნა'}
            </span>
          ) : (
            <span className="rounded-md bg-surface-variant px-2 py-0.5 text-[10.5px] font-semibold text-on-surface-variant">
              ჩანაწერი ჯერ არ არის
            </span>
          )}
        </div>
        {lastTelegramStatus ? (
          <div className="space-y-1 text-[11.5px] text-on-surface-variant">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
              <span>
                <strong className="text-on-surface">მოვლენა:</strong>{' '}
                {TELEGRAM_EVENT_LABELS[lastTelegramStatus.event] || lastTelegramStatus.event}
              </span>
              <span>
                <strong className="text-on-surface">დრო:</strong>{' '}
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
                <span className="font-mono text-[10.5px]">
                  HTTP {lastTelegramStatus.httpStatus}
                </span>
              )}
            </div>
            {lastTelegramStatus.reason && (
              <p className="text-[11px] text-on-surface-variant break-words">
                {lastTelegramStatus.reason}
              </p>
            )}
          </div>
        ) : (
          <p className="text-[11px] text-on-surface-variant leading-snug">
            როგორც კი საიტიდან ახალი შეკვეთა შემოვა ან სატესტო შეტყობინებას გააგზავნით, ზუსტი სტატუსი აქ გამოჩნდება.
          </p>
        )}
      </div>

      {/* Master Enabled Toggle */}
      <div className="flex items-center justify-between gap-3 rounded-xl bg-surface-card/85 border border-outline/60 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-on-surface">
              ყველა Telegram შეტყობინება აქტიურია
            </span>
            <span
              className={`rounded-md px-2 py-0.5 text-[10.5px] font-bold ${
                tgDraft.enabled
                  ? 'bg-fits-container text-on-fits-container'
                  : 'bg-surface-variant text-on-surface-variant'
              }`}
            >
              {tgToggleBusy === 'master'
                ? 'ინახება...'
                : tgDraft.enabled
                  ? 'ჩართულია'
                  : 'გამორთულია'}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-on-surface-variant leading-snug">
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
          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
            tgDraft.enabled ? 'bg-[#9E5242]' : 'bg-outline'
          } ${tgToggleBusy !== null ? 'cursor-wait opacity-60' : 'cursor-pointer'}`}
        >
          <span
            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
              tgDraft.enabled ? 'translate-x-6' : 'translate-x-1'
            }`}
          />
        </button>
      </div>

      {/* Bot Token */}
      <div>
        <label className="mb-1 block text-[11px] font-semibold text-on-surface-variant">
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
            className="flex-1 h-9 rounded-xl border border-outline bg-surface-card px-3 text-xs text-on-surface outline-none focus:border-primary-deep disabled:opacity-75"
          />
          <button
            type="button"
            onClick={() => setShowBotToken((v) => !v)}
            className="h-9 px-2.5 rounded-xl border border-outline bg-surface-card text-on-surface-variant hover:bg-surface-variant cursor-pointer"
            title={showBotToken ? 'დამალვა' : 'ჩვენება'}
          >
            {showBotToken ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </button>
        </div>
      </div>

      {/* Multi-recipient Chat IDs + Per-Recipient Toggle Switches + Auto-Detect */}
      <div className="space-y-2.5 rounded-xl bg-surface-card/85 border border-outline/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-on-surface">
              მიმღები Chat ID-ები ({enabledRecipientsCount}/{tgDraft.recipients.length} აქტიური)
            </p>
            <p className="mt-0.5 text-[11px] text-on-surface-variant">
              ჩართეთ ან გამორთეთ თითოეული მიმღები დამოუკიდებლად.
            </p>
          </div>
          <button
            type="button"
            disabled={!tgEditing || tgDetectBusy}
            onClick={() => void handleDetectChats()}
            className="h-8 px-2.5 rounded-xl bg-primary-container/80 hover:bg-primary-container text-primary-deep border border-primary/25 text-[11px] font-bold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
          >
            <Search className="h-3.5 w-3.5" />
            <span>{tgDetectBusy ? 'ეძებს...' : 'ავტო-პოვნა'}</span>
          </button>
        </div>

        {tgDraft.recipients.length === 0 ? (
          <p className="text-[11px] text-on-surface-variant/85">
            მიმღები ჯერ არ არის დამატებული — დააჭირეთ „რედაქტირებას“ და დაამატეთ ან გამოიყენეთ ავტო-პოვნა.
          </p>
        ) : (
          <div className="space-y-1.5">
            {tgDraft.recipients.map((item) => {
              const isBusy = tgToggleBusy === item.chatId;
              return (
                <div
                  key={item.chatId}
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-xs ${
                    item.enabled
                      ? 'border-outline/70 bg-surface-card'
                      : 'border-outline/50 bg-surface-variant/40 opacity-75'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                    {tgEditing ? (
                      <input
                        type="text"
                        value={item.name}
                        onChange={(e) => handleRenameChatRecipient(item.chatId, e.target.value)}
                        placeholder="მიმღები (მაგ: ეკო)"
                        aria-label={`მიმღების სახელი ${item.chatId}`}
                        className="w-32 rounded-lg border border-outline bg-surface-card px-2 py-1 text-xs font-semibold text-on-surface outline-none focus:border-primary-deep"
                      />
                    ) : (
                      <span
                        className={`font-bold ${
                          item.enabled ? 'text-on-surface' : 'text-on-surface-variant line-through'
                        }`}
                      >
                        {item.name || 'მიმღები'}
                      </span>
                    )}
                    <span className="rounded-md bg-surface-variant px-1.5 py-0.5 font-mono text-[10.5px] text-on-surface-variant">
                      {item.chatId}
                    </span>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
                        item.enabled
                          ? 'bg-fits-container text-on-fits-container'
                          : 'bg-surface-variant text-on-surface-variant'
                      }`}
                    >
                      {isBusy ? 'ინახება...' : item.enabled ? 'აქტიურია' : 'გამორთულია'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={item.enabled}
                      aria-label={`${item.name || 'მიმღები'} (${item.chatId}) შეტყობინებები`}
                      disabled={tgToggleBusy !== null}
                      onClick={() => void handleToggleRecipientEnabled(item.chatId)}
                      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                        item.enabled ? 'bg-emerald-500' : 'bg-outline'
                      } ${tgToggleBusy !== null ? 'cursor-wait opacity-60' : 'cursor-pointer'}`}
                    >
                      <span
                        className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                          item.enabled ? 'translate-x-5' : 'translate-x-0.5'
                        }`}
                      />
                    </button>

                    {tgEditing && (
                      <button
                        type="button"
                        onClick={() => handleRemoveChatRecipient(item.chatId)}
                        aria-label={`წაშლა ${item.name || item.chatId}`}
                        className="p-1 rounded-md text-conflict hover:bg-conflict-container transition-colors cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {tgDraft.recipients.length > 0 && enabledRecipientsCount === 0 && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            ყველა მიმღები გამორთულია — შეტყობინებები არავის გაეგზავნება, სანამ მინიმუმ ერთ მიმღებს არ ჩართავთ.
          </div>
        )}

        {tgEditing && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            <input
              type="text"
              value={newChatLabel}
              onChange={(e) => setNewChatLabel(e.target.value)}
              placeholder="სახელი (მაგ: ეკო)"
              className="min-w-[130px] flex-1 h-9 rounded-xl border border-outline bg-surface-card px-2.5 text-xs text-on-surface outline-none focus:border-primary-deep"
            />
            <input
              type="text"
              data-no-ka="true"
              value={newChatId}
              onChange={(e) => setNewChatId(e.target.value)}
              placeholder="Chat ID (512345678)"
              className="w-40 h-9 rounded-xl border border-outline bg-surface-card px-2.5 font-mono text-xs text-on-surface outline-none focus:border-primary-deep"
            />
            <button
              type="button"
              onClick={handleAddChatRecipient}
              className="h-9 px-3 rounded-xl bg-surface-card border border-outline hover:bg-primary-container hover:text-primary-deep text-on-surface text-xs font-bold inline-flex items-center gap-1 transition-colors cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>დამატება</span>
            </button>
          </div>
        )}
      </div>

      {/* Event Toggles */}
      <div>
        <p className="mb-1.5 text-xs font-bold text-on-surface">მოვლენების არჩევა</p>
        <div className="grid gap-2 sm:grid-cols-3">
          {TELEGRAM_EVENTS_META.map((ev) => (
            <label
              key={ev.key}
              className="flex items-start gap-2 rounded-xl bg-surface-card/85 border border-outline/60 p-2.5"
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
                className="mt-0.5 h-4 w-4 accent-[#9E5242] disabled:opacity-60"
              />
              <span className="text-xs">
                <span className="block font-semibold text-on-surface">{ev.label}</span>
                <span className="text-[10.5px] text-on-surface-variant">{ev.desc}</span>
              </span>
            </label>
          ))}
        </div>
      </div>

      {/* Template + Preview */}
      <div className="grid gap-3 lg:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-xs font-bold text-on-surface">
            შეტყობინების შაბლონი
          </label>
          <div className="mb-1.5 flex flex-wrap gap-1">
            {TELEGRAM_TEMPLATE_VARIABLES.map((token) => (
              <button
                key={token}
                type="button"
                disabled={!tgEditing}
                onClick={() => handleInsertTemplateVar(token)}
                className="rounded-md border border-outline/70 bg-surface-card px-1.5 py-0.5 text-[10.5px] font-semibold text-on-surface-variant hover:border-primary hover:text-primary-deep disabled:opacity-50 cursor-pointer"
              >
                {token}
              </button>
            ))}
          </div>
          <textarea
            rows={6}
            disabled={!tgEditing}
            value={tgDraft.template}
            onChange={(e) => setTgDraft((prev) => ({ ...prev, template: e.target.value }))}
            className="w-full rounded-xl border border-outline bg-surface-card px-3 py-2 font-mono text-xs text-on-surface outline-none focus:border-primary-deep disabled:opacity-75"
          />
        </div>

        <div>
          <p className="mb-1.5 text-xs font-bold text-on-surface">წინასწარი ნახვა (ნიმუში)</p>
          <div className="whitespace-pre-line rounded-xl border border-outline/60 bg-surface-card/85 p-3 text-xs leading-relaxed text-on-surface-variant">
            {sampleRenderedTelegram}
          </div>
        </div>
      </div>

      {tgFeedback && (
        <div
          className={`rounded-xl border px-3 py-2 text-[11.5px] font-medium ${
            tgFeedback.type === 'ok'
              ? 'bg-fits-container/70 border-fits/30 text-on-fits-container'
              : 'bg-conflict-container/70 border-conflict/30 text-on-conflict-container'
          }`}
        >
          {tgFeedback.text}
        </div>
      )}

      {/* Test Button */}
      <div className="flex justify-end pt-1 border-t border-outline/60">
        <button
          type="button"
          disabled={tgTestBusy}
          onClick={() => void handleSendTestTelegram()}
          className="h-9 px-3.5 rounded-xl bg-surface-card hover:bg-primary-container hover:text-primary-deep border border-outline text-on-surface text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
        >
          <Send className="h-3.5 w-3.5 shrink-0" />
          <span>{tgTestBusy ? 'იგზავნება...' : 'სატესტო შეტყობინების გაგზავნა'}</span>
        </button>
      </div>
    </div>
  );
};
