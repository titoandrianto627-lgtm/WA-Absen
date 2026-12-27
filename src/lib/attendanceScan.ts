import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  calculateLateness,
  DEFAULT_WA_TEMPLATE_LATE,
  DEFAULT_WA_TEMPLATE_PRESENT,
  extractNisFromQr,
  formatIndonesianDate,
  getDayOperationalStatus,
  getJakartaNowParts,
  playScanBeep,
  renderWaTemplate,
} from './utils';
import { speakIndonesian } from './soundEffects';
import { sendAndLogWhatsApp } from './whatsappService';
import type {
  AttendanceMethod,
  AttendanceRecord,
  Holiday,
  SchoolSettings,
  Student,
  StudentContact,
  UserRole,
} from '../types';

export interface ScanFeedback {
  type: 'success' | 'late' | 'duplicate' | 'error';
  title: string;
  detail: string;
  studentName?: string;
  nis?: string;
  className?: string;
  timeText?: string;
  waNote?: string;
}

export function announceHolidayVoice(reason: string): void {
  playScanBeep('error');
  speakIndonesian(
    `Mohon maaf, hari ini adalah hari libur, ${reason}. Pemindaian absensi tidak dapat dilakukan.`
  );
}

interface PerformAttendanceScanArgs {
  rawCode: string;
  method: AttendanceMethod;
  settings: SchoolSettings;
  students: Student[];
  studentContacts: Map<string, StudentContact>;
  holidays: Holiday[];
  userRole: UserRole;
}

export async function performAttendanceScan({
  rawCode,
  method,
  settings,
  students,
  studentContacts,
  holidays,
  userRole,
}: PerformAttendanceScanArgs): Promise<ScanFeedback | null> {
  const user = auth.currentUser;
  if (!user) return null;

  const freshNow = getJakartaNowParts();
  const freshOp = getDayOperationalStatus(freshNow.dateKey, holidays);
  if (!freshOp.active) {
    announceHolidayVoice(freshOp.reason);
    return {
      type: 'error',
      title: 'Hari Libur — Pemindaian Ditolak',
      detail: `Absensi tidak dibuka hari ini (${freshOp.reason}). Pemindaian siswa tidak dicatat ke sistem.`,
    };
  }

  const nis = extractNisFromQr(rawCode);
  if (!nis) {
    playScanBeep('error');
    speakIndonesian('Format kode QR tidak valid');
    return {
      type: 'error',
      title: 'Format QR Code Tidak Valid',
      detail: 'Kode yang dipindai tidak dikenali atau kosong.',
    };
  }

  const student = students.find((s) => s.active && s.nis === nis);
  if (!student) {
    playScanBeep('error');
    speakIndonesian('Data siswa tidak ditemukan');
    return {
      type: 'error',
      title: 'Siswa Tidak Ditemukan',
      detail: `NIS "${nis}" tidak terdaftar atau tidak aktif pada database siswa.`,
    };
  }

  const recordId = `${freshNow.dateKey}_${student.nis}`;

  try {
    const ref = doc(db, 'attendance', recordId);
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data() as AttendanceRecord;
      playScanBeep('error');
      speakIndonesian(`Maaf, ${student.name} sudah absen hari ini`);
      return {
        type: 'duplicate',
        title: 'Sudah Absen Hari Ini',
        detail: `QR Code untuk ${student.name} sudah dipindai pukul ${existingData.timeText} WIB. Pemindaian ganda ditolak.`,
        studentName: student.name,
        nis: student.nis,
        className: student.className,
        timeText: existingData.timeText,
      };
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
            ? 'Notifikasi WhatsApp terkirim (satu arah).'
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
      return {
        type: 'late',
        title: `Terlambat (${lateMinutes} menit)`,
        detail: `Tercatat pukul ${freshNow.timeText} WIB · Melewati batas ${settings.entryDeadline} WIB`,
        studentName: student.name,
        nis: student.nis,
        className: student.className,
        timeText: freshNow.timeText,
        waNote,
      };
    }

    playScanBeep('ok');
    speakIndonesian(`Terima kasih, ${student.name}, hadir tepat waktu`);
    return {
      type: 'success',
      title: 'Hadir Tepat Waktu',
      detail: `Tercatat pukul ${freshNow.timeText} WIB`,
      studentName: student.name,
      nis: student.nis,
      className: student.className,
      timeText: freshNow.timeText,
      waNote,
    };
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.WRITE, `attendance/${recordId}`);
    }
    playScanBeep('error');
    speakIndonesian('Gagal menyimpan absensi');
    return {
      type: 'error',
      title: 'Gagal Menyimpan Absensi',
      detail: 'Pastikan siswa belum absen hari ini dan koneksi internet stabil.',
    };
  }
}
