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
} from 'lucide-react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  calculateLateness,
  extractNisFromQr,
  formatIndonesianDate,
  getDayOperationalStatus,
  getJakartaNowParts,
  playScanBeep,
  renderWaTemplate,
  DEFAULT_WA_TEMPLATE_PRESENT,
  DEFAULT_WA_TEMPLATE_LATE,
} from '../lib/utils';
import { speakIndonesian } from '../lib/soundEffects';
import { sendAndLogWhatsApp } from '../lib/whatsappService';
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

interface ScanFeedback {
  type: 'success' | 'late' | 'duplicate' | 'error';
  title: string;
  detail: string;
  studentName?: string;
  nis?: string;
  className?: string;
  timeText?: string;
  waNote?: string;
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

  const studentByNis = useMemo(() => {
    const map = new Map<string, Student>();
    for (const s of students) {
      if (s.active) map.set(s.nis, s);
    }
    return map;
  }, [students]);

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

  const announceHolidayVoice = useCallback((reason: string) => {
    playScanBeep('error');
    speakIndonesian(
      `Mohon maaf, hari ini adalah hari libur, ${reason}. Pemindaian absensi tidak dapat dilakukan.`
    );
  }, []);

  useEffect(() => {
    if (opStatus.active) {
      holidaySpokenDateRef.current = '';
      return;
    }
    if (holidaySpokenDateRef.current !== nowParts.dateKey) {
      holidaySpokenDateRef.current = nowParts.dateKey;
      announceHolidayVoice(opStatus.reason);
    }
  }, [opStatus.active, opStatus.reason, nowParts.dateKey, announceHolidayVoice]);

  useEffect(() => {
    if (scanMode === 'usb') {
      usbInputRef.current?.focus();
    }
  }, [scanMode, opStatus.active]);

