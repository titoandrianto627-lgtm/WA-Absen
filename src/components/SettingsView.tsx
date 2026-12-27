import { useState, useEffect, useRef, type ChangeEvent, type FormEvent } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { CalendarOff, Plus, RotateCcw, Save, Trash2, Upload, UserPlus } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEFAULT_CREST_URL,
  emailToKey,
  resizeLogoFileToDataUrl,
} from '../lib/utils';
import { ConfirmModal } from './ConfirmModal';
import { SchoolCrest } from './SchoolCrest';
import type {
  AuthorizedUser,
  Holiday,
  SchoolSettings,
  SemesterType,
  UserRole,
} from '../types';

interface SettingsViewProps {
  settings: SchoolSettings;
  effectiveLogoUrl?: string;
  hasUploadedLogo: boolean;
  effectiveAdminPhotoUrl?: string;
  hasUploadedAdminPhoto: boolean;
  holidays: Holiday[];
  authorizedUsers: AuthorizedUser[];
  currentUserEmail: string;
  onSaveSettings: (patch: Partial<SchoolSettings>) => Promise<void>;
  onUploadSchoolLogo: (dataUrl: string) => Promise<void>;
  onResetSchoolLogo: () => Promise<void>;
  onUploadAdminPhoto: (dataUrl: string) => Promise<void>;
  onResetAdminPhoto: () => Promise<void>;
}

