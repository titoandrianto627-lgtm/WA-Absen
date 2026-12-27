import { useState } from 'react';
import { LogOut, ShieldAlert } from 'lucide-react';
import { BOOTSTRAPPED_ADMIN_EMAIL } from '../lib/utils';

const SAPA_MAJA_LOGO_URL = '/assets/aistudio/SAPA_MAJA__Absensi_QR_Camp_ernik_808d030c.png';

interface LoginViewProps {
  loading: boolean;
  errorMessage?: string | null;
  unauthorizedEmail?: string | null;
  onGoogleLogin: () => Promise<void>;
  onSignOut: () => Promise<void>;
}

export function LoginView({
  loading,
  errorMessage,
  unauthorizedEmail,
  onGoogleLogin,
  onSignOut,
}: LoginViewProps) {
  const [logoFailed, setLogoFailed] = useState(false);

  return (
    <div className="min-h-screen w-full bg-[#080B0F] grid grid-cols-1 lg:grid-cols-12">
      {/* Left Full-Height Official SAPA MAJA Visual Panel */}
      <div className="relative hidden lg:flex lg:col-span-7 min-h-screen flex-col justify-between bg-gradient-to-b from-white via-[#F4F9FF] to-[#E6F1FF] p-8 xl:p-12 overflow-hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="font-display font-bold text-xl tracking-tight text-[#0A2B5E]">
              SAPA MAJA
            </span>
            <span className="text-[11px] font-bold bg-[#0A2B5E] text-white rounded-md px-2 py-0.5">
              QR
            </span>
          </div>
          <span className="text-xs font-semibold text-[#0A2B5E]/70">
            TP 2026/2027
          </span>
        </div>

        <div className="flex-1 flex items-center justify-center py-6">
          {!logoFailed ? (
            <img
              src={SAPA_MAJA_LOGO_URL}
              alt="Logo SAPA MAJA — SMA Negeri 1 Majalaya Karawang"
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              className="w-full max-w-[680px] h-auto max-h-[64vh] object-contain drop-shadow-[0_18px_40px_rgba(10,43,94,0.16)] animate-float-soft"
            />
          ) : (
            <div className="text-center">
              <p className="font-display text-4xl font-bold text-[#0A2B5E]">SAPA MAJA</p>
              <p className="text-sm text-slate-600 mt-1">SMAN 1 Majalaya Kab. Karawang</p>
            </div>
          )}
        </div>

        <div className="space-y-3.5">
          {/* Animated gradient accent divider */}
          <div className="h-[3px] w-full rounded-full bg-gradient-to-r from-[#0A2B5E] via-[#10B981] to-[#F59E0B] animate-shimmer-bar opacity-90" />

          <div className="space-y-1.5">
            <p className="animate-text-reveal font-display text-base xl:text-[17px] font-semibold text-[#0F2942] leading-snug tracking-tight">
              Sistem Absensi Pelajar Berbasis{' '}
              <span className="font-extrabold bg-gradient-to-r from-[#1D4ED8] via-[#0EA5E9] to-[#4F46E5] animate-gradient-text">
                QR Code
              </span>{' '}
              dan Notifikasi{' '}
              <span className="font-extrabold bg-gradient-to-r from-[#059669] via-[#10B981] to-[#0D9488] animate-gradient-text">
                WhatsApp Orang Tua
              </span>
            </p>
            <p className="animate-text-reveal-delay-1 font-display text-lg xl:text-xl font-extrabold tracking-tight bg-gradient-to-r from-[#0A2B5E] via-[#1D4ED8] to-[#D97706] animate-gradient-text inline-block">
              SMA Negeri 1 Majalaya Karawang
            </p>
          </div>

          <div className="animate-text-reveal-delay-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-semibold text-[#0A2B5E]/75">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              NPSN <span className="font-mono font-bold text-[#0A2B5E]">69915810</span>
            </span>
            <span className="text-[#0A2B5E]/30">•</span>
            <span>Negeri</span>
            <span className="text-[#0A2B5E]/30">•</span>
            <span className="text-amber-700 font-bold">Akreditasi B</span>
          </div>
        </div>
      </div>

      {/* Right Full-Height Dark Authentication Panel */}
      <div className="lg:col-span-5 min-h-screen flex flex-col justify-center items-center px-6 py-12 sm:px-10 bg-[#080B0F] text-center text-white">
        <div className="w-full max-w-sm flex flex-col items-center">
          {/* Official SAPA MAJA Logo (shown on mobile/tablet where left panel is hidden) */}
          {!logoFailed ? (
            <div className="lg:hidden w-full max-w-[290px] bg-white rounded-2xl px-3.5 py-2.5 mb-7 shadow-[0_10px_30px_-10px_rgba(255,255,255,0.2)]">
              <img
                src={SAPA_MAJA_LOGO_URL}
                alt="Logo SAPA MAJA — SMA Negeri 1 Majalaya Karawang"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="w-full h-auto max-h-[126px] object-contain mx-auto"
              />
            </div>
          ) : (
            <div className="lg:hidden mb-6">
              <p className="font-display text-2xl font-bold tracking-tight text-white">
                SAPA MAJA
              </p>
              <p className="text-xs text-slate-400 mt-0.5">
                SMAN 1 Majalaya Kab. Karawang
              </p>
            </div>
          )}

              {unauthorizedEmail ? (
                <div className="w-full text-left rounded-2xl border border-red-500/35 bg-red-950/45 p-5">
                  <div className="flex items-start gap-3 mb-3">
                    <div className="w-9 h-9 rounded-lg bg-red-500/20 text-red-300 flex items-center justify-center shrink-0">
                      <ShieldAlert className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold text-white">Akses Akun Dibatasi</h2>
                      <p className="text-xs text-red-200/80 mt-0.5">
                        Akun Google belum terdaftar pada sistem.
                      </p>
                    </div>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed mb-2">
                    Akun <span className="font-mono font-semibold text-white break-all">{unauthorizedEmail}</span> tidak memiliki izin Admin maupun Petugas Piket.
                  </p>
                  <p className="text-[11px] text-slate-400 leading-relaxed mb-5">
                    Hubungi Administrator sekolah (<span className="font-mono text-slate-200">{BOOTSTRAPPED_ADMIN_EMAIL}</span>) untuk mendaftarkan akun Anda di menu Pengaturan.
                  </p>
                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-5 text-sm font-semibold text-white bg-red-600 hover:bg-red-500 rounded-full transition-colors cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Keluar & Ganti Akun Google
                  </button>
                </div>
              ) : (
                <>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                    Selamat Datang
                  </h1>
                  <p className="mt-2 text-sm text-slate-400 leading-relaxed max-w-xs">
                    Masuk menggunakan akun Google terdaftar untuk mengakses dashboard absensi.
                  </p>

                  {errorMessage && (
                    <div className="w-full mt-5 px-4 py-3 text-xs text-red-200 bg-red-950/60 border border-red-500/35 rounded-xl text-left">
                      {errorMessage}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void onGoogleLogin()}
                    disabled={loading}
                    className="mt-7 w-full inline-flex items-center justify-center gap-3 py-3 px-6 text-sm font-semibold text-white bg-gradient-to-b from-[#262C36] to-[#12161C] hover:from-[#303744] hover:to-[#181D26] border border-white/25 hover:border-white/40 rounded-full shadow-[0_8px_24px_-8px_rgba(0,0,0,0.9)] transition-all cursor-pointer disabled:opacity-60"
                  >
                    <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
                      <svg viewBox="0 0 24 24" className="w-3.5 h-3.5">
                        <path
                          fill="#4285F4"
                          d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                        />
                        <path
                          fill="#34A853"
                          d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                        />
                        <path
                          fill="#FBBC05"
                          d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                        />
                        <path
                          fill="#EA4335"
                          d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                        />
                      </svg>
                    </span>
                    {loading ? 'Memverifikasi akun...' : 'Lanjutkan dengan Google'}
                  </button>

                  <div className="mt-7 w-full pt-5 border-t border-white/10 text-xs text-slate-400 space-y-1.5">
                    <p>
                      Akses khusus <span className="text-slate-200 font-medium">Admin</span> &{' '}
                      <span className="text-slate-200 font-medium">Petugas Piket</span> terdaftar.
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Kepala Sekolah: Dr. Ratih Komala, M.Pd. · TP 2026/2027
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>
    </div>
  );
}
