import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'admin' | 'piket';
export type SemesterType = 'Ganjil' | 'Genap';
export type AttendanceStatus = 'tepat_waktu' | 'terlambat';
export type AttendanceMethod = 'qr_usb' | 'qr_camera' | 'manual_admin';
export type WaliKelasStatus = 'S' | 'I' | 'A' | 'H_MANUAL';
export type WaMode = 'nonaktif' | 'simulasi' | 'aktif_server';
export type WaEventType = 'hadir' | 'terlambat' | 'tidak_absen';
export type WaDeliveryStatus = 'terkirim' | 'simulasi' | 'menunggu' | 'gagal';

export interface AuthorizedUser {
  id: string;
  email: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  photoUrl?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SchoolSettings {
  schoolName: string;
  npsn: string;
  statusAccreditation: string;
  principalName: string;
  academicYear: string;
  activeSemester: SemesterType;
  address?: string;
  entryDeadline: string; // HH:mm
  absentCutoff: string; // HH:mm
  schoolLogoUrl?: string;
  adminDisplayName?: string;
  adminPhotoUrl?: string;
  waMode: WaMode;
  waAutoOnScan: boolean;
  waAutoOnAbsent: boolean;
  waTemplatePresent?: string;
  waTemplateLate?: string;
  waTemplateAbsent?: string;
  updatedBy?: string;
  updatedAt?: Timestamp;
}

export interface Holiday {
  id: string;
  label: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  description?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Student {
  nis: string;
  name: string;
  className: string;
  qrPayload: string;
  active: boolean;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface StudentContact {
  nis: string;
  parentName?: string;
  parentPhone: string;
  updatedBy: string;
  updatedAt?: Timestamp;
}

export interface AttendanceRecord {
  id: string; // {dateKey}_{nis}
  dateKey: string;
  nis: string;
  studentName: string;
  className: string;
  timeText: string; // HH:mm:ss
  status: AttendanceStatus;
  lateMinutes: number;
  method: AttendanceMethod;
  semester: SemesterType;
  note?: string;
  recordedByUid: string;
  recordedByEmail: string;
  scannedAt?: Timestamp;
}

export interface WaliKelasOverride {
  id: string; // {dateKey}_{nis}
  dateKey: string;
  nis: string;
  studentName: string;
  className: string;
  status: WaliKelasStatus;
  note?: string;
  updatedByUid: string;
  updatedAt?: Timestamp;
}

export interface WhatsAppLog {
  id: string;
  dateKey: string;
  nis: string;
  studentName: string;
  className: string;
  eventType: WaEventType;
  recipientLabel: string;
  messagePreview: string;
  deliveryStatus: WaDeliveryStatus;
  provider: string;
  errorMessage?: string;
  createdByUid: string;
  createdAt?: Timestamp;
}

export interface WhatsAppServerStatus {
  configured: boolean;
  provider: string;
  hasToken: boolean;
  hasPhoneNumberId: boolean;
  hasValidApiUrl: boolean;
  note: string;
}

export type MenuId =
  | 'dashboard'
  | 'scanner'
  | 'students'
  | 'qrcards'
  | 'discipline'
  | 'recap'
  | 'walikelas'
  | 'absent'
  | 'whatsapp'
  | 'settings';