export function SettingsView({
  settings,
  effectiveLogoUrl,
  hasUploadedLogo,
  effectiveAdminPhotoUrl,
  hasUploadedAdminPhoto,
  holidays,
  authorizedUsers,
  currentUserEmail,
  onSaveSettings,
  onUploadSchoolLogo,
  onResetSchoolLogo,
  onUploadAdminPhoto,
  onResetAdminPhoto,
}: SettingsViewProps) {
  const [schoolName, setSchoolName] = useState(settings.schoolName);
  const [npsn, setNpsn] = useState(settings.npsn);
  const [statusAccreditation, setStatusAccreditation] = useState(settings.statusAccreditation);
  const [principalName, setPrincipalName] = useState(settings.principalName);
  const [academicYear, setAcademicYear] = useState(settings.academicYear);
  const [activeSemester, setActiveSemester] = useState<SemesterType>(settings.activeSemester);
  const [address, setAddress] = useState(settings.address || '');
  const [entryDeadline, setEntryDeadline] = useState(settings.entryDeadline);
  const [absentCutoff, setAbsentCutoff] = useState(settings.absentCutoff);
  const [schoolLogoUrl, setSchoolLogoUrl] = useState(settings.schoolLogoUrl || '');
  const [adminDisplayName, setAdminDisplayName] = useState(settings.adminDisplayName || '');
  const [adminPhotoUrl, setAdminPhotoUrl] = useState(settings.adminPhotoUrl || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const logoFileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingAdminPhoto, setUploadingAdminPhoto] = useState(false);
  const adminPhotoFileInputRef = useRef<HTMLInputElement>(null);

  const [holidayLabel, setHolidayLabel] = useState('');
  const [holidayStart, setHolidayStart] = useState('');
  const [holidayEnd, setHolidayEnd] = useState('');
  const [holidayDesc, setHolidayDesc] = useState('');
  const [savingHoliday, setSavingHoliday] = useState(false);

  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('piket');
  const [savingUser, setSavingUser] = useState(false);

  const [deleteHolidayTarget, setDeleteHolidayTarget] = useState<Holiday | null>(null);
  const [deleteUserTarget, setDeleteUserTarget] = useState<AuthorizedUser | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    setSchoolName(settings.schoolName);
    setNpsn(settings.npsn);
    setStatusAccreditation(settings.statusAccreditation);
    setPrincipalName(settings.principalName);
    setAcademicYear(settings.academicYear);
    setActiveSemester(settings.activeSemester);
    setAddress(settings.address || '');
    setEntryDeadline(settings.entryDeadline);
    setAbsentCutoff(settings.absentCutoff);
    setSchoolLogoUrl(settings.schoolLogoUrl || '');
    setAdminDisplayName(settings.adminDisplayName || '');
    setAdminPhotoUrl(settings.adminPhotoUrl || '');
  }, [settings]);

  const validateOptionalHttpsUrl = (val: string) => {
    const trimmed = val.trim();
    if (!trimmed) return true;
    return trimmed.startsWith('https://');
  };

  const handleLogoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingLogo(true);
    try {
      const dataUrl = await resizeLogoFileToDataUrl(file, 220);
      await onUploadSchoolLogo(dataUrl);
      showToast('ok', 'Logo sekolah berhasil diganti dan diterapkan ke seluruh halaman.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah logo sekolah.';
      showToast('err', msg);
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleResetLogo = async () => {
    setUploadingLogo(true);
    try {
      await onResetSchoolLogo();
      setSchoolLogoUrl('');
      showToast('ok', 'Logo sekolah dikembalikan ke logo bawaan.');
    } catch {
      showToast('err', 'Gagal mereset logo sekolah.');
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleAdminPhotoFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingAdminPhoto(true);
    try {
      const dataUrl = await resizeLogoFileToDataUrl(file, 256);
      await onUploadAdminPhoto(dataUrl);
      showToast('ok', 'Foto profil admin berhasil diunggah dan diterapkan.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal mengunggah foto profil admin.';
      showToast('err', msg);
    } finally {
      setUploadingAdminPhoto(false);
    }
  };

  const handleResetAdminPhotoClick = async () => {
    setUploadingAdminPhoto(true);
    try {
      await onResetAdminPhoto();
      setAdminPhotoUrl('');
      showToast('ok', 'Foto profil admin dikembalikan ke foto akun Google.');
    } catch {
      showToast('err', 'Gagal mereset foto profil admin.');
    } finally {
      setUploadingAdminPhoto(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedLogo = schoolLogoUrl.trim() === DEFAULT_CREST_URL ? '' : schoolLogoUrl.trim();
    const cleanedAdminPhoto = adminPhotoUrl.trim();
    if (!validateOptionalHttpsUrl(cleanedLogo)) {
      showToast('err', 'URL logo sekolah harus diawali https:// atau dikosongkan untuk logo bawaan.');
      return;
    }
    if (!validateOptionalHttpsUrl(cleanedAdminPhoto)) {
      showToast('err', 'URL foto profil admin harus diawali https:// atau dikosongkan.');
      return;
    }
    setSavingProfile(true);
    try {
      // If user explicitly provided a new HTTPS logo URL, clear uploaded logo so URL takes effect
      if (cleanedLogo && hasUploadedLogo) {
        await onUploadSchoolLogo('');
      }
      // If user explicitly provided a new HTTPS admin photo URL, clear uploaded photo so URL takes effect
      if (cleanedAdminPhoto && hasUploadedAdminPhoto) {
        await onUploadAdminPhoto('');
      }
      await onSaveSettings({
        schoolName: schoolName.trim(),
        npsn: npsn.replace(/[^0-9]/g, '').slice(0, 12),
        statusAccreditation: statusAccreditation.trim(),
        principalName: principalName.trim(),
        academicYear: academicYear.trim(),
        activeSemester,
        address: address.trim(),
        entryDeadline,
        absentCutoff,
        schoolLogoUrl: cleanedLogo,
        adminDisplayName: adminDisplayName.trim(),
        adminPhotoUrl: cleanedAdminPhoto,
      });
      showToast('ok', 'Pengaturan profil sekolah, jam masuk, dan profil admin berhasil disimpan.');
    } catch {
      showToast('err', 'Gagal menyimpan pengaturan. Pastikan format NPSN dan tahun pelajaran valid.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddHoliday = async (e: FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user) return;
    if (!holidayLabel.trim() || !holidayStart || !holidayEnd) return;
    if (holidayEnd < holidayStart) {
      showToast('err', 'Tanggal selesai libur tidak boleh lebih awal dari tanggal mulai.');
      return;
    }

    setSavingHoliday(true);
    try {
      await addDoc(collection(db, 'holidays'), {
        label: holidayLabel.trim().slice(0, 120),
        startDate: holidayStart,
        endDate: holidayEnd,
        description: holidayDesc.trim().slice(0, 260),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setHolidayLabel('');
      setHolidayStart('');
      setHolidayEnd('');
      setHolidayDesc('');
      showToast('ok', 'Jadwal libur ditambahkan. Scanner otomatis nonaktif pada rentang tanggal tersebut.');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'holidays');
    } finally {
      setSavingHoliday(false);
    }
  };

  const handleDeleteHoliday = async () => {
    if (!deleteHolidayTarget) return;
    try {
      await deleteDoc(doc(db, 'holidays', deleteHolidayTarget.id));
      setDeleteHolidayTarget(null);
      showToast('ok', 'Jadwal libur dihapus.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `holidays/${deleteHolidayTarget.id}`);
    }
  };

  const handleAddUser = async (e: FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user) return;
    const email = newUserEmail.trim().toLowerCase();
    const displayName = newUserName.trim();
    if (!email || !email.includes('@') || !displayName) return;

    setSavingUser(true);
    const key = emailToKey(email);
    try {
      await setDoc(doc(db, 'authorizedUsers', key), {
        email,
        displayName: displayName.slice(0, 120),
        role: newUserRole,
        active: true,
        createdBy: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setNewUserEmail('');
      setNewUserName('');
      setNewUserRole('piket');
      showToast('ok', `Akun ${email} didaftarkan sebagai ${newUserRole === 'admin' ? 'Admin' : 'Petugas Piket'}.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `authorizedUsers/${key}`);
    } finally {
      setSavingUser(false);
    }
  };

  const handleToggleUserActive = async (u: AuthorizedUser) => {
    try {
      await updateDoc(doc(db, 'authorizedUsers', u.id), {
        active: !u.active,
        updatedAt: serverTimestamp(),
      });
      showToast('ok', `Status akun ${u.email} diperbarui.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `authorizedUsers/${u.id}`);
    }
  };

  const handleDeleteUser = async () => {
    if (!deleteUserTarget) return;
    try {
      await deleteDoc(doc(db, 'authorizedUsers', deleteUserTarget.id));
      setDeleteUserTarget(null);
      showToast('ok', `Akun ${deleteUserTarget.email} dihapus dari daftar akses.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `authorizedUsers/${deleteUserTarget.id}`);
    }
  };

  return (
    <div className="space-y-6">
      {toast && (
        <div
          className={`px-4 py-3 text-sm rounded-lg border ${
            toast.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          {toast.text}
        </div>
      )}

      {/* 1. School Profile, Entry Deadline & Admin Profile */}
      <form onSubmit={(e) => void handleSaveProfile(e)} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-100">
          <div className="flex items-center gap-4">
            <SchoolCrest src={effectiveLogoUrl || schoolLogoUrl || DEFAULT_CREST_URL} sizeClass="w-16 h-16" />
            <div>
              <h2 className="text-base font-bold text-[#0F2942]">Profil Sekolah & Pengaturan Waktu</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Unggah logo sekolah (PNG, JPG, atau WEBP · otomatis dioptimalkan) — langsung tampil di sidebar, dashboard, dan kartu QR.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={logoFileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              onChange={(e) => void handleLogoFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadingLogo}
              onClick={() => logoFileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              {uploadingLogo ? 'Mengunggah...' : 'Ganti / Unggah Logo'}
            </button>
            {(hasUploadedLogo || (schoolLogoUrl && schoolLogoUrl !== DEFAULT_CREST_URL)) && (
              <button
                type="button"
                disabled={uploadingLogo}
                onClick={() => void handleResetLogo()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Logo Bawaan
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2">
            <label className="block text-xs font-medium text-slate-700 mb-1">Nama Sekolah</label>
            <input
              type="text"
              value={schoolName}
              onChange={(e) => setSchoolName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">NPSN</label>
            <input
              type="text"
              value={npsn}
              onChange={(e) => setNpsn(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Status / Akreditasi</label>
            <input
              type="text"
              value={statusAccreditation}
              onChange={(e) => setStatusAccreditation(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nama Kepala Sekolah</label>
            <input
              type="text"
              value={principalName}
              onChange={(e) => setPrincipalName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Tahun Pelajaran</label>
            <input
              type="text"
              value={academicYear}
              onChange={(e) => setAcademicYear(e.target.value)}
              placeholder="2026/2027"
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Semester Aktif</label>
            <select
              value={activeSemester}
              onChange={(e) => setActiveSemester(e.target.value as SemesterType)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
            >
              <option value="Ganjil">Semester Ganjil</option>
              <option value="Genap">Semester Genap</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Batas Jam Masuk (WIB)</label>
            <input
              type="time"
              value={entryDeadline}
              onChange={(e) => setEntryDeadline(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              required
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Batas Akhir Tidak Absen (WIB)</label>
            <input
              type="time"
              value={absentCutoff}
              onChange={(e) => setAbsentCutoff(e.target.value)}
              className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              required
            />
          </div>
          <div className="lg:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Alamat Sekolah</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Atau URL Logo Sekolah (HTTPS)</label>
            <input
              type="text"
              value={schoolLogoUrl === DEFAULT_CREST_URL ? '' : schoolLogoUrl}
              onChange={(e) => setSchoolLogoUrl(e.target.value)}
              placeholder={hasUploadedLogo ? 'Menggunakan logo hasil unggah' : 'https://... (opsional)'}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Nama Tampilan Admin</label>
            <input
              type="text"
              value={adminDisplayName}
              onChange={(e) => setAdminDisplayName(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Foto Profil Admin</label>
            <div className="flex flex-wrap items-center gap-3 p-2.5 bg-slate-50 border border-slate-200 rounded-lg">
              {effectiveAdminPhotoUrl ? (
                <img
                  src={effectiveAdminPhotoUrl}
                  alt={adminDisplayName || 'Foto Admin'}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0 bg-white"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-[#1A1D21] text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {(adminDisplayName || 'AD').slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
                <input
                  ref={adminPhotoFileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleAdminPhotoFileChange(e)}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingAdminPhoto}
                  onClick={() => adminPhotoFileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {uploadingAdminPhoto ? 'Mengunggah...' : 'Unggah Foto'}
                </button>
                {(hasUploadedAdminPhoto || Boolean(adminPhotoUrl.trim())) && (
                  <button
                    type="button"
                    disabled={uploadingAdminPhoto}
                    onClick={() => void handleResetAdminPhotoClick()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset
                  </button>
                )}
              </div>
            </div>
            <input
              type="text"
              value={adminPhotoUrl}
              onChange={(e) => setAdminPhotoUrl(e.target.value)}
              placeholder={hasUploadedAdminPhoto ? 'Menggunakan foto hasil unggah' : 'Atau URL HTTPS (kosongkan untuk foto Google)'}
              className="mt-2 w-full px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div className="flex justify-end pt-2 border-t border-slate-100">
          <button
            type="submit"
            disabled={savingProfile}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-lg cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            {savingProfile ? 'Menyimpan...' : 'Simpan Profil Sekolah'}
          </button>
        </div>
      </form>

      {/* 2. Holiday Date Ranges */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-3">
          <CalendarOff className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-bold text-[#0F2942]">Jadwal Libur Sekolah</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pada Sabtu, Minggu, dan rentang tanggal libur ini, Scanner otomatis dinonaktifkan dan kolom Rekap Kehadiran berwarna merah.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleAddHoliday(e)} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end bg-slate-50 border border-slate-200 rounded-lg p-4">
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-700 mb-1">Nama Hari Libur</label>
            <input
              type="text"
              value={holidayLabel}
              onChange={(e) => setHolidayLabel(e.target.value)}
              placeholder="Contoh: Libur Semester Ganjil"
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              required
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Mulai Tanggal</label>
            <input
              type="date"
              value={holidayStart}
              onChange={(e) => setHolidayStart(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              required
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Sampai Tanggal</label>
            <input
              type="date"
              value={holidayEnd}
              onChange={(e) => setHolidayEnd(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              required
            />
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={savingHoliday}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Keterangan Libur</th>
                <th className="py-2.5 px-4">Tanggal Mulai</th>
                <th className="py-2.5 px-4">Tanggal Selesai</th>
                <th className="py-2.5 px-4 text-right">Hapus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {holidays.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-xs text-slate-500">
                    Belum ada tanggal libur tambahan. Hari Sabtu & Minggu otomatis libur.
                  </td>
                </tr>
              ) : (
                holidays.map((h) => (
                  <tr key={h.id}>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{h.label}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700">{h.startDate}</td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700">{h.endDate}</td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setDeleteHolidayTarget(h)}
                        className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                        title="Hapus jadwal libur"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Authorized Google Accounts (RBAC) */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-start gap-3">
          <UserPlus className="w-5 h-5 text-[#0F2942] shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-bold text-[#0F2942]">Manajemen Akun Google & Hak Akses</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Hanya akun terdaftar di bawah ini (serta admin utama <span className="font-mono">{BOOTSTRAPPED_ADMIN_EMAIL}</span>) yang dapat masuk ke SAPA MAJA.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleAddUser(e)} className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end bg-slate-50 border border-slate-200 rounded-lg p-4">
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-700 mb-1">Email Google</label>
            <input
              type="email"
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              placeholder="nama@gmail.com"
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              required
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Nama Pengguna</label>
            <input
              type="text"
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              placeholder="Nama Guru / Staf"
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
              required
            />
          </div>
          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">Peran</label>
            <select
              value={newUserRole}
              onChange={(e) => setNewUserRole(e.target.value as UserRole)}
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg cursor-pointer"
            >
              <option value="piket">Petugas Piket (Dashboard, Scanner)</option>
              <option value="admin">Admin (Akses Penuh)</option>
            </select>
          </div>
          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={savingUser}
              className="w-full py-2 px-3 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-lg cursor-pointer disabled:opacity-50"
            >
              Daftarkan
            </button>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-2.5 px-4">Email</th>
                <th className="py-2.5 px-4">Nama</th>
                <th className="py-2.5 px-4">Peran</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-2.5 px-4 font-mono text-xs text-slate-800">{BOOTSTRAPPED_ADMIN_EMAIL}</td>
                <td className="py-2.5 px-4 text-xs font-medium text-slate-900">Admin Utama (Bootstrap)</td>
                <td className="py-2.5 px-4 text-xs font-bold text-[#0F2942]">Admin</td>
                <td className="py-2.5 px-4 text-xs font-semibold text-emerald-700">Aktif Permanen</td>
                <td className="py-2.5 px-4 text-right text-xs text-slate-400">Dilindungi</td>
              </tr>
              {authorizedUsers
                .filter((u) => u.email.toLowerCase() !== BOOTSTRAPPED_ADMIN_EMAIL)
                .map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700">{u.email}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-900">{u.displayName}</td>
                    <td className="py-2.5 px-4 text-xs font-semibold text-slate-800">
                      {u.role === 'admin' ? 'Admin' : 'Petugas Piket'}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-semibold">
                      {u.active ? (
                        <span className="text-emerald-700">Aktif</span>
                      ) : (
                        <span className="text-red-700">Nonaktif</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {u.email.toLowerCase() !== currentUserEmail.toLowerCase() && (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void handleToggleUserActive(u)}
                            className="px-2.5 py-1 text-xs border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                          >
                            {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteUserTarget(u)}
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={Boolean(deleteHolidayTarget)}
        title="Hapus Jadwal Libur?"
        description={`Jadwal libur "${deleteHolidayTarget?.label || ''}" akan dihapus.`}
        confirmLabel="Hapus Libur"
        onConfirm={handleDeleteHoliday}
        onClose={() => setDeleteHolidayTarget(null)}
      />

      <ConfirmModal
        open={Boolean(deleteUserTarget)}
        title="Hapus Akses Akun?"
        description={`Akun ${deleteUserTarget?.email || ''} tidak akan dapat masuk ke aplikasi SAPA MAJA lagi.`}
        confirmLabel="Hapus Akun"
        onConfirm={handleDeleteUser}
        onClose={() => setDeleteUserTarget(null)}
      />
    </div>
  );
}