  const processScanCode = useCallback(
    async (rawCode: string, method: AttendanceMethod) => {
      const user = auth.currentUser;
      if (!user || processing) return;

      const freshNow = getJakartaNowParts();
      const freshOp = getDayOperationalStatus(freshNow.dateKey, holidays);
      if (!freshOp.active) {
        announceHolidayVoice(freshOp.reason);
        setFeedback({
          type: 'error',
          title: 'Hari Libur — Pemindaian Ditolak',
          detail: `Absensi tidak dibuka hari ini (${freshOp.reason}). Pemindaian siswa tidak dicatat ke sistem.`,
        });
        return;
      }

      const nis = extractNisFromQr(rawCode);
      if (!nis) {
        playScanBeep('error');
        speakIndonesian('Format kode QR tidak valid');
        setFeedback({
          type: 'error',
          title: 'Format QR Code Tidak Valid',
          detail: 'Kode yang dipindai tidak dikenali atau kosong.',
        });
        return;
      }

      const student = studentByNis.get(nis);
      if (!student) {
        playScanBeep('error');
        speakIndonesian('Data siswa tidak ditemukan');
        setFeedback({
          type: 'error',
          title: 'Siswa Tidak Ditemukan',
          detail: `NIS "${nis}" tidak terdaftar atau tidak aktif pada database siswa.`,
        });
        return;
      }

      const recordId = `${freshNow.dateKey}_${student.nis}`;
      setProcessing(true);

      try {
        // Double-check Firestore document atomically to prevent duplicate scan in the same session
        const ref = doc(db, 'attendance', recordId);
        const existingSnap = await getDoc(ref);
        if (existingSnap.exists()) {
          const existingData = existingSnap.data() as AttendanceRecord;
          playScanBeep('error');
          speakIndonesian(`Maaf, ${student.name} sudah absen hari ini`);
          setFeedback({
            type: 'duplicate',
            title: 'Sudah Absen Hari Ini',
            detail: `QR Code untuk ${student.name} sudah dipindai pukul ${existingData.timeText} WIB. Pemindaian ganda ditolak.`,
            studentName: student.name,
            nis: student.nis,
            className: student.className,
            timeText: existingData.timeText,
          });
          return;
        }

        const { status, lateMinutes } = calculateLateness(freshNow.timeText, settings.entryDeadline);

        await setDoc(ref, {
          dateKey: freshNow.dateKey,
          nis: student.nis,
          studentName: student.name,
          className: student.className,
          timeText: freshNow.timeText,
          status,
          lateMinutes,
          method,
          semester: settings.activeSemester,
          recordedByUid: user.uid,
          recordedByEmail: (user.email || '').toLowerCase(),
          scannedAt: serverTimestamp(),
        });

        let waNote = '';
        if (settings.waAutoOnScan && settings.waMode !== 'nonaktif') {
          const template =
            status === 'terlambat'
              ? settings.waTemplateLate || DEFAULT_WA_TEMPLATE_LATE
              : settings.waTemplatePresent || DEFAULT_WA_TEMPLATE_PRESENT;
          const message = renderWaTemplate(template, {
            nama: student.name,
            nis: student.nis,
            kelas: student.className,
            waktu: freshNow.timeText,
            tanggal: formatIndonesianDate(freshNow.dateKey),
            status: status === 'terlambat' ? 'TERLAMBAT' : 'TEPAT WAKTU',
            terlambat_menit: lateMinutes,
            sekolah: settings.schoolName,
          });

          const contact = studentContacts.get(student.nis);
          try {
            const res = await sendAndLogWhatsApp({
              dateKey: freshNow.dateKey,
              nis: student.nis,
              studentName: student.name,
              className: student.className,
              eventType: status === 'terlambat' ? 'terlambat' : 'hadir',
              phone: contact?.parentPhone || '',
              message,
              mode: settings.waMode,
              isAdmin: userRole === 'admin',
            });
            waNote =
              res.deliveryStatus === 'terkirim'
                ? 'Notifikasi WhatsApp terkirim.'
                : res.deliveryStatus === 'simulasi'
                  ? 'Notifikasi WhatsApp dicatat (mode simulasi).'
                  : res.deliveryStatus === 'menunggu'
                    ? 'Notifikasi masuk antrean pengiriman Admin.'
                    : `Notifikasi WA gagal: ${res.errorMessage || 'periksa nomor/gateway'}.`;
          } catch {
            waNote = 'Gagal mencatat log notifikasi WhatsApp.';
          }
        }

        if (status === 'terlambat') {
          playScanBeep('late');
          speakIndonesian(`${student.name}, tercatat terlambat ${lateMinutes} menit`);
          setFeedback({
            type: 'late',
            title: `Terlambat (${lateMinutes} menit)`,
            detail: `Tercatat pukul ${freshNow.timeText} WIB · Melewati batas ${settings.entryDeadline} WIB`,
            studentName: student.name,
            nis: student.nis,
            className: student.className,
            timeText: freshNow.timeText,
            waNote,
          });
        } else {
          playScanBeep('ok');
          speakIndonesian(`Terima kasih, ${student.name}, hadir tepat waktu`);
          setFeedback({
            type: 'success',
            title: 'Hadir Tepat Waktu',
            detail: `Tercatat pukul ${freshNow.timeText} WIB`,
            studentName: student.name,
            nis: student.nis,
            className: student.className,
            timeText: freshNow.timeText,
            waNote,
          });
        }
      } catch (error) {
        if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
          handleFirestoreError(error, OperationType.WRITE, `attendance/${recordId}`);
        }
        playScanBeep('error');
        speakIndonesian('Gagal menyimpan absensi');
        setFeedback({
          type: 'error',
          title: 'Gagal Menyimpan Absensi',
          detail: 'Pastikan siswa belum absen hari ini dan koneksi internet stabil.',
        });
      } finally {
        setProcessing(false);
        if (scanMode === 'usb') {
          window.setTimeout(() => usbInputRef.current?.focus(), 60);
        }
      }
    },
    [announceHolidayVoice, holidays, processing, scanMode, settings, studentByNis, studentContacts, userRole]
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
                Kolom input selalu siap menerima karakter dari USB scanner (otomatis mengirim saat scanner mengirimkan tombol Enter). Setiap QR hanya berlaku satu kali per hari.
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
            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchReport}
                onChange={(e) => setSearchReport(e.target.value)}
                placeholder="Cari nama, NIS, kelas..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20"
              />
            </div>
          </div>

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
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {sortedReport.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 px-4 text-center text-xs text-slate-500">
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
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
