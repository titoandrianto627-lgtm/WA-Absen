import * as XLSX from 'xlsx';
import type { Holiday, SchoolSettings } from '../types';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'titoandrianto627@gmail.com';
export const DEFAULT_CREST_URL = '/src/assets/images/sman1_majalaya_crest_1798338472017.jpg';
export const LOGIN_CAMPUS_URL = '/src/assets/images/campus_majalaya_morning_1798338472700.jpg';

export const WA_ONE_WAY_FOOTER =
  '\n\n_Pesan ini dikirim otomatis satu arah oleh sistem SAPA MAJA. Mohon tidak membalas ke nomor ini._';

export const DEFAULT_WA_TEMPLATE_PRESENT =
  'Assalamualaikum Bapak/Ibu. Informasikan bahwa ananda {nama} (NIS {nis}, kelas {kelas}) telah hadir TEPAT WAKTU di {sekolah} pada {tanggal} pukul {waktu} WIB. Terima kasih.' +
  WA_ONE_WAY_FOOTER;

export const DEFAULT_WA_TEMPLATE_LATE =
  'Assalamualaikum Bapak/Ibu. Informasikan bahwa ananda {nama} (NIS {nis}, kelas {kelas}) hadir TERLAMBAT {terlambat_menit} menit di {sekolah} pada {tanggal} pukul {waktu} WIB. Mohon perhatian dan pembinaannya.' +
  WA_ONE_WAY_FOOTER;

export const DEFAULT_WA_TEMPLATE_ABSENT =
  'Assalamualaikum Bapak/Ibu. Berdasarkan data {sekolah} tanggal {tanggal} hingga batas waktu absensi, ananda {nama} (NIS {nis}, kelas {kelas}) belum tercatat melakukan absensi QR Code. Untuk konfirmasi, silakan hubungi wali kelas secara langsung.' +
  WA_ONE_WAY_FOOTER;

export const DEFAULT_SETTINGS: SchoolSettings = {
  schoolName: 'SMAN 1 MAJALAYA KAB. KARAWANG',
  npsn: '69915810',
  statusAccreditation: 'Negeri / Akreditasi B',
  principalName: 'Dr. Ratih Komala, M.Pd.',
  academicYear: '2026/2027',
  activeSemester: 'Ganjil',
  address: 'Jl. Raya Majalaya, Kec. Majalaya, Kab. Karawang, Jawa Barat',
  entryDeadline: '07:00',
  absentCutoff: '09:00',
  schoolLogoUrl: DEFAULT_CREST_URL,
  adminDisplayName: 'Administrator SAPA MAJA',
  adminPhotoUrl: '',
  waMode: 'simulasi',
  waAutoOnScan: true,
  waAutoOnAbsent: false,
  waTemplatePresent: DEFAULT_WA_TEMPLATE_PRESENT,
  waTemplateLate: DEFAULT_WA_TEMPLATE_LATE,
  waTemplateAbsent: DEFAULT_WA_TEMPLATE_ABSENT,
};

export function emailToKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_');
}

export function sanitizeNis(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 32);
}

export function extractNisFromQr(rawText: string): string {
  const cleaned = rawText.trim();
  if (!cleaned) return '';
  if (cleaned.toUpperCase().startsWith('SAPAMAJA:')) {
    return sanitizeNis(cleaned.slice(9));
  }
  return sanitizeNis(cleaned);
}

export function getJakartaNowParts(now: Date = new Date()): {
  dateKey: string;
  timeText: string;
  monthKey: string;
  dayOfWeek: number; // 0 = Sun, 6 = Sat
  readableDate: string;
} {
  const dateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const timeFmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const readableFmt = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const dateKey = dateFmt.format(now); // YYYY-MM-DD
  const rawTime = timeFmt.format(now); // HH:mm:ss
  const timeText = rawTime.startsWith('24:') ? `00${rawTime.slice(2)}` : rawTime;
  const [y, m, d] = dateKey.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));

  return {
    dateKey,
    timeText,
    monthKey: dateKey.slice(0, 7),
    dayOfWeek: utcDate.getUTCDay(),
    readableDate: readableFmt.format(now),
  };
}

export function getMonthDays(monthKey: string): {
  dateKey: string;
  dayNumber: number;
  dayOfWeek: number;
  dayShort: string;
}[] {
  const [year, month] = monthKey.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const shortNames = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const result = [];
  for (let day = 1; day <= daysInMonth; day++) {
    const dt = new Date(Date.UTC(year, month - 1, day));
    const dayOfWeek = dt.getUTCDay();
    const dateKey = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    result.push({
      dateKey,
      dayNumber: day,
      dayOfWeek,
      dayShort: shortNames[dayOfWeek],
    });
  }
  return result;
}

