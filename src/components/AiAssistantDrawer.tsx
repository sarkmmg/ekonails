import React, { useEffect, useRef, useState } from 'react';
import {
  Sparkles,
  Mic,
  MicOff,
  Send,
  X,
  Trash2,
  Clock,
  MessageCircle,
  CheckCircle2,
  XCircle,
  CalendarPlus,
  Calendar,
  MapPin,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { AssistantAction, AssistantMessage } from '../types';
import { ka } from '../locales/ka';
import {
  isVoiceRecognitionSupported,
  startGeorgianVoiceRecognition,
} from '../utils/voiceRecognition';

interface AiAssistantDrawerProps {
  open: boolean;
  hideLauncher?: boolean;
  onOpenChange: (open: boolean) => void;
  messages: AssistantMessage[];
  isLoading: boolean;
  error: string | null;
  onSendMessage: (text: string) => Promise<void>;
  onClearChat: () => void;
  onExecuteAction: (action: AssistantAction) => void;
}

function getActionIcon(type: AssistantAction['type']) {
  switch (type) {
    case 'shift_appointment':
      return <Clock className="w-3.5 h-3.5 shrink-0" />;
    case 'open_whatsapp':
      return <MessageCircle className="w-3.5 h-3.5 shrink-0" />;
    case 'complete_appointment':
      return <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
    case 'cancel_appointment':
      return <XCircle className="w-3.5 h-3.5 shrink-0" />;
    case 'open_booking':
      return <CalendarPlus className="w-3.5 h-3.5 shrink-0" />;
    case 'open_schedule':
      return <Calendar className="w-3.5 h-3.5 shrink-0" />;
    case 'open_districts':
      return <MapPin className="w-3.5 h-3.5 shrink-0" />;
  }
}

export const AiAssistantDrawer: React.FC<AiAssistantDrawerProps> = ({
  open,
  hideLauncher = false,
  onOpenChange,
  messages,
  isLoading,
  error,
  onSendMessage,
  onClearChat,
  onExecuteAction,
}) => {
  const [inputValue, setInputValue] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const recognitionHandleRef = useRef<{ stop: () => void } | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const voiceSupported = isVoiceRecognitionSupported();

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [open, messages, isLoading]);

  useEffect(() => {
    if (!open && isListening) {
      recognitionHandleRef.current?.stop();
      recognitionHandleRef.current = null;
      setIsListening(false);
    }
  }, [open, isListening]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onOpenChange(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    return () => {
      recognitionHandleRef.current?.stop();
    };
  }, []);

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = inputValue.trim();
    if (!trimmed || isLoading) return;
    if (isListening) {
      recognitionHandleRef.current?.stop();
      setIsListening(false);
    }
    setVoiceError(null);
    setInputValue('');
    await onSendMessage(trimmed);
  };

  const handleToggleVoice = () => {
    if (isListening) {
      recognitionHandleRef.current?.stop();
      recognitionHandleRef.current = null;
      setIsListening(false);
      return;
    }

    setVoiceError(null);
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
        setVoiceError(msg);
        setIsListening(false);
        recognitionHandleRef.current = null;
      },
    });
    recognitionHandleRef.current = handle;
  };

  return (
    <>
      {/* Floating Launcher Button — Mobile ONLY (md+ Desktop toggles via Left Sidebar) */}
      {!open && !hideLauncher && (
        <button
          type="button"
          onClick={() => onOpenChange(true)}
          aria-label={ka.assistant.launcherAria}
          className="md:hidden fixed bottom-[calc(5.75rem+var(--app-safe-bottom))] right-4 z-30 h-12 px-3.5 rounded-full bg-primary-deep text-on-primary-deep shadow-lg shadow-primary/35 border border-white/20 flex items-center gap-1.5 hover:brightness-105 active:scale-95 transition-all cursor-pointer"
        >
          <Sparkles className="w-4 h-4 shrink-0" />
          <Mic className="w-3.5 h-3.5 shrink-0 opacity-90" />
          <span className="text-xs font-bold tracking-tight">AI</span>
        </button>
      )}

      {/* Assistant Chat: Mobile Bottom Sheet (< 768px) & Docked Right Slide-Over Drawer (md: >= 768px) */}
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center md:items-stretch justify-end bg-black/50 md:bg-black/20 backdrop-blur-[2px] md:backdrop-blur-none p-0 sm:p-4 md:p-0"
          onClick={() => onOpenChange(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={ka.assistant.title}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:w-[420px] md:w-[380px] lg:w-[400px] h-[86dvh] sm:h-[640px] md:h-full max-h-[90dvh] md:max-h-none rounded-t-3xl sm:rounded-3xl md:rounded-none bg-surface-card border border-outline md:border-y-0 md:border-r-0 md:border-l shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="shrink-0 px-4 py-3.5 border-b border-outline bg-surface-variant/70 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-2xl bg-primary-deep text-on-primary-deep flex items-center justify-center shrink-0 shadow-sm">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-on-surface truncate">
                    {ka.assistant.title}
                  </h2>
                  <p className="text-[11px] text-on-surface-variant truncate">
                    {ka.assistant.subtitle}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearChat}
                    title={ka.assistant.clearChat}
                    aria-label={ka.assistant.clearChat}
                    className="w-8 h-8 rounded-xl flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-card transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onOpenChange(false)}
                  aria-label={ka.common.close}
                  className="w-8 h-8 rounded-xl flex items-center justify-center text-on-surface-variant hover:text-on-surface hover:bg-surface-card transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Messages Area */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3.5 bg-surface/50">
              {/* Welcome Card + Starter Chips when empty */}
              {messages.length === 0 && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-2xl rounded-tl-sm bg-surface-card border border-outline text-xs leading-relaxed text-on-surface shadow-xs">
                    {ka.assistant.welcomeGreeting}
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {ka.assistant.starterPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        disabled={isLoading}
                        onClick={() => onSendMessage(prompt)}
                        className="text-left px-3.5 py-2.5 rounded-2xl border border-outline bg-surface-card hover:border-primary/60 hover:bg-primary-container/50 text-xs font-medium text-on-surface-variant hover:text-on-surface transition-colors cursor-pointer"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Conversation History */}
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                        isUser
                          ? 'rounded-2xl rounded-tr-sm bg-primary-deep text-on-primary-deep font-medium'
                          : 'rounded-2xl rounded-tl-sm bg-surface-card border border-outline text-on-surface shadow-xs'
                      }`}
                    >
                      {msg.text}
                    </div>

                    {/* Action Chips under Assistant Reply */}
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
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors cursor-pointer ${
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

              {/* Loading Indicator */}
              {isLoading && (
                <div className="flex items-start">
                  <div className="px-3.5 py-2.5 rounded-2xl rounded-tl-sm bg-surface-card border border-outline text-xs text-on-surface-variant flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-primary-deep" />
                    <span>{ka.assistant.thinking}</span>
                  </div>
                </div>
              )}

              {/* Error Banner */}
              {(error || voiceError) && (
                <div className="p-3 rounded-2xl bg-conflict-container border border-conflict/30 text-xs text-on-conflict-container flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-conflict" />
                  <span>{error || voiceError}</span>
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>

            {/* Input Bar */}
            <form
              onSubmit={handleSubmit}
              className="shrink-0 p-3 border-t border-outline bg-surface-card flex items-center gap-2"
            >
              <button
                type="button"
                onClick={handleToggleVoice}
                aria-label={
                  isListening ? ka.assistant.voiceStopAria : ka.assistant.voiceStartAria
                }
                title={
                  isListening ? ka.assistant.voiceStopAria : ka.assistant.voiceStartAria
                }
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border transition-all cursor-pointer ${
                  isListening
                    ? 'bg-conflict text-white border-conflict animate-pulse shadow-md'
                    : voiceSupported
                      ? 'bg-surface-variant text-on-surface-variant border-outline hover:border-primary hover:text-primary-deep'
                      : 'bg-surface-variant text-on-surface-variant border-outline opacity-60'
                }`}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <input
                ref={inputRef}
                type="text"
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                placeholder={
                  isListening
                    ? ka.assistant.listeningPlaceholder
                    : ka.assistant.placeholder
                }
                disabled={isLoading}
                className="flex-1 min-w-0 h-10 px-3.5 rounded-xl bg-surface-variant border border-outline text-xs text-on-surface placeholder:text-on-surface-variant/75 focus:outline-none focus:border-primary"
              />

              <button
                type="submit"
                disabled={isLoading || !inputValue.trim()}
                aria-label={ka.assistant.sendAria}
                className="w-10 h-10 rounded-xl bg-primary-deep text-on-primary-deep flex items-center justify-center shrink-0 hover:brightness-105 disabled:opacity-45 disabled:cursor-not-allowed transition-all cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
