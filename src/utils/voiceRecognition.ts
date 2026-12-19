export interface VoiceRecognitionCallbacks {
  onTranscript: (text: string, isFinal: boolean) => void;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (georgianMessage: string) => void;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0?: { transcript?: string };
  }>;
}

interface BrowserSpeechRecognitionErrorEvent {
  error?: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: BrowserSpeechRecognitionErrorEvent) => void) | null;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function isVoiceRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function startGeorgianVoiceRecognition(
  callbacks: VoiceRecognitionCallbacks
): { stop: () => void } | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError?.(
      'ხმოვანი შეყვანა ამ ბრაუზერში მხარდაჭერილი არ არის — გთხოვთ გამოიყენოთ ტექსტური ველი.'
    );
    return null;
  }

  const recognition = new Ctor();
  recognition.lang = 'ka-GE';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  let finalTranscript = '';

  recognition.onstart = () => {
    callbacks.onStart?.();
  };

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const res = event.results[i];
      const text = res?.[0]?.transcript || '';
      if (res?.isFinal) {
        finalTranscript += (finalTranscript ? ' ' : '') + text.trim();
      } else {
        interim += text;
      }
    }
    const combined = `${finalTranscript}${interim ? (finalTranscript ? ' ' : '') + interim : ''}`.trim();
    const lastIsFinal =
      event.results.length > 0 && Boolean(event.results[event.results.length - 1]?.isFinal);
    if (combined) {
      callbacks.onTranscript(combined, lastIsFinal);
    }
  };

  recognition.onerror = (event) => {
    const code = event?.error || '';
    if (code === 'not-allowed' || code === 'service-not-allowed') {
      callbacks.onError?.('მიკროფონზე წვდომა აკრძალულია — დაუშვით მიკროფონი პარამეტრებიდან.');
    } else if (code === 'no-speech') {
      callbacks.onError?.('ხმა ვერ დაფიქსირდა. სცადეთ მიკროფონთან უფრო ახლოს საუბარი.');
    } else if (code === 'network') {
      callbacks.onError?.('ხმის ამოცნობისთვის საჭიროა ინტერნეტ კავშირი.');
    } else if (code !== 'aborted') {
      callbacks.onError?.('ხმოვანი ამოცნობა შეწყდა — სცადეთ თავიდან ან ჩაწერეთ ტექსტით.');
    }
  };

  recognition.onend = () => {
    callbacks.onEnd?.();
  };

  try {
    recognition.start();
  } catch {
    callbacks.onError?.('მიკროფონის ჩართვა ვერ მოხერხდა.');
    return null;
  }

  return {
    stop: () => {
      try {
        recognition.stop();
      } catch {
        // ignore stop errors
      }
    },
  };
}
