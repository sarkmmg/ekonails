import { DEFAULT_BACKEND_API_URL } from '../utils/cmsUtils';
import { getCurrentFirebaseIdToken } from './firebase';
import { normalizeWaAvatarApiUrl } from './whatsappAvatar';

export const AI_TTS_STORAGE_KEY = 'ekonail_ai_tts_enabled';
export const AI_TTS_VOICE_STORAGE_KEY = 'ekonail_ai_tts_voice';
export const AI_TTS_SPEED_STORAGE_KEY = 'ekonail_ai_tts_speed';
export const AI_TTS_SETTINGS_EVENT = 'ekonail-ai-tts-settings-changed';

export type AiTtsVoiceId = 'ka-GE-EkaNeural' | 'ka-GE-GiorgiNeural';

export const AI_TTS_VOICE: AiTtsVoiceId = 'ka-GE-EkaNeural';
export const AI_TTS_DEFAULT_VOICE: AiTtsVoiceId = 'ka-GE-EkaNeural';
export const AI_TTS_DEFAULT_SPEED = 1.15;
export const AI_TTS_MIN_SPEED = 0.8;
export const AI_TTS_MAX_SPEED = 1.5;
export const AI_TTS_SPEED_STEP = 0.05;
export const AI_TTS_TEST_PHRASE = 'გამარჯობა! ეკოNail-ის ასისტენტი მზად არის.';
export const AI_TTS_MAX_CHARS = 550;
const AI_TTS_TIMEOUT_MS = 18000;

function notifyAiTtsSettingsChanged(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(AI_TTS_SETTINGS_EVENT));
  } catch {
    // ignore event dispatch errors
  }
}

export function clampAiTtsSpeed(value: number): number {
  if (!Number.isFinite(value)) return AI_TTS_DEFAULT_SPEED;
  const clamped = Math.min(AI_TTS_MAX_SPEED, Math.max(AI_TTS_MIN_SPEED, value));
  return Math.round(clamped * 100) / 100;
}

export function loadAiTtsEnabled(): boolean {
  try {
    const raw = window.localStorage.getItem(AI_TTS_STORAGE_KEY);
    if (raw === null || raw === '') return true;
    return raw !== 'false' && raw !== '0';
  } catch {
    return true;
  }
}

export function saveAiTtsEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(AI_TTS_STORAGE_KEY, enabled ? 'true' : 'false');
    notifyAiTtsSettingsChanged();
  } catch {
    // ignore storage errors
  }
}

export function loadAiTtsVoice(): AiTtsVoiceId {
  try {
    const raw = (window.localStorage.getItem(AI_TTS_VOICE_STORAGE_KEY) || '').trim();
    if (raw === 'ka-GE-GiorgiNeural' || raw === 'ka-GE-EkaNeural') {
      return raw;
    }
    return AI_TTS_DEFAULT_VOICE;
  } catch {
    return AI_TTS_DEFAULT_VOICE;
  }
}

export function saveAiTtsVoice(voice: AiTtsVoiceId): void {
  try {
    window.localStorage.setItem(AI_TTS_VOICE_STORAGE_KEY, voice);
    notifyAiTtsSettingsChanged();
  } catch {
    // ignore storage errors
  }
}

export function loadAiTtsSpeed(): number {
  try {
    const raw = window.localStorage.getItem(AI_TTS_SPEED_STORAGE_KEY);
    if (raw === null || raw.trim() === '') return AI_TTS_DEFAULT_SPEED;
    const parsed = Number.parseFloat(raw);
    return clampAiTtsSpeed(parsed);
  } catch {
    return AI_TTS_DEFAULT_SPEED;
  }
}

export function saveAiTtsSpeed(speed: number): void {
  try {
    const clean = clampAiTtsSpeed(speed);
    window.localStorage.setItem(AI_TTS_SPEED_STORAGE_KEY, clean.toFixed(2));
    notifyAiTtsSettingsChanged();
  } catch {
    // ignore storage errors
  }
}

export function formatAiTtsVoiceShortName(voice: AiTtsVoiceId): string {
  return voice === 'ka-GE-GiorgiNeural' ? 'გიორგი' : 'ეკა';
}

export function formatAiTtsSpeedLabel(speed: number): string {
  const clean = clampAiTtsSpeed(speed);
  return `${clean.toFixed(2).replace(/0$/, '')}x`;
}

