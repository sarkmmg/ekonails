import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { AlertCircle, CameraOff, RefreshCw, ScanLine, X } from 'lucide-react';
import { extractQrLoginSessionIdFromText } from '../services/qrLogin';

interface NativeBarcodeResult {
  rawValue?: string;
}

interface NativeBarcodeDetector {
  detect: (source: ImageBitmapSource) => Promise<NativeBarcodeResult[]>;
}

interface NativeBarcodeDetectorCtor {
  new (options?: { formats?: string[] }): NativeBarcodeDetector;
  getSupportedFormats?: () => Promise<string[]>;
}

interface QrScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  onScanSessionId: (sessionId: string) => void;
  onInvalidQr?: () => void;
}

type ScannerErrorKind = 'permission_denied' | 'unavailable' | null;

const PERMISSION_DENIED_MESSAGE =
  'კამერაზე წვდომა უარყოფილია — ჩართეთ კამერის ნებართვა ტელეფონის პარამეტრებში და დააჭირეთ „თავიდან ცდა“-ს.';
const CAMERA_UNAVAILABLE_MESSAGE =
  'კამერა ამ მოწყობილობაზე მიუწვდომელია — შეამოწმეთ მოწყობილობის კამერა ან აპლიკაციის პარამეტრები.';
const SCAN_INTERVAL_MS = 180;
const INVALID_QR_COOLDOWN_MS = 2600;
const MAX_CANVAS_WIDTH = 720;

function isPermissionDeniedError(err: unknown): boolean {
  if (!err) return false;
  if (typeof err === 'string') {
    const lower = err.toLowerCase();
    return (
      lower.includes('permission') ||
      lower.includes('denied') ||
      lower.includes('not allowed') ||
      lower.includes('notallowed')
    );
  }
  if (typeof err !== 'object') return false;
  const e = err as { name?: string; message?: string };
  const name = String(e.name || '').toLowerCase();
  const msg = String(e.message || '').toLowerCase();
  return (
    name === 'notallowederror' ||
    name === 'permissiondeniederror' ||
    name === 'permissiondenied' ||
    name === 'securityerror' ||
    msg.includes('permission') ||
    msg.includes('denied') ||
    msg.includes('not allowed') ||
    msg.includes('notallowed')
  );
}

async function createNativeQrDetector(): Promise<NativeBarcodeDetector | null> {
  if (typeof window === 'undefined') return null;
  const Ctor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorCtor })
    .BarcodeDetector;
  if (typeof Ctor !== 'function') return null;

  try {
    if (typeof Ctor.getSupportedFormats === 'function') {
      const formats = await Ctor.getSupportedFormats();
      if (!Array.isArray(formats) || !formats.includes('qr_code')) {
        return null;
      }
    }
    return new Ctor({ formats: ['qr_code'] });
  } catch {
    return null;
  }
}

