import React, { useCallback, useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { QRCodeSVG } from 'qrcode.react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Loader2,
  LogIn,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  X,
  XCircle,
} from 'lucide-react';
import { signInWithQrCustomToken } from '../services/firebase';
import {
  buildQrLoginUrl,
  createQrLoginSession,
  pollQrLoginStatus,
  QrLoginSession,
  submitQrLoginDecision,
} from '../services/qrLogin';
import { getClientInitials } from '../utils/avatarUtils';
import { formatFriendlyFirestoreOrAuthErrorKa } from '../utils/firebaseConfig';

interface QrLoginPanelProps {
  backendUrl: string;
  onBack: () => void;
  onApproved: (rememberDevice: boolean) => void;
}

type QrPanelPhase =
  | 'creating'
  | 'ready'
  | 'signing_in'
  | 'expired'
  | 'rejected'
  | 'error';

export const QrLoginPanel: React.FC<QrLoginPanelProps> = ({
  backendUrl,
  onBack,
  onApproved,
}) => {
  const [phase, setPhase] = useState<QrPanelPhase>('creating');
  const [session, setSession] = useState<QrLoginSession | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(60);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const pollSecretRef = useRef<string>('');
  const abortRef = useRef<AbortController | null>(null);
  const activeRunIdRef = useRef<number>(0);
  const onApprovedRef = useRef(onApproved);
  onApprovedRef.current = onApproved;

  const startNewSession = useCallback(async () => {
    activeRunIdRef.current += 1;
    const runId = activeRunIdRef.current;

    if (abortRef.current) {
      abortRef.current.abort();
    }
    const controller = new AbortController();
    abortRef.current = controller;

    setPhase('creating');
    setErrorMessage(null);
    setSession(null);
    pollSecretRef.current = '';

    try {
      const created = await createQrLoginSession(backendUrl, undefined, controller.signal);
      if (runId !== activeRunIdRef.current || controller.signal.aborted) return;

      pollSecretRef.current = created.pollSecret;
      setSession(created);
      const initialSeconds = Math.max(
        1,
        Math.min(60, Math.ceil((created.expiresAt - Date.now()) / 1000))
      );
      setSecondsLeft(initialSeconds);
      setPhase('ready');
    } catch (err) {
      if (runId !== activeRunIdRef.current || controller.signal.aborted) return;
      setErrorMessage(
        err instanceof Error ? err.message : 'QR კოდის გენერაცია ვერ მოხერხდა.'
      );
      setPhase('error');
    }
  }, [backendUrl]);

  useEffect(() => {
    void startNewSession();
    return () => {
      activeRunIdRef.current += 1;
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
      pollSecretRef.current = '';
    };
  }, [startNewSession]);

  // 1-second visual countdown
  useEffect(() => {
    if (phase !== 'ready' || !session) return;
    const tick = () => {
      const remaining = Math.ceil((session.expiresAt - Date.now()) / 1000);
      if (remaining <= 0) {
        setSecondsLeft(0);
        setPhase('expired');
      } else {
        setSecondsLeft(remaining);
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [phase, session]);

  // 2-second status polling
  useEffect(() => {
    if (phase !== 'ready' || !session) return;
    const runId = activeRunIdRef.current;
    const controller = new AbortController();
    let inFlight = false;
    let consecutiveErrors = 0;

    const pollOnce = async () => {
      if (inFlight || controller.signal.aborted || runId !== activeRunIdRef.current) return;
      const secret = pollSecretRef.current;
      if (!secret) return;
      inFlight = true;
      try {
        const statusRes = await pollQrLoginStatus(
          backendUrl,
          session.sessionId,
          secret,
          controller.signal
        );
        if (controller.signal.aborted || runId !== activeRunIdRef.current) return;
        consecutiveErrors = 0;

        if (statusRes.status === 'approved') {
          setPhase('signing_in');
          try {
            await signInWithQrCustomToken(statusRes.customToken, statusRes.rememberDevice);
            if (runId !== activeRunIdRef.current) return;
            onApprovedRef.current(statusRes.rememberDevice);
          } catch (authErr) {
            if (runId !== activeRunIdRef.current) return;
            setErrorMessage(
              formatFriendlyFirestoreOrAuthErrorKa(
                authErr,
                'QR ავტორიზაციის დასრულება ვერ მოხერხდა. სცადეთ თავიდან.'
              )
            );
            setPhase('error');
          }
          return;
        }

        if (statusRes.status === 'rejected') {
          setPhase('rejected');
          return;
        }

        if (statusRes.status === 'expired') {
          setSecondsLeft(0);
          setPhase('expired');
          return;
        }
      } catch (err) {
        if (controller.signal.aborted || runId !== activeRunIdRef.current) return;
        consecutiveErrors += 1;
        if (consecutiveErrors >= 4) {
          setErrorMessage(
            err instanceof Error
              ? err.message
              : 'სერვერთან კავშირი შეწყდა. დააჭირეთ განახლებას.'
          );
          setPhase('error');
        }
      } finally {
        inFlight = false;
      }
    };

    const interval = window.setInterval(() => {
      void pollOnce();
    }, 2000);

    return () => {
      controller.abort();
      window.clearInterval(interval);
    };
  }, [backendUrl, phase, session]);

  const qrUrl = session ? buildQrLoginUrl(session.sessionId) : '';
  const progressPct = Math.max(0, Math.min(100, Math.round((secondsLeft / 60) * 100)));

  return (
    <div className="mt-4 space-y-4" data-testid="qr-login-panel">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA] transition-colors hover:bg-[#F5F0ED] dark:hover:bg-[#251F1C] hover:text-[#1E1B1E] dark:hover:text-[#F5EFEA] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>უკან</span>
        </button>

        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#756A6F] dark:text-[#C2B3AA]">
          <Smartphone className="h-3.5 w-3.5 text-[#9E2A4A] dark:text-[#F4B6C9]" />
          <span>ტელეფონით დადასტურება</span>
        </span>
      </div>

      <div className="rounded-2xl border border-[#EAE3DF] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#14100E] p-5 text-center">
        {phase === 'creating' && (
          <div className="flex flex-col items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-[#9E2A4A] dark:text-[#F4B6C9]" />
            <p className="mt-3 text-sm font-semibold text-[#1E1B1E] dark:text-[#F5EFEA]">
              QR კოდი იქმნება...
            </p>
            <p className="mt-1 text-xs text-[#756A6F] dark:text-[#C2B3AA]">
              სერვერთან დაკავშირება (რამდენიმე წამი)
            </p>
          </div>
        )}

        {phase === 'signing_in' && (
          <div className="flex flex-col items-center justify-center py-12">
            <Loader2 className="h-8 w-8 animate-spin text-emerald-600 dark:text-emerald-400" />
            <p className="mt-3 text-sm font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
              დადასტურდა · მიმდინარეობს შესვლა...
            </p>
          </div>
        )}

        {phase === 'ready' && session && (
          <div className="flex flex-col items-center">
            <div className="rounded-2xl border border-[#EAE3DF] bg-white p-4 shadow-xs">
              <QRCodeSVG
                value={qrUrl}
                size={196}
                level="M"
                bgColor="#FFFFFF"
                fgColor="#1E1B1E"
                includeMargin={false}
              />
            </div>

            <div className="mt-4 w-full max-w-[232px]">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="inline-flex items-center gap-1 text-[#756A6F] dark:text-[#C2B3AA]">
                  <Clock className="h-3.5 w-3.5" />
                  <span>მოქმედების დრო</span>
                </span>
                <span
                  className={`font-mono tabular-nums font-bold ${
                    secondsLeft <= 15
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-[#1E1B1E] dark:text-[#F5EFEA]'
                  }`}
                >
                  {secondsLeft} წმ
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#EAE3DF] dark:bg-[#2C2420]">
                <div
                  className={`h-full rounded-full transition-all duration-700 ${
                    secondsLeft <= 15 ? 'bg-rose-500' : 'bg-[#9E2A4A] dark:bg-[#E598AC]'
                  }`}
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>

            <p className="mt-4 text-xs leading-relaxed text-[#574E52] dark:text-[#C2B3AA]">
              გახსენით კამერა ტელეფონზე, სადაც უკვე შესული ხართ <strong>ეკოNail</strong>-ში, და
              დაადასტურეთ შესვლა.
            </p>
          </div>
        )}

        {phase === 'expired' && (
          <div className="flex flex-col items-center py-8">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100/80 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300">
              <QrCode className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
              QR კოდის დრო ამოიწურა
            </p>
            <p className="mt-1 text-xs text-[#756A6F] dark:text-[#C2B3AA]">
              უსაფრთხოებისთვის თითოეული კოდი მოქმედებს 60 წამი.
            </p>
            <button
              type="button"
              onClick={() => void startNewSession()}
              className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#9E2A4A] px-5 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#84203C] cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              <span>განახლება</span>
            </button>
          </div>
        )}

        {phase === 'rejected' && (
          <div className="flex flex-col items-center py-8">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100/80 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300">
              <XCircle className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
              შესვლა უარყოფილია ტელეფონიდან
            </p>
            <p className="mt-1 text-xs text-[#756A6F] dark:text-[#C2B3AA]">
              საჭიროების შემთხვევაში შეგიძლიათ ახალი QR კოდი შექმნათ.
            </p>
            <button
              type="button"
              onClick={() => void startNewSession()}
              className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#9E2A4A] px-5 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#84203C] cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              <span>განახლება</span>
            </button>
          </div>
        )}

        {phase === 'error' && (
          <div className="flex flex-col items-center py-7">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100/80 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300">
              <ShieldAlert className="h-6 w-6" />
            </div>
            <p className="mt-3 text-sm font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
              QR შესვლა ვერ ჩაიტვირთა
            </p>
            {errorMessage && (
              <p
                role="alert"
                className="mt-1.5 max-w-full text-xs leading-relaxed text-rose-700 dark:text-rose-300 [overflow-wrap:anywhere]"
              >
                {errorMessage}
              </p>
            )}
            <button
              type="button"
              onClick={() => void startNewSession()}
              className="mt-4 inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-[#9E2A4A] px-5 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#84203C] cursor-pointer"
            >
              <RefreshCw className="h-4 w-4" />
              <span>განახლება</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

interface QrLoginApprovalModalProps {
  sessionId: string | null;
  backendUrl: string;
  firebaseUser: User | null;
  onSignInGoogle: () => Promise<void>;
  onComplete: (outcome: 'approved' | 'rejected' | 'dismissed', rememberDevice?: boolean) => void;
}

export const QrLoginApprovalModal: React.FC<QrLoginApprovalModalProps> = ({
  sessionId,
  backendUrl,
  firebaseUser,
  onSignInGoogle,
  onComplete,
}) => {
  const [rememberDevice, setRememberDevice] = useState(false);
  const [submitting, setSubmitting] = useState<'approve' | 'reject' | 'signin' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doneState, setDoneState] = useState<'approved' | 'rejected' | null>(null);
  const [photoBroken, setPhotoBroken] = useState(false);

  useEffect(() => {
    setRememberDevice(false);
    setSubmitting(null);
    setError(null);
    setDoneState(null);
    setPhotoBroken(false);
  }, [sessionId]);

  if (!sessionId) return null;

  const displayName = firebaseUser?.displayName || firebaseUser?.email?.split('@')[0] || 'მომხმარებელი';
  const email = firebaseUser?.email || '';
  const avatarSrc = !photoBroken && firebaseUser?.photoURL ? firebaseUser.photoURL : '';

  const handleApprove = async () => {
    if (!firebaseUser) return;
    setSubmitting('approve');
    setError(null);
    try {
      const idToken = await firebaseUser.getIdToken();
      await submitQrLoginDecision({
        backendUrl,
        sessionId,
        idToken,
        approve: true,
        rememberDevice,
      });
      setDoneState('approved');
      window.setTimeout(() => {
        onComplete('approved', rememberDevice);
      }, 900);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'დადასტურება ვერ მოხერხდა. სცადეთ თავიდან.'
      );
    } finally {
      setSubmitting(null);
    }
  };

  const handleReject = async () => {
    setSubmitting('reject');
    setError(null);
    try {
      const idToken = firebaseUser ? await firebaseUser.getIdToken().catch(() => undefined) : undefined;
      await submitQrLoginDecision({
        backendUrl,
        sessionId,
        idToken,
        approve: false,
        rememberDevice: false,
      });
      setDoneState('rejected');
      window.setTimeout(() => {
        onComplete('rejected', false);
      }, 700);
    } catch {
      onComplete('dismissed', false);
    } finally {
      setSubmitting(null);
    }
  };

  const handleSignInFirst = async () => {
    setSubmitting('signin');
    setError(null);
    try {
      await onSignInGoogle();
    } catch (err) {
      setError(
        formatFriendlyFirestoreOrAuthErrorKa(err, 'Google-ით შესვლა ვერ შესრულდა.')
      );
    } finally {
      setSubmitting(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={() => {
        if (!submitting) onComplete('dismissed');
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="QR შესვლის დადასტურება"
        data-testid="qr-approval-modal"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-t-3xl border border-[#EAE3DF] dark:border-[#322A26] bg-white dark:bg-[#1B1614] text-[#1E1B1E] dark:text-[#F5EFEA] p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#9E2A4A]/10 dark:bg-[#9E2A4A]/25 text-[#9E2A4A] dark:text-[#F4B6C9]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold leading-snug text-[#1E1B1E] dark:text-[#F5EFEA]">
                დაადასტურეთ შესვლა სხვა მოწყობილობაზე
              </h2>
              <p className="mt-0.5 text-xs text-[#756A6F] dark:text-[#C2B3AA]">
                ეკოNail · QR ავტორიზაცია
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={Boolean(submitting)}
            onClick={() => onComplete('dismissed')}
            aria-label="დახურვა"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#756A6F] dark:text-[#C2B3AA] hover:bg-[#F5F0ED] dark:hover:bg-[#251F1C] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {doneState === 'approved' ? (
          <div className="mt-5 rounded-2xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/45 p-5 text-center">
            <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-600 dark:text-emerald-400" />
            <p className="mt-2.5 text-sm font-bold text-emerald-900 dark:text-emerald-100">
              შესვლა დადასტურებულია
            </p>
            <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
              მეორე მოწყობილობა რამდენიმე წამში შევა ანგარიშში.
            </p>
          </div>
        ) : doneState === 'rejected' ? (
          <div className="mt-5 rounded-2xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900/50 p-5 text-center">
            <XCircle className="mx-auto h-8 w-8 text-stone-500 dark:text-stone-400" />
            <p className="mt-2.5 text-sm font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
              მოთხოვნა უარყოფილია
            </p>
          </div>
        ) : firebaseUser ? (
          <div className="mt-5 space-y-4">
            {/* Current signed-in account */}
            <div className="flex items-center gap-3 rounded-2xl border border-[#EAE3DF] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#14100E] px-4 py-3">
              {avatarSrc ? (
                <img
                  src={avatarSrc}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  onError={() => setPhotoBroken(true)}
                  className="h-10 w-10 shrink-0 rounded-full border border-[#9E2A4A]/25 object-cover"
                />
              ) : (
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#9E2A4A]/15 text-sm font-bold text-[#9E2A4A] dark:text-[#F4B6C9]">
                  {getClientInitials(displayName)}
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
                  {displayName}
                </p>
                <p className="truncate text-xs text-[#756A6F] dark:text-[#C2B3AA]">
                  {email || 'ავტორიზებული ანგარიში'}
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/35 px-4 py-3 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
              დაადასტურეთ მხოლოდ იმ შემთხვევაში, თუ თავად გახსენით <strong>ეკოNail</strong> მეორე
              ეკრანზე და დაასკანერეთ ეს QR კოდი.
            </div>

            {/* Remember device toggle (default OFF = temporary session) */}
            <button
              type="button"
              role="switch"
              aria-checked={rememberDevice}
              data-testid="qr-remember-device-toggle"
              onClick={() => setRememberDevice((v) => !v)}
              className="flex w-full items-center justify-between gap-3 rounded-2xl border border-[#EAE3DF] dark:border-[#322A26] bg-[#FAF8F6] dark:bg-[#14100E] px-4 py-3.5 text-left transition-colors hover:border-[#9E2A4A]/40 cursor-pointer"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#1E1B1E] dark:text-[#F5EFEA]">
                  ამ მოწყობილობის დამახსოვრება
                </p>
                <p className="mt-0.5 text-[11px] leading-snug text-[#756A6F] dark:text-[#C2B3AA]">
                  {rememberDevice
                    ? 'სესია შეინახება ამ ბრაუზერში გამოსვლამდე'
                    : 'დროებითი სესია, ტაბის დახურვისას გამოვა'}
                </p>
              </div>
              <span
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  rememberDevice
                    ? 'bg-[#9E2A4A] dark:bg-[#D66B88]'
                    : 'bg-[#D6CCC6] dark:bg-[#3D332E]'
                }`}
              >
                <span
                  className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
                    rememberDevice ? 'translate-x-5.5' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-200 [overflow-wrap:anywhere]"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                data-testid="qr-reject-btn"
                disabled={Boolean(submitting)}
                onClick={() => void handleReject()}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-4 py-2.5 text-xs font-bold text-[#574E52] dark:text-[#C2B3AA] hover:bg-[#F5F0ED] dark:hover:bg-[#322A26] transition-colors disabled:opacity-60 cursor-pointer"
              >
                {submitting === 'reject' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <X className="h-4 w-4" />
                )}
                <span>უარყოფა</span>
              </button>

              <button
                type="button"
                data-testid="qr-approve-btn"
                disabled={Boolean(submitting)}
                onClick={() => void handleApprove()}
                className="inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-[#9E2A4A] hover:bg-[#84203C] px-4 py-2.5 text-xs font-bold text-white transition-colors disabled:opacity-60 cursor-pointer"
              >
                {submitting === 'approve' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
                <span>{submitting === 'approve' ? 'მტკიცდება...' : 'დადასტურება'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            <p className="text-xs leading-relaxed text-[#574E52] dark:text-[#C2B3AA]">
              სხვა მოწყობილობაზე შესვლის დასადასტურებლად ჯერ გაიარეთ ავტორიზაცია ამ ტელეფონზე.
            </p>

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-200 [overflow-wrap:anywhere]"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={Boolean(submitting)}
                onClick={() => onComplete('dismissed')}
                className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#DED5D0] dark:border-[#3D332E] bg-white dark:bg-[#251F1C] px-4 py-2.5 text-xs font-semibold text-[#574E52] dark:text-[#C2B3AA] hover:bg-[#F5F0ED] dark:hover:bg-[#322A26] cursor-pointer"
              >
                გაუქმება
              </button>
              <button
                type="button"
                disabled={Boolean(submitting)}
                onClick={() => void handleSignInFirst()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#9E2A4A] hover:bg-[#84203C] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-60 cursor-pointer"
              >
                {submitting === 'signin' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <LogIn className="h-4 w-4" />
                )}
                <span>Google-ით შესვლა</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