export function formatMonthLabel(monthKey: string): string {
  const [year, month] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat('id-ID', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function formatIndonesianDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function isWeekendDate(dateKey: string): boolean {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return false;
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow === 0 || dow === 6;
}

export function findHolidayForDate(dateKey: string, holidays: Holiday[]): Holiday | undefined {
  return holidays.find((h) => dateKey >= h.startDate && dateKey <= h.endDate);
}

export function getDayOperationalStatus(
  dateKey: string,
  holidays: Holiday[]
): { active: boolean; reason: string; isHoliday: boolean; isWeekend: boolean } {
  const holiday = findHolidayForDate(dateKey, holidays);
  if (holiday) {
    return {
      active: false,
      reason: `Libur Sekolah: ${holiday.label}`,
      isHoliday: true,
      isWeekend: false,
    };
  }
  if (isWeekendDate(dateKey)) {
    const [y, m, d] = dateKey.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return {
      active: false,
      reason: dow === 0 ? 'Hari Minggu (Libur Akhir Pekan)' : 'Hari Sabtu (Libur Akhir Pekan)',
      isHoliday: false,
      isWeekend: true,
    };
  }
  return {
    active: true,
    reason: 'Hari Efektif Sekolah',
    isHoliday: false,
    isWeekend: false,
  };
}

export function timeToMinutes(hhmmOrSs: string): number {
  const parts = hhmmOrSs.split(':').map(Number);
  return (parts[0] || 0) * 60 + (parts[1] || 0);
}

export function calculateLateness(
  timeText: string,
  entryDeadline: string
): { status: 'tepat_waktu' | 'terlambat'; lateMinutes: number } {
  const scanParts = timeText.split(':').map(Number);
  const scanTotalSec = (scanParts[0] || 0) * 3600 + (scanParts[1] || 0) * 60 + (scanParts[2] || 0);
  const deadParts = entryDeadline.split(':').map(Number);
  const deadlineTotalSec = (deadParts[0] || 7) * 3600 + (deadParts[1] || 0) * 60 + 59; // grace up to :59 of deadline minute

  if (scanTotalSec <= deadlineTotalSec) {
    return { status: 'tepat_waktu', lateMinutes: 0 };
  }
  const lateMin = Math.min(600, Math.max(1, Math.ceil((scanTotalSec - deadlineTotalSec) / 60)));
  return { status: 'terlambat', lateMinutes: lateMin };
}

export function getSanctionCategory(totalLateMinutes: number, lateCount: number): {
  level: 'Ringan' | 'Sedang' | 'Berat';
  action: string;
  colorClass: string;
} {
  if (totalLateMinutes > 45 || lateCount >= 3) {
    return {
      level: 'Berat',
      action: 'Panggilan Orang Tua & Pembinaan Guru BK',
      colorClass: 'text-red-700 bg-red-50 border-red-200',
    };
  }
  if (totalLateMinutes > 15 || lateCount >= 2) {
    return {
      level: 'Sedang',
      action: 'Pembinaan Wali Kelas & Surat Pernyataan',
      colorClass: 'text-amber-800 bg-amber-50 border-amber-200',
    };
  }
  return {
    level: 'Ringan',
    action: 'Teguran Lisan & Catatan Petugas Piket',
    colorClass: 'text-sky-800 bg-sky-50 border-sky-200',
  };
}

export function maskPhoneNumber(phone: string): string {
  const clean = phone.replace(/[^\d+]/g, '');
  if (!clean) return 'Belum ada nomor';
  if (clean.length <= 4) return '****';
  return `${clean.slice(0, 3)}****${clean.slice(-4)}`;
}

export function renderWaTemplate(
  template: string,
  vars: {
    nama: string;
    nis: string;
    kelas: string;
    waktu?: string;
    tanggal: string;
    status: string;
    terlambat_menit?: number;
    sekolah: string;
  }
): string {
  return template
    .replace(/\{nama\}/g, vars.nama)
    .replace(/\{nis\}/g, vars.nis)
    .replace(/\{kelas\}/g, vars.kelas)
    .replace(/\{waktu\}/g, vars.waktu || '-')
    .replace(/\{tanggal\}/g, vars.tanggal)
    .replace(/\{status\}/g, vars.status)
    .replace(/\{terlambat_menit\}/g, String(vars.terlambat_menit ?? 0))
    .replace(/\{sekolah\}/g, vars.sekolah)
    .slice(0, 1000);
}

export function isValidSafeHttpsOrLocalAsset(url: string | undefined): boolean {
  if (!url) return false;
  if (url.startsWith('/src/assets/') || url.startsWith('/assets/')) return true;
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url)) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function resizeLogoFileToDataUrl(file: File, maxSize = 220): Promise<string> {
  const allowed = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowed.includes(file.type)) {
    throw new Error('Format file harus PNG, JPG, atau WEBP.');
  }
  if (file.size > 5 * 1024 * 1024) {
    throw new Error('Ukuran file maksimal 5 MB.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca file gambar.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Browser tidak mendukung pemrosesan gambar.');

    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    // Try WebP first for compact size with transparency preserved, then PNG
    let dataUrl = canvas.toDataURL('image/webp', 0.86);
    if (!dataUrl.startsWith('data:image/webp') || dataUrl.length > 115000) {
      dataUrl = canvas.toDataURL('image/png');
    }
    if (dataUrl.length > 118000) {
      dataUrl = canvas.toDataURL('image/webp', 0.65);
    }
    if (dataUrl.length > 120000) {
      throw new Error('Hasil kompresi logo terlalu besar. Gunakan gambar beresolusi lebih kecil.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function playScanBeep(kind: 'ok' | 'late' | 'error'): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (kind === 'ok') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      osc.start();
      osc.stop(ctx.currentTime + 0.14);
    } else if (kind === 'late') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(620, ctx.currentTime);
      osc.frequency.setValueAtTime(440, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.14, ctx.currentTime);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(220, ctx.currentTime);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      osc.start();
      osc.stop(ctx.currentTime + 0.28);
    }
  } catch {
    // Ignore audio context restriction errors
  }
}