export const QrScannerModal: React.FC<QrScannerModalProps> = ({
  isOpen,
  onClose,
  onScanSessionId,
  onInvalidQr,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const handledScanRef = useRef(false);
  const lastInvalidNoticeAtRef = useRef(0);
  const invalidBannerTimerRef = useRef<number | null>(null);

  const onScanSessionIdRef = useRef(onScanSessionId);
  onScanSessionIdRef.current = onScanSessionId;
  const onInvalidQrRef = useRef(onInvalidQr);
  onInvalidQrRef.current = onInvalidQr;

  const [cameraReady, setCameraReady] = useState(false);
  const [errorKind, setErrorKind] = useState<ScannerErrorKind>(null);
  const [invalidNotice, setInvalidNotice] = useState<string | null>(null);
  const [retryCounter, setRetryCounter] = useState(0);

  const stopCameraTracks = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (invalidBannerTimerRef.current !== null) {
      window.clearTimeout(invalidBannerTimerRef.current);
      invalidBannerTimerRef.current = null;
    }

    const activeStream = streamRef.current;
    if (activeStream) {
      activeStream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore individual track stop errors
        }
      });
      streamRef.current = null;
    }

    const videoEl = videoRef.current;
    if (videoEl) {
      try {
        videoEl.pause();
      } catch {
        // Ignore pause errors
      }
      videoEl.srcObject = null;
    }
  }, []);

  const handleRequestClose = useCallback(() => {
    stopCameraTracks();
    onClose();
  }, [onClose, stopCameraTracks]);

  // Escape key & scroll lock while viewfinder is open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleRequestClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, handleRequestClose]);

  // Start rear camera & continuous QR decode loop
  useEffect(() => {
    if (!isOpen) {
      stopCameraTracks();
      return;
    }

    let cancelled = false;
    handledScanRef.current = false;
    lastInvalidNoticeAtRef.current = 0;
    setCameraReady(false);
    setErrorKind(null);
    setInvalidNotice(null);

    const handleDecodedPayload = (rawPayload: string) => {
      if (cancelled || handledScanRef.current) return;
      const trimmed = rawPayload.trim();
      if (!trimmed) return;

      const sessionId = extractQrLoginSessionIdFromText(trimmed);
      if (sessionId) {
        handledScanRef.current = true;
        stopCameraTracks();
        onScanSessionIdRef.current(sessionId);
        return;
      }

      // Unrelated QR code — warn gently without closing the camera
      const now = Date.now();
      if (now - lastInvalidNoticeAtRef.current >= INVALID_QR_COOLDOWN_MS) {
        lastInvalidNoticeAtRef.current = now;
        setInvalidNotice('ეს QR კოდი ეკოNail შესვლის კოდი არ არის');
        onInvalidQrRef.current?.();

        if (invalidBannerTimerRef.current !== null) {
          window.clearTimeout(invalidBannerTimerRef.current);
        }
        invalidBannerTimerRef.current = window.setTimeout(() => {
          setInvalidNotice(null);
          invalidBannerTimerRef.current = null;
        }, 2500);
      }
    };

    const startScanner = async () => {
      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        typeof navigator.mediaDevices.getUserMedia !== 'function'
      ) {
        if (!cancelled) {
          setErrorKind('unavailable');
        }
        return;
      }

      let stream: MediaStream | null = null;
      try {
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: 'environment' } },
            audio: false,
          });
        } catch (primaryErr) {
          if (isPermissionDeniedError(primaryErr)) {
            throw primaryErr;
          }
          // Fallback to any available camera if rear-facing constraint is unsupported
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }
      } catch (err) {
        if (!cancelled) {
          setErrorKind(isPermissionDeniedError(err) ? 'permission_denied' : 'unavailable');
        }
        return;
      }

      if (cancelled) {
        stream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch {
            // Ignore
          }
        });
        return;
      }

      streamRef.current = stream;
      const videoEl = videoRef.current;
      if (!videoEl) {
        stopCameraTracks();
        return;
      }

      videoEl.srcObject = stream;
      try {
        await videoEl.play();
      } catch {
        // Some mobile WebViews start playback once metadata arrives
      }

      if (cancelled) {
        stopCameraTracks();
        return;
      }

      setCameraReady(true);

      let nativeDetector = await createNativeQrDetector();
      let lastTickAt = 0;
      let detectInFlight = false;

      const decodeFrameWithJsQr = (video: HTMLVideoElement): string | null => {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (!vw || !vh) return null;

        let canvas = canvasRef.current;
        if (!canvas) {
          canvas = document.createElement('canvas');
          canvasRef.current = canvas;
        }

        const scale = vw > MAX_CANVAS_WIDTH ? MAX_CANVAS_WIDTH / vw : 1;
        const targetW = Math.max(1, Math.round(vw * scale));
        const targetH = Math.max(1, Math.round(vh * scale));

        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return null;

        ctx.drawImage(video, 0, 0, targetW, targetH);
        const imageData = ctx.getImageData(0, 0, targetW, targetH);
        const result = jsQR(imageData.data, targetW, targetH, {
          inversionAttempts: 'dontInvert',
        });
        return result?.data ? result.data : null;
      };

      const scanLoop = (timestamp: number) => {
        if (cancelled || handledScanRef.current) return;

        const currentVideo = videoRef.current;
        if (
          currentVideo &&
          currentVideo.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
          currentVideo.videoWidth > 0 &&
          !detectInFlight &&
          timestamp - lastTickAt >= SCAN_INTERVAL_MS
        ) {
          lastTickAt = timestamp;
          detectInFlight = true;

          if (nativeDetector) {
            nativeDetector
              .detect(currentVideo)
              .then((barcodes) => {
                if (cancelled || handledScanRef.current) return;
                const found = barcodes.find(
                  (item) => typeof item.rawValue === 'string' && item.rawValue.trim().length > 0
                );
                if (found?.rawValue) {
                  handleDecodedPayload(found.rawValue);
                }
              })
              .catch(() => {
                // Disable broken native detector and seamlessly fall back to jsQR on next tick
                nativeDetector = null;
              })
              .finally(() => {
                detectInFlight = false;
              });
          } else {
            try {
              const decoded = decodeFrameWithJsQr(currentVideo);
              if (decoded) {
                handleDecodedPayload(decoded);
              }
            } catch {
              // Ignore transient canvas read errors
            } finally {
              detectInFlight = false;
            }
          }
        }

        if (!cancelled && !handledScanRef.current) {
          rafRef.current = window.requestAnimationFrame(scanLoop);
        }
      };

      rafRef.current = window.requestAnimationFrame(scanLoop);
    };

    void startScanner();

    return () => {
      cancelled = true;
      stopCameraTracks();
    };
  }, [isOpen, retryCounter, stopCameraTracks]);

  if (!isOpen) return null;

  const errorMessage =
    errorKind === 'permission_denied' ? PERMISSION_DENIED_MESSAGE : CAMERA_UNAVAILABLE_MESSAGE;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="QR სკანერი"
      data-testid="qr-scanner-modal"
      className="fixed inset-0 z-[125] bg-black text-white flex flex-col overflow-hidden select-none"
    >
      {/* Live Camera Feed */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 ${
          cameraReady && !errorKind ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Subtle Dark Vignette for Viewfinder Contrast */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/75 via-black/25 to-black/80"
      />

      {/* Top Bar (Safe-Area Top Aware) */}
      <div className="relative z-10 flex items-center justify-between gap-3 px-4 pb-3 pt-[max(1rem,var(--app-safe-top,env(safe-area-inset-top)))]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-white/12 backdrop-blur-md border border-white/15 flex items-center justify-center shrink-0">
            <ScanLine className="w-[18px] h-[18px] text-white" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[15px] font-bold tracking-tight text-white leading-tight truncate">
              QR სკანერი
            </h2>
            <p className="text-[11.5px] text-white/70 leading-tight truncate">
              მიმართეთ კამერა ეკოNail QR კოდზე
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleRequestClose}
          aria-label="დახურვა"
          title="დახურვა"
          data-testid="qr-scanner-close-btn"
          className="w-11 h-11 rounded-2xl bg-white/14 hover:bg-white/24 active:scale-[0.96] backdrop-blur-md border border-white/18 text-white flex items-center justify-center shrink-0 transition-all cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Center Viewfinder / Error State */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center px-6">
        {errorKind ? (
          <div className="w-full max-w-sm rounded-3xl bg-[#181413]/95 border border-white/15 p-6 text-center shadow-2xl space-y-4">
            <div className="mx-auto w-14 h-14 rounded-2xl bg-rose-500/18 border border-rose-400/30 text-rose-300 flex items-center justify-center">
              <CameraOff className="w-7 h-7" />
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-bold text-white leading-snug">
                {errorKind === 'permission_denied' ? 'კამერის ნებართვა' : 'კამერა მიუწვდომელია'}
              </h3>
              <p
                data-testid="qr-scanner-error-message"
                className="text-sm text-white/80 leading-relaxed"
              >
                {errorMessage}
              </p>
            </div>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                data-testid="qr-scanner-retry-btn"
                onClick={() => {
                  stopCameraTracks();
                  setErrorKind(null);
                  setCameraReady(false);
                  setRetryCounter((n) => n + 1);
                }}
                className="min-h-[44px] px-4 py-2.5 rounded-2xl bg-[#9E5242] hover:bg-[#8A4436] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <RefreshCw className="w-4 h-4 shrink-0" />
                <span>თავიდან ცდა</span>
              </button>
              <button
                type="button"
                onClick={handleRequestClose}
                className="min-h-[44px] px-4 py-2.5 rounded-2xl bg-white/12 hover:bg-white/20 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                დახურვა
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-5">
            {/* Crisp Square Scan Frame */}
            <div className="relative w-64 h-64 sm:w-72 sm:h-72 rounded-3xl shadow-[0_0_0_9999px_rgba(0,0,0,0.42)]">
              {/* Subtle Inner Border */}
              <div className="absolute inset-0 rounded-3xl border border-white/25" />

              {/* Four Corner Brackets */}
              <span className="absolute -top-0.5 -left-0.5 w-9 h-9 border-t-[3.5px] border-l-[3.5px] border-[#F2B5A7] rounded-tl-3xl" />
              <span className="absolute -top-0.5 -right-0.5 w-9 h-9 border-t-[3.5px] border-r-[3.5px] border-[#F2B5A7] rounded-tr-3xl" />
              <span className="absolute -bottom-0.5 -left-0.5 w-9 h-9 border-b-[3.5px] border-l-[3.5px] border-[#F2B5A7] rounded-bl-3xl" />
              <span className="absolute -bottom-0.5 -right-0.5 w-9 h-9 border-b-[3.5px] border-r-[3.5px] border-[#F2B5A7] rounded-br-3xl" />

              {/* Subtle Laser Line / Camera Loading Spinner */}
              {!cameraReady ? (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-black/45 rounded-3xl">
                  <RefreshCw className="w-6 h-6 text-white/85 animate-spin" />
                  <span className="text-xs font-semibold text-white/80">
                    კამერა ირთვება...
                  </span>
                </div>
              ) : (
                <div
                  aria-hidden="true"
                  className="absolute inset-x-4 top-1/2 -translate-y-1/2 h-[2px] rounded-full bg-gradient-to-r from-transparent via-[#F2B5A7] to-transparent opacity-90 animate-pulse"
                />
              )}
            </div>

            {/* Inline Invalid QR Warning (keeps camera open) */}
            {invalidNotice && (
              <div
                role="status"
                aria-live="polite"
                className="max-w-xs px-3.5 py-2 rounded-2xl bg-amber-500/95 text-stone-950 text-xs font-bold shadow-lg flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{invalidNotice}</span>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Safe-Area Hint */}
      <div className="relative z-10 px-5 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-center">
        <p className="text-xs text-white/75 leading-relaxed max-w-sm mx-auto">
          მოათავსეთ კომპიუტერის ეკრანზე გამოტანილი ეკოNail QR კოდი ჩარჩოს შიგნით
        </p>
      </div>
    </div>
  );
};
