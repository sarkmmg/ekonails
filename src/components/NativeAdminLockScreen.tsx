import React from 'react';
import { Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { EkoLogo } from './EkoLogo';

interface NativeAdminLockScreenProps {
  /** True while Firebase Auth or admin whitelist verification is loading */
  loading: boolean;
  /** True while the Google Sign-In sheet is currently open/signing in */
  isSigningIn: boolean;
  /** Georgian error message (e.g. unauthorized Google account) */
  errorMessage: string | null;
  /** Trigger native Google Sign-In (`@capgo/capacitor-social-login`) */
  onConnectGoogle: () => void;
}

/**
 * Strict Admin Google Sign-In Lock Screen exclusively for the native Android APK.
 * Renders BEFORE any admin UI, data, navigation, or Firestore subscriptions mount.
 * Contains strictly ONE action ("Google-ით დაკავშირება") — zero registration, zero guest mode,
 * zero close/dismiss button, zero public site toggle.
 */
export const NativeAdminLockScreen: React.FC<NativeAdminLockScreenProps> = ({
  loading,
  isSigningIn,
  errorMessage,
  onConnectGoogle,
}) => {
  return (
    <div className="fixed inset-0 z-[9999] min-h-screen w-full flex items-center justify-center p-5 bg-[#120D10] overflow-hidden select-none">
      {/* Subtle ambient luxury burgundy / rose-gold glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 -left-24 w-96 h-96 rounded-full bg-[#7A1E3E]/35 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-32 -right-24 w-96 h-96 rounded-full bg-[#C98A9C]/20 blur-3xl"
      />

      {loading ? (
        <div className="relative z-10 flex flex-col items-center gap-5 text-center">
          <div className="p-2 rounded-3xl bg-white/10 backdrop-blur-xl border border-white/15 shadow-2xl flex items-center justify-center">
            <EkoLogo variant="public" className="w-16 h-16" />
          </div>
          <div className="flex items-center gap-2.5 text-sm font-semibold text-[#F4E3E8]/90">
            <Loader2 className="w-4 h-4 animate-spin text-[#E6A4B8]" />
            <span>ავტორიზაციის შემოწმება...</span>
          </div>
        </div>
      ) : (
        <div className="relative z-10 w-full max-w-sm rounded-3xl bg-white/[0.08] backdrop-blur-2xl border border-white/15 shadow-[0_24px_70px_rgba(0,0,0,0.65)] p-7 sm:p-8 text-center">
          <div className="mx-auto w-fit p-1.5 rounded-2xl bg-white/10 border border-white/20 shadow-lg flex items-center justify-center mb-5">
            <EkoLogo variant="public" className="w-14 h-14" />
          </div>

          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-[#F2C9D6] mb-3">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>დაცული ადმინ-წვდომა</span>
          </div>

          <h1 className="text-xl font-extrabold tracking-tight text-white">
            ეკოNail · ადმინ-პანელი
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#E7D4DA]/85">
            წვდომა დაცულია. გასაგრძელებლად დააკავშირეთ ავტორიზებული Google ანგარიში.
          </p>

          {errorMessage && (
            <div
              role="alert"
              className="mt-5 w-full max-w-full rounded-2xl bg-red-500/15 border border-red-400/40 px-4 py-3 text-left flex items-start gap-2.5 text-xs font-semibold text-red-200 break-words"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 text-red-300 mt-0.5" />
              <span className="min-w-0 leading-relaxed">{errorMessage}</span>
            </div>
          )}

          <button
            type="button"
            disabled={isSigningIn}
            onClick={onConnectGoogle}
            className="mt-6 w-full min-h-[52px] px-5 py-3.5 rounded-2xl bg-white text-[#1C1418] hover:bg-[#FAF1F4] active:scale-[0.99] font-bold text-sm shadow-xl transition-all flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {isSigningIn ? (
              <>
                <Loader2 className="w-5 h-5 animate-spin text-[#6B1D3A]" />
                <span>მიმდინარეობს დაკავშირება...</span>
              </>
            ) : (
              <>
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96z"
                  />
                </svg>
                <span>Google-ით დაკავშირება</span>
              </>
            )}
          </button>
        </div>
      )}
    </div>
  );
};
