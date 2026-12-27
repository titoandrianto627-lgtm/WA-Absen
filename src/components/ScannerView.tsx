import { useState, useEffect, useRef, useMemo, useCallback, type FormEvent } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  Camera,
  CameraOff,
  Keyboard,
  CalendarOff,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Search,
  Volume2,
  Trash2,
} from 'lucide-react';
import { deleteDoc, doc, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { getDayOperationalStatus, getJakartaNowParts } from '../lib/utils';
import {
  announceHolidayVoice,
  performAttendanceScan,
  type ScanFeedback,
} from '../lib/attendanceScan';
import { speakIndonesian } from '../lib/soundEffects';
import { ConfirmModal } from './ConfirmModal';
import type {
  AttendanceMethod,
  AttendanceRecord,
  Holiday,
  SchoolSettings,
  Student,
  StudentContact,
  UserRole,
} from '../types';

interface ScannerViewProps {
  settings: SchoolSettings;
  students: Student[];
  studentContacts: Map<string, StudentContact>;
  todayAttendance: AttendanceRecord[];
  holidays: Holiday[];
  userRole: UserRole;
}

export function ScannerView({
  settings,
  students,
  studentContacts,
  todayAttendance,
  holidays,
  userRole,
}: ScannerViewProps) {
  const [scanMode, setScanMode] = useState<'usb' | 'camera'>('usb');
  const [usbValue, setUsbValue] = useState('');
  const [searchReport, setSearchReport] = useState('');
  const [processing, setProcessing] = useState(false);
  const [feedback, setFeedback] = useState<ScanFeedback | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [nowParts, setNowParts] = useState(() => getJakartaNowParts());
  const [deleteTarget, setDeleteTarget] = useState<AttendanceRecord | null>(null);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4000);
  };

  const handleDeleteOneAttendance = async () => {
    if (!deleteTarget || userRole !== 'admin') return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'attendance', deleteTarget.id));
      if (feedback?.nis === deleteTarget.nis) {
        setFeedback(null);
      }
      speakIndonesian(`Absensi ${deleteTarget.studentName} hari ini telah dihapus`);
      showToast(
        'ok',
        `Absensi ${deleteTarget.studentName} (${deleteTarget.nis}) dihapus. Siswa bisa scan ulang sekarang.`
      );
      setDeleteTarget(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `attendance/${deleteTarget.id}`);
      showToast('err', 'Gagal menghapus data absensi siswa.');
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteAllTodayAttendance = async () => {
    if (userRole !== 'admin' || todayAttendance.length === 0) return;
    setDeleting(true);
    try {
      const chunkSize = 200;
      for (let i = 0; i < todayAttendance.length; i += chunkSize) {
        const batch = writeBatch(db);
        const slice = todayAttendance.slice(i, i + chunkSize);
        for (const rec of slice) {
          batch.delete(doc(db, 'attendance', rec.id));
        }
        await batch.commit();
      }
      setFeedback(null);
      setDeleteAllOpen(false);
      speakIndonesian('Semua data absensi hari ini berhasil dihapus');
      showToast(
        'ok',
        `Seluruh ${todayAttendance.length} data absensi hari ini dihapus. Semua siswa dapat scan ulang.`
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'attendance');
      showToast('err', 'Gagal menghapus seluruh data absensi hari ini.');
    } finally {
      setDeleting(false);
    }
  };

  const usbInputRef = useRef<HTMLInputElement>(null);
  const html5QrRef = useRef<Html5Qrcode | null>(null);
  const lastScannedRef = useRef<{ code: string; at: number }>({ code: '', at: 0 });
  const holidaySpokenDateRef = useRef<string>('');

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowParts(getJakartaNowParts());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const opStatus = useMemo(
    () => getDayOperationalStatus(nowParts.dateKey, holidays),
    [nowParts.dateKey, holidays]
  );

  const stopCamera = useCallback(async () => {
    if (html5QrRef.current) {
      try {
        if (html5QrRef.current.isScanning) {
          await html5QrRef.current.stop();
        }
        await html5QrRef.current.clear();
      } catch {
        // Ignore cleanup errors
      }
      html5QrRef.current = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (!opStatus.active && cameraActive) {
      void stopCamera();
    }
  }, [opStatus.active, cameraActive, stopCamera]);

  useEffect(() => {
    if (opStatus.active) {
      holidaySpokenDateRef.current = '';
      return;
    }
    if (holidaySpokenDateRef.current !== nowParts.dateKey) {
      holidaySpokenDateRef.current = nowParts.dateKey;
      announceHolidayVoice(opStatus.reason);
    }
  }, [opStatus.active, opStatus.reason, nowParts.dateKey]);

  useEffect(() => {
    if (scanMode === 'usb') {
      usbInputRef.current?.focus();
    }
  }, [scanMode, opStatus.active]);

  const processScanCode = useCallback(
    async (rawCode: string, method: AttendanceMethod) => {
      if (processing) return;
      setProcessing(true);
      try {
        const result = await performAttendanceScan({
          rawCode,
          method,
          settings,
          students,
          studentContacts,
          holidays,
          userRole,
        });
        if (result) setFeedback(result);
      } finally {
        setProcessing(false);
        if (scanMode === 'usb') {
          window.setTimeout(() => usbInputRef.current?.focus(), 60);
        }
      }
    },
    [holidays, processing, scanMode, settings, studentContacts, students, userRole]
  );

  const handleUsbSubmit = (e: FormEvent) => {
    e.preventDefault();
    const val = usbValue.trim();
    setUsbValue('');
    if (!val) return;
    void processScanCode(val, 'qr_usb');
  };

  const startCamera = async () => {
    setCameraError(null);
    if (!opStatus.active) {
      announceHolidayVoice(opStatus.reason);
      setFeedback({
        type: 'error',
        title: 'Hari Libur — Pemindaian Ditolak',
        detail: `Absensi tidak dibuka hari ini (${opStatus.reason}). Kamera scanner tidak diaktifkan.`,
      });
      setCameraError(`Scanner dinonaktifkan: ${opStatus.reason}`);
      return;
    }

    try {
      await stopCamera();
      const scanner = new Html5Qrcode('sapa-maja-qr-reader');
      html5QrRef.current = scanner;
      await scanner.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 240, height: 240 },
        },
        (decodedText) => {
          const nowTs = Date.now();
          if (
            lastScannedRef.current.code === decodedText &&
            nowTs - lastScannedRef.current.at < 3000
          ) {
            return;
          }
          lastScannedRef.current = { code: decodedText, at: nowTs };
          void processScanCode(decodedText, 'qr_camera');
        },
        () => {
          // Ignore per-frame decode errors
        }
      );
      setCameraActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      setCameraError(
        msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')
          ? 'Izin kamera ditolak. Izinkan akses kamera pada browser untuk menggunakan mode kamera, atau gunakan USB Scanner.'
          : 'Kamera perangkat tidak tersedia atau sedang digunakan aplikasi lain. Gunakan mode USB Scanner sebagai alternatif.'
      );
      setCameraActive(false);
    }
  };

  const sortedReport = useMemo(() => {
    const q = searchReport.trim().toLowerCase();
    return [...todayAttendance]
      .filter((r) => {
        if (!q) return true;
        return (
          r.nis.toLowerCase().includes(q) ||
          r.studentName.toLowerCase().includes(q) ||
          r.className.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        const tA = a.scannedAt?.toMillis() || 0;
        const tB = b.scannedAt?.toMillis() || 0;
        if (tB !== tA) return tB - tA;
        return b.timeText.localeCompare(a.timeText);
      });
  }, [todayAttendance, searchReport]);

  return (
    <div className="space-y-6">
      {!opStatus.active && (
        <div className="flex flex-wrap items-start justify-between gap-3.5 px-5 py-4 bg-red-50 border border-red-200 rounded-xl text-red-900">
          <div className="flex items-start gap-3.5 min-w-0 flex-1">
            <CalendarOff className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold">Scanner Otomatis Dinonaktifkan (Hari Libur)</p>
              <p className="text-xs text-red-800 mt-0.5">
                Hari ini ({nowParts.readableDate}) adalah <span className="font-semibold">{opStatus.reason}</span>. Jika siswa mencoba memindai kartu QR melalui USB scanner atau kamera, sistem akan menolak dan memberi peringatan suara manusia.
              </p>
            </div>
          </div>
          <button
            type="button"
            data-sound="none"
            onClick={() => announceHolidayVoice(opStatus.reason)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-red-800 bg-white border border-red-300 hover:bg-red-100 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <Volume2 className="w-3.5 h-3.5" />
            Putar Peringatan Suara
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Scanner Controls */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0F2942]">Pemindaian QR Code</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Batas tepat waktu <span className="font-mono font-medium">{settings.entryDeadline} WIB</span> · Waktu kini{' '}
                <span className="font-mono font-medium tabular-nums">{nowParts.timeText}</span>
              </p>
            </div>
          </div>

          {/* Mode Segmented Control */}
          <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => {
                void stopCamera();
                setScanMode('usb');
              }}
              className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                scanMode === 'usb'
                  ? 'bg-white text-[#0F2942] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5" />
              USB Scanner
            </button>
            <button
              type="button"
              onClick={() => setScanMode('camera')}
              className={`inline-flex items-center justify-center gap-2 py-2 px-3 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                scanMode === 'camera'
                  ? 'bg-white text-[#0F2942] shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              Kamera Perangkat
            </button>
          </div>

          {scanMode === 'usb' ? (
            <form onSubmit={handleUsbSubmit} className="space-y-4">
              <div>
                <label htmlFor="usb-scanner-input" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Arahkan USB QR/Barcode Scanner atau ketik NIS / kode QR
                </label>
                <input
                  id="usb-scanner-input"
                  ref={usbInputRef}
                  type="text"
                  value={usbValue}
                  onChange={(e) => setUsbValue(e.target.value)}
                  disabled={processing}
                  placeholder={
                    opStatus.active
                      ? 'Contoh: SAPAMAJA:26001 atau 26001'
                      : 'Hari libur — jika discan akan berbunyi peringatan suara'
                  }
                  autoComplete="off"
                  className="w-full px-4 py-3 text-sm font-mono bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/25 focus:border-[#0F2942] disabled:opacity-60 disabled:bg-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={processing || (opStatus.active && !usbValue.trim())}
                className={`w-full py-2.5 px-4 text-sm font-semibold text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                  opStatus.active ? 'bg-[#0F2942] hover:bg-[#163A5C]' : 'bg-red-700 hover:bg-red-800'
                }`}
              >
                {processing
                  ? 'Memproses Absensi...'
                  : opStatus.active
                    ? 'Catat Kehadiran'
                    : 'Coba Scan (Hari Libur — Uji Suara)'}
              </button>
              <p className="text-xs text-slate-500 leading-relaxed">
                USB QR Scanner aktif otomatis di seluruh halaman aplikasi (tidak harus membuka menu Scanner terlebih dahulu). Setiap QR hanya berlaku satu kali per hari.
              </p>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="relative overflow-hidden rounded-lg border border-slate-300 bg-slate-950 min-h-[260px] flex items-center justify-center">
                <div id="sapa-maja-qr-reader" className="w-full" />
                {!cameraActive && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-slate-300">
                    <Camera className="w-10 h-10 mb-3 text-slate-400" />
                    <p className="text-sm font-medium text-white">Kamera belum diaktifkan</p>
                    <p className="text-xs text-slate-400 mt-1 max-w-xs">
                      Klik tombol di bawah untuk mulai memindai QR Code kartu pelajar melalui kamera.
                    </p>
                  </div>
                )}
              </div>

              {cameraError && (
                <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
                  {cameraError}
                </div>
              )}

              {!cameraActive ? (
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  disabled={processing}
                  className={`w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white rounded-lg transition-colors cursor-pointer disabled:opacity-50 ${
                    opStatus.active ? 'bg-[#0F2942] hover:bg-[#163A5C]' : 'bg-red-700 hover:bg-red-800'
                  }`}
                >
                  <Camera className="w-4 h-4" />
                  {opStatus.active ? 'Aktifkan Kamera Scanner' : 'Kamera Ditutup (Hari Libur)'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void stopCamera()}
                  className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg transition-colors cursor-pointer"
                >
                  <CameraOff className="w-4 h-4" />
                  Matikan Kamera
                </button>
              )}
            </div>
          )}

          {/* Scan Feedback Result */}
          {feedback && (
            <div
              className={`rounded-lg border p-4 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : feedback.type === 'late'
                    ? 'bg-amber-50 border-amber-200 text-amber-950'
                    : 'bg-red-50 border-red-200 text-red-950'
              }`}
            >
              <div className="flex items-start gap-3">
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                ) : feedback.type === 'late' || feedback.type === 'duplicate' ? (
                  <AlertTriangle
                    className={`w-5 h-5 shrink-0 mt-0.5 ${
                      feedback.type === 'late' ? 'text-amber-700' : 'text-red-700'
                    }`}
                  />
                ) : (
                  <XCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{feedback.title}</p>
                  {feedback.studentName && (
                    <p className="text-sm font-medium mt-0.5">
                      {feedback.studentName} · <span className="font-mono text-xs">{feedback.nis}</span> · {feedback.className}
                    </p>
                  )}
                  <p className="text-xs mt-1 opacity-90">{feedback.detail}</p>
                  {feedback.waNote && (
                    <p className="text-xs mt-1.5 pt-1.5 border-t border-current/15 opacity-85">
                      {feedback.waNote}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Live Report Table (Newest First) */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#0F2942]">Live Report Kehadiran</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {todayAttendance.length} siswa tercatat hari ini ({nowParts.dateKey}) · Terbaru paling atas
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:flex-initial sm:w-52">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchReport}
                  onChange={(e) => setSearchReport(e.target.value)}
                  placeholder="Cari nama, NIS, kelas..."
                  className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20"
                />
              </div>
              {userRole === 'admin' && (
                <button
                  type="button"
                  disabled={todayAttendance.length === 0 || deleting}
                  onClick={() => setDeleteAllOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Hapus Semua
                </button>
              )}
            </div>
          </div>

          {toast && (
            <div
              className={`mx-5 mt-4 px-3.5 py-2.5 text-xs font-medium rounded-lg border ${
                toast.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-800'
              }`}
            >
              {toast.text}
            </div>
          )}

          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 sticky top-0 z-10">
                <tr className="text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 whitespace-nowrap">NIS</th>
                  <th className="py-3 px-4 whitespace-nowrap">Nama Siswa</th>
                  <th className="py-3 px-4 whitespace-nowrap">Kelas</th>
                  <th className="py-3 px-4 whitespace-nowrap">Waktu Scan</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 whitespace-nowrap">Metode</th>
                  {userRole === 'admin' && (
                    <th className="py-3 px-4 whitespace-nowrap text-right">Aksi</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {sortedReport.length === 0 ? (
                  <tr>
                    <td
                      colSpan={userRole === 'admin' ? 7 : 6}
                      className="py-12 px-4 text-center text-xs text-slate-500"
                    >
                      {todayAttendance.length === 0
                        ? 'Belum ada data pemindaian untuk hari ini. Mulai pindai QR Code pada panel kiri.'
                        : 'Tidak ada data yang cocok dengan kata kunci pencarian.'}
                    </td>
                  </tr>
                ) : (
                  sortedReport.map((rec) => (
                    <tr key={rec.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                        {rec.nis}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                        {rec.studentName}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {rec.className}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                        {rec.timeText}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-semibold whitespace-nowrap">
                        {rec.status === 'terlambat' ? (
                          <span className="text-amber-700">Terlambat (+{rec.lateMinutes} mnt)</span>
                        ) : (
                          <span className="text-emerald-700">Tepat Waktu</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                        {rec.method === 'qr_camera'
                          ? 'Kamera'
                          : rec.method === 'manual_admin'
                            ? 'Manual Admin'
                            : 'USB Scanner'}
                      </td>
                      {userRole === 'admin' && (
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(rec)}
                            disabled={deleting}
                            title={`Hapus absen ${rec.studentName}`}
                            aria-label={`Hapus absen ${rec.studentName}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 hover:bg-red-50 border border-transparent hover:border-red-200 rounded-md transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Hapus
                          </button>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Absensi Siswa Hari Ini?"
        description={`Data absensi ${deleteTarget?.studentName || ''} (NIS ${deleteTarget?.nis || ''}, pukul ${deleteTarget?.timeText || ''} WIB) akan dihapus agar siswa dapat mencoba scan QR dan notifikasi WA kembali.`}
        confirmLabel="Hapus Absen"
        loading={deleting}
        onConfirm={handleDeleteOneAttendance}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmModal
        open={deleteAllOpen}
        title="Hapus Semua Absensi Hari Ini?"
        description={`Tindakan ini akan menghapus seluruh ${todayAttendance.length} catatan kehadiran tanggal ${nowParts.dateKey} sehingga semua siswa bisa melakukan scan QR ulang untuk uji coba.`}
        confirmLabel="Hapus Semua Absen"
        requireText="HAPUS"
        loading={deleting}
        onConfirm={handleDeleteAllTodayAttendance}
        onClose={() => setDeleteAllOpen(false)}
      />
    </div>
  );
}
