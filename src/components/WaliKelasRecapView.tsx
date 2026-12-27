import { useState, useMemo } from 'react';
import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Info } from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  formatMonthLabel,
  getDayOperationalStatus,
  getJakartaNowParts,
  getMonthDays,
} from '../lib/utils';
import type {
  AttendanceRecord,
  Holiday,
  Student,
  WaliKelasOverride,
  WaliKelasStatus,
} from '../types';

interface WaliKelasRecapViewProps {
  students: Student[];
  monthAttendance: AttendanceRecord[];
  monthOverrides: WaliKelasOverride[];
  holidays: Holiday[];
  selectedMonth: string;
  onChangeMonth: (monthKey: string) => void;
}

export function WaliKelasRecapView({
  students,
  monthAttendance,
  monthOverrides,
  holidays,
  selectedMonth,
  onChangeMonth,
}: WaliKelasRecapViewProps) {
  const todayKey = useMemo(() => getJakartaNowParts().dateKey, []);
  const [tab, setTab] = useState<'spreadsheet' | 'no_scan'>('spreadsheet');
  const [classFilter, setClassFilter] = useState('ALL');
  const [checkDate, setCheckDate] = useState(todayKey);
  const [editingCell, setEditingCell] = useState<{ nis: string; dateKey: string; studentName: string; className: string } | null>(null);
  const [savingCell, setSavingCell] = useState(false);

  const monthDays = useMemo(() => getMonthDays(selectedMonth), [selectedMonth]);
  const dayMeta = useMemo(
    () => monthDays.map((d) => ({ ...d, op: getDayOperationalStatus(d.dateKey, holidays) })),
    [monthDays, holidays]
  );

  const classes = useMemo(() => {
    const set = new Set<string>();
    for (const s of students) set.add(s.className);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [students]);

  const attendanceLookup = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const r of monthAttendance) map.set(`${r.dateKey}_${r.nis}`, r);
    return map;
  }, [monthAttendance]);

  const overrideLookup = useMemo(() => {
    const map = new Map<string, WaliKelasOverride>();
    for (const o of monthOverrides) map.set(`${o.dateKey}_${o.nis}`, o);
    return map;
  }, [monthOverrides]);

  const filteredStudents = useMemo(
    () =>
      students
        .filter((s) => s.active)
        .filter((s) => (classFilter === 'ALL' ? true : s.className === classFilter))
        .sort((a, b) => a.className.localeCompare(b.className, 'id') || a.name.localeCompare(b.name, 'id')),
    [students, classFilter]
  );

  const noScanList = useMemo(() => {
    const op = getDayOperationalStatus(checkDate, holidays);
    if (!op.active) return { op, list: [] as Student[] };
    const list = filteredStudents.filter((s) => !attendanceLookup.has(`${checkDate}_${s.nis}`));
    return { op, list };
  }, [checkDate, holidays, filteredStudents, attendanceLookup]);

  const handleSetOverride = async (status: WaliKelasStatus | 'CLEAR') => {
    if (!editingCell) return;
    const user = auth.currentUser;
    if (!user) return;
    const id = `${editingCell.dateKey}_${editingCell.nis}`;
    setSavingCell(true);
    try {
      if (status === 'CLEAR') {
        await deleteDoc(doc(db, 'waliKelasOverrides', id));
      } else {
        await setDoc(doc(db, 'waliKelasOverrides', id), {
          dateKey: editingCell.dateKey,
          nis: editingCell.nis,
          studentName: editingCell.studentName,
          className: editingCell.className,
          status,
          updatedByUid: user.uid,
          updatedAt: serverTimestamp(),
        });
      }
      setEditingCell(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `waliKelasOverrides/${id}`);
    } finally {
      setSavingCell(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0F2942]">Rekap Wali Kelas</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Input manual sakit, izin, alpa, dan hadir manual · Periode {formatMonthLabel(selectedMonth)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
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
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => onChangeMonth(e.target.value)}
              className="px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg cursor-pointer"
            />
          </div>
        </div>

        {/* Sync Rule Notice */}
        <div className="flex items-start gap-2.5 px-4 py-3 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-700 leading-relaxed">
          <Info className="w-4 h-4 text-[#0F2942] shrink-0 mt-0.5" />
          <p>
            Status <strong>Sakit (S)</strong>, <strong>Izin (I)</strong>, dan <strong>Alpa (A)</strong> otomatis tersinkron ke Rekap Kehadiran Utama. Status <strong>Hadir Manual (H)</strong> hanya tersimpan pada catatan wali kelas dan <strong>tetap tercatat TA</strong> pada Rekap Kehadiran Utama.
          </p>
        </div>

        {/* Tabs */}
        <div className="inline-flex p-1 bg-slate-100 rounded-lg gap-1">
          <button
            type="button"
            onClick={() => setTab('spreadsheet')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'spreadsheet' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'
            }`}
          >
            Spreadsheet Input Manual
          </button>
          <button
            type="button"
            onClick={() => setTab('no_scan')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'no_scan' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'
            }`}
          >
            Siswa Tidak Scan QR
          </button>
        </div>
      </div>

      {tab === 'spreadsheet' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
            <span>Klik sel tanggal aktif untuk menetapkan atau mengubah status manual (S / I / A / H Manual).</span>
            <div className="flex items-center gap-3 font-semibold">
              <span className="text-emerald-700">QR = Scan Valid</span>
              <span className="text-slate-600">Hm = Hadir Manual</span>
              <span className="text-blue-700">S = Sakit</span>
              <span className="text-amber-700">I = Izin</span>
              <span className="text-red-700">A = Alpa</span>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[11px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-300 text-slate-700">
                  <th className="sticky left-0 z-20 bg-slate-50 py-2 px-2.5 text-left border-r border-slate-200 min-w-[82px]">
                    NIS
                  </th>
                  <th className="sticky left-[82px] z-20 bg-slate-50 py-2 px-2.5 text-left border-r border-slate-200 min-w-[160px]">
                    Nama Siswa
                  </th>
                  {dayMeta.map((d) => (
                    <th
                      key={d.dateKey}
                      className={`py-1.5 px-1 text-center border-r border-slate-200 min-w-[30px] font-mono ${
                        !d.op.active ? 'bg-red-600 text-white' : ''
                      }`}
                    >
                      <div className="text-[10px] font-semibold">{d.dayNumber}</div>
                      <div className={`text-[9px] font-normal ${!d.op.active ? 'text-red-100' : 'text-slate-400'}`}>
                        {d.dayShort}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={dayMeta.length + 2} className="py-12 text-center text-xs text-slate-500">
                      Belum ada siswa terdaftar.
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((s) => (
                    <tr key={s.nis} className="hover:bg-slate-50/70">
                      <td className="sticky left-0 z-10 bg-white py-2 px-2.5 font-mono text-slate-700 border-r border-slate-200">
                        {s.nis}
                      </td>
                      <td className="sticky left-[82px] z-10 bg-white py-2 px-2.5 font-medium text-slate-900 border-r border-slate-200 whitespace-nowrap">
                        {s.name}
                      </td>
                      {dayMeta.map((d) => {
                        const key = `${d.dateKey}_${s.nis}`;
                        const att = attendanceLookup.get(key);
                        const ovr = overrideLookup.get(key);
                        if (!d.op.active) {
                          return (
                            <td
                              key={d.dateKey}
                              className="bg-red-100/90 border-r border-slate-200"
                              title={d.op.reason}
                            />
                          );
                        }
                        return (
                          <td
                            key={d.dateKey}
                            className={`border-r border-slate-200 p-0 text-center ${
                              att
                                ? 'bg-emerald-50/70 text-emerald-700 font-bold'
                                : ovr?.status === 'S'
                                  ? 'bg-blue-50 text-blue-700 font-bold'
                                  : ovr?.status === 'I'
                                    ? 'bg-amber-50 text-amber-800 font-bold'
                                    : ovr?.status === 'A'
                                      ? 'bg-red-50 text-red-700 font-bold'
                                      : ovr?.status === 'H_MANUAL'
                                        ? 'bg-slate-200/80 text-slate-700 font-bold'
                                        : ''
                            }`}
                          >
                            {att ? (
                              <span title={`Scan QR ${att.timeText}`} className="block py-1.5 text-[10px]">
                                QR
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingCell({
                                    nis: s.nis,
                                    dateKey: d.dateKey,
                                    studentName: s.name,
                                    className: s.className,
                                  })
                                }
                                className="w-full h-full py-1.5 min-h-[28px] hover:bg-[#0F2942]/10 cursor-pointer font-mono text-[10px]"
                                title="Klik untuk input manual"
                              >
                                {ovr ? (ovr.status === 'H_MANUAL' ? 'Hm' : ovr.status) : '·'}
                              </button>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-[#0F2942]">Daftar Siswa Tidak Melakukan Scan QR Code</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                {noScanList.op.active
                  ? `${noScanList.list.length} siswa belum scan QR pada ${checkDate}`
                  : `Tanggal ${checkDate} libur (${noScanList.op.reason})`}
              </p>
            </div>
            <input
              type="date"
              value={checkDate}
              onChange={(e) => setCheckDate(e.target.value)}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg cursor-pointer"
            />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-2.5 px-4">NIS</th>
                  <th className="py-2.5 px-4">Nama Siswa</th>
                  <th className="py-2.5 px-4">Kelas</th>
                  <th className="py-2.5 px-4">Status Wali Kelas</th>
                  <th className="py-2.5 px-4 text-right">Ubah Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {!noScanList.op.active ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-xs text-slate-500">
                      Hari libur / akhir pekan — tidak ada kewajiban scan QR Code.
                    </td>
                  </tr>
                ) : noScanList.list.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-xs text-emerald-700 font-medium">
                      Seluruh siswa sudah melakukan scan QR Code pada tanggal ini.
                    </td>
                  </tr>
                ) : (
                  noScanList.list.map((s) => {
                    const ovr = overrideLookup.get(`${checkDate}_${s.nis}`);
                    return (
                      <tr key={s.nis} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-700">{s.nis}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">{s.name}</td>
                        <td className="py-2.5 px-4 text-xs text-slate-600">{s.className}</td>
                        <td className="py-2.5 px-4 text-xs font-semibold">
                          {ovr?.status === 'S' ? (
                            <span className="text-blue-700">Sakit (tersinkron)</span>
                          ) : ovr?.status === 'I' ? (
                            <span className="text-amber-700">Izin (tersinkron)</span>
                          ) : ovr?.status === 'A' ? (
                            <span className="text-red-700">Alpa (tersinkron)</span>
                          ) : ovr?.status === 'H_MANUAL' ? (
                            <span className="text-slate-700">Hadir Manual (tetap TA di rekap utama)</span>
                          ) : (
                            <span className="text-red-600">Belum ada keterangan (TA)</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setEditingCell({
                                nis: s.nis,
                                dateKey: checkDate,
                                studentName: s.name,
                                className: s.className,
                              })
                            }
                            className="px-3 py-1 text-xs font-medium text-[#0F2942] border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                          >
                            Tetapkan Status
                          </button>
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

      {/* Cell Status Picker Modal */}
      {editingCell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
          <div className="w-full max-w-sm bg-white border border-slate-200 rounded-xl shadow-lg p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-[#0F2942]">Input Status Wali Kelas</h3>
              <p className="text-xs text-slate-600 mt-0.5">
                {editingCell.studentName} ({editingCell.nis}) · {editingCell.dateKey}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={savingCell}
                onClick={() => void handleSetOverride('S')}
                className="py-2.5 px-3 text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 hover:bg-blue-100 rounded-lg cursor-pointer"
              >
                S · Sakit (Sinkron)
              </button>
              <button
                type="button"
                disabled={savingCell}
                onClick={() => void handleSetOverride('I')}
                className="py-2.5 px-3 text-xs font-semibold text-amber-900 bg-amber-50 border border-amber-200 hover:bg-amber-100 rounded-lg cursor-pointer"
              >
                I · Izin (Sinkron)
              </button>
              <button
                type="button"
                disabled={savingCell}
                onClick={() => void handleSetOverride('A')}
                className="py-2.5 px-3 text-xs font-semibold text-red-800 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg cursor-pointer"
              >
                A · Alpa (Sinkron)
              </button>
              <button
                type="button"
                disabled={savingCell}
                onClick={() => void handleSetOverride('H_MANUAL')}
                className="py-2.5 px-3 text-xs font-semibold text-slate-800 bg-slate-100 border border-slate-300 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                H · Hadir Manual (TA)
              </button>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-slate-200">
              <button
                type="button"
                disabled={savingCell}
                onClick={() => void handleSetOverride('CLEAR')}
                className="text-xs font-medium text-red-700 hover:underline cursor-pointer"
              >
                Kosongkan Sel
              </button>
              <button
                type="button"
                disabled={savingCell}
                onClick={() => setEditingCell(null)}
                className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