export function prepareTextForAzureTts(
  rawText: string,
  maxChars: number = AI_TTS_MAX_CHARS
): string {
  if (!rawText) return '';

  let cleaned = rawText
    // Strip fenced code blocks and inline code backticks
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]*)`/g, '$1')
    // Convert markdown links [label](url) -> label
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1')
    // Strip raw URLs
    .replace(/https?:\/\/\S+/g, ' ')
    // Strip common markdown markers & bullets
    .replace(/[*_~#>|]/g, ' ')
    // Convert Georgian Lari symbol to spoken word
    .replace(/₾/g, ' ლარი ')
    // Normalize newlines & bullet separators into natural pauses
    .replace(/[\r\n]+/g, '. ')
    .replace(/[•▪▫◦◆◇■□●○]/g, ', ')
    // Collapse repeated punctuation & whitespace
    .replace(/([.!?,:;]){2,}/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';
  if (cleaned.length <= maxChars) return cleaned;

  const sliced = cleaned.slice(0, maxChars);
  // Prefer ending at a natural sentence or word boundary if near the limit
  const lastSentenceBreak = Math.max(
    sliced.lastIndexOf('. '),
    sliced.lastIndexOf('! '),
    sliced.lastIndexOf('? ')
  );
  if (lastSentenceBreak >= Math.floor(maxChars * 0.65)) {
    return sliced.slice(0, lastSentenceBreak + 1).trim();
  }

  const lastSpace = sliced.lastIndexOf(' ');
  if (lastSpace >= Math.floor(maxChars * 0.75)) {
    return sliced.slice(0, lastSpace).trim();
  }

  return sliced.trim();
}

export interface SpeakAzureTtsParams {
  text: string;
  apiBaseUrl?: string;
  apiKey?: string;
  voice?: AiTtsVoiceId | string;
  speed?: number;
}

export interface AzureTtsPlayer {
  speak: (params: SpeakAzureTtsParams) => Promise<boolean>;
  stop: () => void;
  unlock: () => void;
  isSpeaking: () => boolean;
}

// 1-sample silent WAV used solely to unlock HTMLAudioElement on mobile/WebView user gestures
const SILENT_WAV_DATA_URI =
  'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';

/**
 * Online Georgian TTS player backed exclusively by Render POST /tts (Azure ka-GE-EkaNeural).
 * Never uses browser window.speechSynthesis and fails silently on offline/network/playback errors.
 */
export function createAzureTtsPlayer(
  onSpeakingChange?: (speaking: boolean) => void
): AzureTtsPlayer {
  let sharedAudio: HTMLAudioElement | null = null;
  let audioUnlocked = false;
  let activeAudio: HTMLAudioElement | null = null;
  let activeObjectUrl: string | null = null;
  let activeAbortController: AbortController | null = null;
  let speaking = false;
  let requestSeq = 0;

  const setSpeaking = (next: boolean) => {
    if (speaking === next) return;
    speaking = next;
    onSpeakingChange?.(next);
  };

  const cleanupAudio = () => {
    if (activeAudio) {
      try {
        activeAudio.onended = null;
        activeAudio.onerror = null;
        activeAudio.onpause = null;
        activeAudio.pause();
        activeAudio.removeAttribute('src');
        activeAudio.load();
      } catch {
        // ignore audio cleanup issues
      }
      activeAudio = null;
    }
    if (activeObjectUrl) {
      try {
        URL.revokeObjectURL(activeObjectUrl);
      } catch {
        // ignore revoke issues
      }
      activeObjectUrl = null;
    }
  };

  const unlock = () => {
    if (audioUnlocked || speaking || typeof Audio === 'undefined') return;
    try {
      const audio = sharedAudio || new Audio();
      sharedAudio = audio;
      audio.muted = true;
      audio.src = SILENT_WAV_DATA_URI;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            audioUnlocked = true;
            if (!speaking && !activeAudio && audio.src === SILENT_WAV_DATA_URI) {
              try {
                audio.pause();
                audio.currentTime = 0;
                audio.muted = false;
              } catch {
                // ignore
              }
            }
          })
          .catch(() => {
            try {
              audio.muted = false;
            } catch {
              // ignore
            }
          });
      }
    } catch {
      // ignore unlock errors
    }
  };

  const stop = () => {
    requestSeq += 1;
    if (activeAbortController) {
      try {
        activeAbortController.abort();
      } catch {
        // ignore abort errors
      }
      activeAbortController = null;
    }
    cleanupAudio();
    setSpeaking(false);
  };

  const applyNaturalPlaybackRate = (audio: HTMLAudioElement, rate: number) => {
    try {
      const pitched = audio as HTMLAudioElement & {
        preservesPitch?: boolean;
        mozPreservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
      };
      if ('preservesPitch' in pitched) pitched.preservesPitch = true;
      if ('mozPreservesPitch' in pitched) pitched.mozPreservesPitch = true;
      if ('webkitPreservesPitch' in pitched) pitched.webkitPreservesPitch = true;
      audio.defaultPlaybackRate = rate;
      audio.playbackRate = rate;
    } catch {
      // ignore unsupported playbackRate/preservesPitch properties
    }
  };

  const speak = async ({
    text,
    apiBaseUrl,
    apiKey,
    voice,
    speed,
  }: SpeakAzureTtsParams): Promise<boolean> => {
    // Always stop previous playback or in-flight request first
    stop();

    const preparedText = prepareTextForAzureTts(text, AI_TTS_MAX_CHARS);
    if (!preparedText) return false;

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return false;
    }

    const effectiveVoice = (voice || '').trim() || loadAiTtsVoice();
    const effectiveSpeed =
      typeof speed === 'number' && Number.isFinite(speed)
        ? clampAiTtsSpeed(speed)
        : loadAiTtsSpeed();

    const baseUrl = normalizeWaAvatarApiUrl(apiBaseUrl || '') || DEFAULT_BACKEND_API_URL;
    const currentSeq = requestSeq;
    const controller = new AbortController();
    activeAbortController = controller;

    const timeoutId = window.setTimeout(() => {
      try {
        controller.abort();
      } catch {
        // ignore
      }
    }, AI_TTS_TIMEOUT_MS);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      const trimmedKey = (apiKey || '').trim();
      if (trimmedKey) {
        headers['x-api-key'] = trimmedKey;
      }
      const idToken = await getCurrentFirebaseIdToken();
      if (idToken) {
        headers.Authorization = `Bearer ${idToken}`;
      }

      const response = await fetch(`${baseUrl}/tts`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          text: preparedText,
          voice: effectiveVoice,
        }),
        signal: controller.signal,
      });

      window.clearTimeout(timeoutId);

      if (currentSeq !== requestSeq) return false;
      if (!response.ok) return false;

      const contentType = (response.headers.get('content-type') || '').toLowerCase();
      if (contentType && !contentType.includes('audio') && !contentType.includes('octet-stream')) {
        return false;
      }

      const audioBlob = await response.blob();
      if (currentSeq !== requestSeq || !audioBlob || audioBlob.size === 0) {
        return false;
      }

      const objectUrl = URL.createObjectURL(audioBlob);
      const audio = sharedAudio || new Audio();
      sharedAudio = audio;
      audio.muted = false;
      audio.src = objectUrl;
      applyNaturalPlaybackRate(audio, effectiveSpeed);
      activeObjectUrl = objectUrl;
      activeAudio = audio;

      const finishPlayback = () => {
        if (activeAudio === audio) {
          cleanupAudio();
          setSpeaking(false);
        } else {
          try {
            URL.revokeObjectURL(objectUrl);
          } catch {
            // ignore
          }
        }
      };

      audio.onended = finishPlayback;
      audio.onerror = finishPlayback;

      setSpeaking(true);
      try {
        await audio.play();
        applyNaturalPlaybackRate(audio, effectiveSpeed);
        audioUnlocked = true;
      } catch {
        // Autoplay blocked or decode failed — fail silently and keep text reply
        finishPlayback();
        return false;
      }

      if (currentSeq !== requestSeq) {
        finishPlayback();
        return false;
      }

      return true;
    } catch {
      // Network offline, aborted, or backend unreachable — fail silently
      window.clearTimeout(timeoutId);
      if (currentSeq === requestSeq) {
        cleanupAudio();
        setSpeaking(false);
      }
      return false;
    } finally {
      if (activeAbortController === controller) {
        activeAbortController = null;
      }
    }
  };

  return {
    speak,
    stop,
    unlock,
    isSpeaking: () => speaking,
  };
}
