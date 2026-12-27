import { useState, useMemo, type FormEvent } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { CalendarOff, MessageSquare, Search, UserCheck, X } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  calculateLateness,
  DEFAULT_WA_TEMPLATE_ABSENT,
  formatIndonesianDate,
  getDayOperationalStatus,
  getJakartaNowParts,
  renderWaTemplate,
} from '../lib/utils';
import { sendAndLogWhatsApp } from '../lib/whatsappService';
import type {
  AttendanceRecord,
  Holiday,
  SchoolSettings,
  Student,
  StudentContact,
  WaliKelasOverride,
} from '../types';

interface AbsentViewProps {
  settings: SchoolSettings;
  students: Student[];
  studentContacts: Map<string, StudentContact>;
  monthAttendance: AttendanceRecord[];
  monthOverrides: WaliKelasOverride[];
  holidays: Holiday[];
}

export function AbsentView({
  settings,
  students,
  studentContacts,
  monthAttendance,
  monthOverrides,
  holidays,
}: AbsentViewProps) {
  const today = useMemo(() => getJakartaNowParts(), []);
  const [selectedDate, setSelectedDate] = useState(today.dateKey);
  const [classFilter, setClassFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const [manualStudent, setManualStudent] = useState<Student | null>(null);
  const [manualAction, setManualAction] = useState<'hadir' | 'S' | 'I'>('hadir');
  const [manualTime, setManualTime] = useState('07:00');
  const [manualNote, setManualNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [sendingWaFor, setSendingWaFor] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4000);
  };

  const opStatus = useMemo(
    () => getDayOperationalStatus(selectedDate, holidays),
    [selectedDate, holidays]
  );

  const classes = useMemo(() => {
    const set = new Set<string>();
    for (const s of students) set.add(s.className);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [students]);

  const attendedSet = useMemo(() => {
    const set = new Set<string>();
    for (const r of monthAttendance) {
      if (r.dateKey === selectedDate) set.add(r.nis);
    }
    return set;
  }, [monthAttendance, selectedDate]);

  const overrideMap = useMemo(() => {
    const map = new Map<string, WaliKelasOverride>();
    for (const o of monthOverrides) {
      if (o.dateKey === selectedDate) map.set(o.nis, o);
    }
    return map;
  }, [monthOverrides, selectedDate]);

  const absentStudents = useMemo(() => {
    if (!opStatus.active) return [];
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => s.active && !attendedSet.has(s.nis))
      .filter((s) => (classFilter === 'ALL' ? true : s.className === classFilter))
      .filter((s) => {
        if (!q) return true;
        return s.nis.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
      })
      .sort((a, b) => a.className.localeCompare(b.className, 'id') || a.name.localeCompare(b.name, 'id'));
  }, [opStatus.active, students, attendedSet, classFilter, search]);

  const handleSaveManual = async (e: FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user || !manualStudent) return;

    setSaving(true);
    const id = `${selectedDate}_${manualStudent.nis}`;
    try {
      if (manualAction === 'hadir') {
        const timeText = `${manualTime.slice(0, 5)}:00`;
        const { status, lateMinutes } = calculateLateness(timeText, settings.entryDeadline);
        await setDoc(doc(db, 'attendance', id), {
          dateKey: selectedDate,
          nis: manualStudent.nis,
          studentName: manualStudent.name,
          className: manualStudent.className,
          timeText,
          status,
          lateMinutes,
          method: 'manual_admin',
          semester: settings.activeSemester,
          note: manualNote.trim().slice(0, 200),
          recordedByUid: user.uid,
          recordedByEmail: (user.email || '').toLowerCase(),
          scannedAt: serverTimestamp(),
        });
        showToast('ok', `Kehadiran manual ${manualStudent.name} berhasil dicatat.`);
      } else {
        await setDoc(doc(db, 'waliKelasOverrides', id), {
          dateKey: selectedDate,
          nis: manualStudent.nis,
          studentName: manualStudent.name,
          className: manualStudent.className,
          status: manualAction,
          note: manualNote.trim().slice(0, 200),
          updatedByUid: user.uid,
          updatedAt: serverTimestamp(),
        });
        showToast(
          'ok',
          `${manualStudent.name} ditandai ${manualAction === 'S' ? 'Sakit' : 'Izin'} dan tersinkron ke rekap utama.`
        );
      }
      setManualStudent(null);
      setManualNote('');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `manual/${id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleSendAbsentWa = async (s: Student) => {
    setSendingWaFor(s.nis);
    try {
      const contact = studentContacts.get(s.nis);
      const message = renderWaTemplate(settings.waTemplateAbsent || DEFAULT_WA_TEMPLATE_ABSENT, {
        nama: s.name,
        nis: s.nis,
        kelas: s.className,
        tanggal: formatIndonesianDate(selectedDate),
        status: 'TIDAK ABSEN',
        sekolah: settings.schoolName,
      });
      const res = await sendAndLogWhatsApp({
        dateKey: selectedDate,
        nis: s.nis,
        studentName: s.name,
        className: s.className,
        eventType: 'tidak_absen',
        phone: contact?.parentPhone || '',
        message,
        mode: settings.waMode === 'nonaktif' ? 'simulasi' : settings.waMode,
        isAdmin: true,
      });
      if (res.deliveryStatus === 'terkirim') {
        showToast('ok', `Pesan WhatsApp terkirim ke orang tua ${s.name}.`);
      } else if (res.deliveryStatus === 'simulasi') {
        showToast('ok', `Notifikasi ${s.name} dicatat dalam mode simulasi (gateway server belum aktif).`);
      } else {
        showToast('err', `Gagal mengirim ke ${s.name}: ${res.errorMessage || 'periksa nomor/gateway'}.`);
      }
    } finally {
      setSendingWaFor(null);
    }
  };

  return (
    <div className="space-y-5">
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

      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0F2942]">Daftar Siswa Tidak Absen</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {opStatus.active
                ? `${absentStudents.length} siswa belum melakukan absensi pada ${selectedDate}`
                : `${selectedDate} bukan hari efektif (${opStatus.reason})`}
            </p>
          </div>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg cursor-pointer"
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau NIS..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg"
            />
          </div>
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg cursor-pointer"
          >
            <option value="ALL">Semua Kelas</option>
            {classes.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </div>
      </div>

      {!opStatus.active ? (
        <div className="bg-red-50 border border-red-200 rounded-xl p-6 flex items-center gap-3 text-red-900">
          <CalendarOff className="w-6 h-6 shrink-0 text-red-700" />
          <div>
            <p className="text-sm font-bold">Hari Libur / Akhir Pekan</p>
            <p className="text-xs text-red-800 mt-0.5">{opStatus.reason}. Daftar tidak absen hanya berlaku pada hari efektif sekolah.</p>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-3 px-4 whitespace-nowrap">NIS</th>
                  <th className="py-3 px-4 whitespace-nowrap">Nama Siswa</th>
                  <th className="py-3 px-4 whitespace-nowrap">Kelas</th>
                  <th className="py-3 px-4 whitespace-nowrap">Keterangan Saat Ini</th>
                  <th className="py-3 px-4 whitespace-nowrap">No. WA Ortu</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {absentStudents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-xs text-emerald-700 font-medium">
                      Seluruh siswa aktif telah tercatat hadir pada tanggal {selectedDate}.
                    </td>
                  </tr>
                ) : (
                  absentStudents.map((s) => {
                    const ovr = overrideMap.get(s.nis);
                    const contact = studentContacts.get(s.nis);
                    return (
                      <tr key={s.nis} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                          {s.nis}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                          {s.name}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                          {s.className}
                        </td>
                        <td className="py-2.5 px-4 text-xs font-semibold whitespace-nowrap">
                          {ovr?.status === 'S' ? (
                            <span className="text-blue-700">Sakit</span>
                          ) : ovr?.status === 'I' ? (
                            <span className="text-amber-700">Izin</span>
                          ) : ovr?.status === 'A' ? (
                            <span className="text-red-700">Alpa</span>
                          ) : (
                            <span className="text-red-700">Tidak Absen</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                          {contact?.parentPhone || <span className="text-slate-400 font-sans">Belum diisi</span>}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setManualStudent(s);
                                setManualAction('hadir');
                                setManualTime(settings.entryDeadline);
                                setManualNote('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-md cursor-pointer"
                            >
                              <UserCheck className="w-3.5 h-3.5" />
                              Catat Manual
                            </button>
                            <button
                              type="button"
                              disabled={sendingWaFor === s.nis}
                              onClick={() => void handleSendAbsentWa(s)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md cursor-pointer disabled:opacity-50"
                            >
                              <MessageSquare className="w-3.5 h-3.5" />
                              {sendingWaFor === s.nis ? 'Mengirim...' : 'Kirim WA'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Manual Recording Modal */}
      {manualStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4">
          <form
            onSubmit={(e) => void handleSaveManual(e)}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0F2942]">Pencatatan Kehadiran Manual</h3>
              <button
                type="button"
                onClick={() => setManualStudent(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs">
                <p className="font-bold text-slate-900">{manualStudent.name}</p>
                <p className="text-slate-600 font-mono mt-0.5">
                  NIS {manualStudent.nis} · Kelas {manualStudent.className} · {selectedDate}
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Jenis Pencatatan</label>
                <select
                  value={manualAction}
                  onChange={(e) => setManualAction(e.target.value as 'hadir' | 'S' | 'I')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg cursor-pointer"
                >
                  <option value="hadir">Hadir Manual (Tercatat Resmi di Absensi)</option>
                  <option value="S">Sakit (Tersinkron ke Rekap Utama)</option>
                  <option value="I">Izin (Tersinkron ke Rekap Utama)</option>
                </select>
              </div>
              {manualAction === 'hadir' && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1.5">Jam Kehadiran (WIB)</label>
                  <input
                    type="time"
                    value={manualTime}
                    onChange={(e) => setManualTime(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                    required
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">Catatan / Alasan</label>
                <input
                  type="text"
                  value={manualNote}
                  onChange={(e) => setManualNote(e.target.value)}
                  placeholder="Misal: Kartu pelajar tertinggal / surat dokter"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 px-6 py-4 bg-slate-50 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setManualStudent(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-lg cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : 'Simpan Catatan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