export function downloadStudentExcelTemplate(): void {
  const sampleRows = [
    {
      NIS: '20261001',
      Nama: 'Ahmad Fauzi Pratama',
      Kelas: 'X-1',
      Nama_Orang_Tua: 'Bapak Hendra',
      No_WhatsApp_Orang_Tua: '081234567890',
    },
    {
      NIS: '20261002',
      Nama: 'Siti Rahmawati',
      Kelas: 'X-1',
      Nama_Orang_Tua: 'Ibu Dewi',
      No_WhatsApp_Orang_Tua: '081298765432',
    },
    {
      NIS: '20261003',
      Nama: 'Rizky Hidayat',
      Kelas: 'XI-IPA-1',
      Nama_Orang_Tua: 'Bapak Deden',
      No_WhatsApp_Orang_Tua: '085611223344',
    },
  ];
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [{ wch: 14 }, { wch: 28 }, { wch: 14 }, { wch: 22 }, { wch: 24 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Siswa');
  XLSX.writeFile(wb, 'Template_Impor_Siswa_SAPA_MAJA.xlsx');
}

export function exportRowsToExcel(
  rows: Record<string, string | number>[],
  sheetName: string,
  fileName: string
): void {
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, fileName);
}

export const SAMPLE_SEED_STUDENTS = [
  { nis: '26001', name: 'Alya Nurlaila', className: 'X-1', parentName: 'Bpk. Asep', parentPhone: '081210000001' },
  { nis: '26002', name: 'Bagas Prakoso', className: 'X-1', parentName: 'Ibu Nina', parentPhone: '081210000002' },
  { nis: '26003', name: 'Citra Maharani', className: 'X-1', parentName: 'Bpk. Rudi', parentPhone: '081210000003' },
  { nis: '26004', name: 'Dimas Aditya', className: 'X-2', parentName: 'Ibu Sari', parentPhone: '081210000004' },
  { nis: '26005', name: 'Eka Putri Rahayu', className: 'X-2', parentName: 'Bpk. Hendri', parentPhone: '081210000005' },
  { nis: '26006', name: 'Fajar Nugroho', className: 'XI-1', parentName: 'Bpk. Wahyu', parentPhone: '081210000006' },
  { nis: '26007', name: 'Gita Lestari', className: 'XI-1', parentName: 'Ibu Yati', parentPhone: '081210000007' },
  { nis: '26008', name: 'Hendra Wijaya', className: 'XI-2', parentName: 'Bpk. Agus', parentPhone: '081210000008' },
  { nis: '26009', name: 'Intan Permatasari', className: 'XII-1', parentName: 'Ibu Rina', parentPhone: '081210000009' },
  { nis: '26010', name: 'Joko Susilo', className: 'XII-1', parentName: 'Bpk. Slamet', parentPhone: '081210000010' },
];
