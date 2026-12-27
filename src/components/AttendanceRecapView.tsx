import { useState, useMemo } from 'react';
import { Download, Search } from 'lucide-react';
import {
  exportRowsToExcel,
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
} from '../types';

interface AttendanceRecapViewProps {
  students: Student[];
  monthAttendance: AttendanceRecord[];
  monthOverrides: WaliKelasOverride[];
  holidays: Holiday[];
  selectedMonth: string;
  onChangeMonth: (monthKey: string) => void;
}

export function AttendanceRecapView({
  students,
  monthAttendance,
  monthOverrides,
  holidays,
  selectedMonth,
  onChangeMonth,
}: AttendanceRecapViewProps) {
  const [classFilter, setClassFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  const todayKey = useMemo(() => getJakartaNowParts().dateKey, []);
  const monthDays = useMemo(() => getMonthDays(selectedMonth), [selectedMonth]);

  const dayMeta = useMemo(
    () =>
      monthDays.map((d) => ({
        ...d,
        op: getDayOperationalStatus(d.dateKey, holidays),
      })),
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

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => s.active)
      .filter((s) => (classFilter === 'ALL' ? true : s.className === classFilter))
      .filter((s) => {
        if (!q) return true;
        return s.nis.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
      })
      .sort((a, b) => a.className.localeCompare(b.className, 'id') || a.name.localeCompare(b.name, 'id'));
  }, [students, classFilter, search]);

  const computeCell = (dateKey: string, nis: string, isActiveSchoolDay: boolean): { code: 'H' | 'S' | 'I' | 'TA' | 'LIBUR' | '-'; tooltip: string } => {
    if (!isActiveSchoolDay) {
      return { code: 'LIBUR', tooltip: 'Hari libur / akhir pekan' };
    }
    const key = `${dateKey}_${nis}`;
    const att = attendanceLookup.get(key);
    if (att) {
      return {
        code: 'H',
        tooltip: att.status === 'terlambat'
          ? `Hadir terlambat ${att.lateMinutes} mnt (${att.timeText})`
          : `Hadir tepat waktu (${att.timeText})`,
      };
    }
    const ovr = overrideLookup.get(key);
    if (ovr) {
      if (ovr.status === 'S') return { code: 'S', tooltip: `Sakit (sinkron wali kelas)${ovr.note ? ': ' + ovr.note : ''}` };
      if (ovr.status === 'I') return { code: 'I', tooltip: `Izin (sinkron wali kelas)${ovr.note ? ': ' + ovr.note : ''}` };
      if (ovr.status === 'A') return { code: 'TA', tooltip: `Alpa / Tidak Absen (sinkron wali kelas)` };
      if (ovr.status === 'H_MANUAL') {
        // Explicit requirement: Hadir manual wali kelas tetap tercatat TA pada rekap utama!
        return {
          code: 'TA',
          tooltip: 'Hadir manual wali kelas (tetap tercatat TA pada rekap utama)',
        };
      }
    }
    if (dateKey <= todayKey) {
      return { code: 'TA', tooltip: 'Tidak melakukan absensi' };
    }
    return { code: '-', tooltip: 'Belum berlangsung' };
  };

  const handleExport = () => {
    const rows = filteredStudents.map((s) => {
      let countH = 0;
      let countS = 0;
      let countI = 0;
      let countTA = 0;
      const row: Record<string, string | number> = {
        NIS: s.nis,
        Nama: s.name,
        Kelas: s.className,
      };
      for (const d of dayMeta) {
        const cell = computeCell(d.dateKey, s.nis, d.op.active);
        const colName = `${String(d.dayNumber).padStart(2, '0')}`;
        if (cell.code === 'LIBUR') {
          row[colName] = 'L';
        } else if (cell.code === 'H') {
          row[colName] = 'H';
          countH++;
        } else if (cell.code === 'S') {
          row[colName] = 'S';
          countS++;
        } else if (cell.code === 'I') {
          row[colName] = 'I';
          countI++;
        } else if (cell.code === 'TA') {
          row[colName] = 'TA';
          countTA++;
        } else {
          row[colName] = '';
        }
      }
      const totalDays = countH + countS + countI + countTA;
      row.Total_H = countH;
      row.Total_S = countS;
      row.Total_I = countI;
      row.Total_TA = countTA;
      row.Persen_Hadir = totalDays > 0 ? `${Math.round((countH / totalDays) * 100)}%` : '0%';
      return row;
    });
    exportRowsToExcel(rows, `Rekap_${selectedMonth}`, `Rekap_Kehadiran_${selectedMonth}.xlsx`);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0F2942]">Rekap Kehadiran Utama</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Periode {formatMonthLabel(selectedMonth)} · Sabtu, Minggu, dan tanggal libur berwarna merah
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => onChangeMonth(e.target.value)}
              className="px-3 py-2 text-xs font-medium bg-slate-50 border border-slate-300 rounded-lg cursor-pointer"
            />
            <button
              type="button"
              onClick={handleExport}
              disabled={filteredStudents.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Ekspor Excel
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative w-full sm:w-56">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau NIS..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
            <select
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg cursor-pointer"
            >
              <option value="ALL">Semua Kelas</option>
              {classes.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-[11px] font-medium text-slate-600">
            <span className="text-emerald-700 font-bold">H = Hadir</span>
            <span className="text-blue-700 font-bold">S = Sakit</span>
            <span className="text-amber-700 font-bold">I = Izin</span>
            <span className="text-red-700 font-bold">TA = Tidak Absen</span>
            <span className="inline-flex items-center gap-1 text-red-700">
              <span className="w-3 h-3 rounded-sm bg-red-100 border border-red-300 inline-block" />
              Libur/Akhir Pekan
            </span>
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[11px]">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-300 text-slate-700">
                <th className="sticky left-0 z-20 bg-slate-50 py-2.5 px-2.5 text-left border-r border-slate-200 min-w-[82px]">
                  NIS
                </th>
                <th className="sticky left-[82px] z-20 bg-slate-50 py-2.5 px-2.5 text-left border-r border-slate-200 min-w-[160px]">
                  Nama Siswa
                </th>
                <th className="py-2.5 px-2 text-left border-r border-slate-200 min-w-[68px]">
                  Kelas
                </th>
                {dayMeta.map((d) => (
                  <th
                    key={d.dateKey}
                    title={d.op.active ? d.dateKey : d.op.reason}
                    className={`py-1.5 px-1 text-center border-r border-slate-200 min-w-[28px] font-mono ${
                      !d.op.active ? 'bg-red-600 text-white' : d.dateKey === todayKey ? 'bg-[#0F2942] text-white' : ''
                    }`}
                  >
                    <div className="leading-none text-[10px] font-semibold">{d.dayNumber}</div>
                    <div className={`leading-tight text-[9px] font-normal ${!d.op.active ? 'text-red-100' : d.dateKey === todayKey ? 'text-slate-200' : 'text-slate-400'}`}>
                      {d.dayShort}
                    </div>
                  </th>
                ))}
                <th className="py-2 px-2 text-center border-r border-slate-200 bg-emerald-50 text-emerald-800 font-bold min-w-[34px]">
                  H
                </th>
                <th className="py-2 px-2 text-center border-r border-slate-200 bg-blue-50 text-blue-800 font-bold min-w-[34px]">
                  S
                </th>
                <th className="py-2 px-2 text-center border-r border-slate-200 bg-amber-50 text-amber-800 font-bold min-w-[34px]">
                  I
                </th>
                <th className="py-2 px-2 text-center border-r border-slate-200 bg-red-50 text-red-800 font-bold min-w-[38px]">
                  TA
                </th>
                <th className="py-2 px-2 text-center bg-slate-100 text-slate-800 font-bold min-w-[46px]">
                  %
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {filteredStudents.length === 0 ? (
                <tr>
                  <td colSpan={dayMeta.length + 8} className="py-12 text-center text-xs text-slate-500">
                    Belum ada data siswa untuk ditampilkan pada rekap.
                  </td>
                </tr>
              ) : (
                filteredStudents.map((s) => {
                  let countH = 0;
                  let countS = 0;
                  let countI = 0;
                  let countTA = 0;

                  const cells = dayMeta.map((d) => {
                    const c = computeCell(d.dateKey, s.nis, d.op.active);
                    if (c.code === 'H') countH++;
                    else if (c.code === 'S') countS++;
                    else if (c.code === 'I') countI++;
                    else if (c.code === 'TA') countTA++;
                    return { d, c };
                  });
                  const totalDays = countH + countS + countI + countTA;
                  const pct = totalDays > 0 ? Math.round((countH / totalDays) * 100) : 0;

                  return (
                    <tr key={s.nis} className="hover:bg-slate-50/70">
                      <td className="sticky left-0 z-10 bg-white py-2 px-2.5 font-mono text-slate-700 border-r border-slate-200 whitespace-nowrap tabular-nums">
                        {s.nis}
                      </td>
                      <td className="sticky left-[82px] z-10 bg-white py-2 px-2.5 font-medium text-slate-900 border-r border-slate-200 whitespace-nowrap truncate max-w-[180px]" title={s.name}>
                        {s.name}
                      </td>
                      <td className="py-2 px-2 text-slate-600 border-r border-slate-200 whitespace-nowrap">
                        {s.className}
                      </td>
                      {cells.map(({ d, c }) => (
                        <td
                          key={d.dateKey}
                          title={c.tooltip}
                          className={`py-1.5 px-0.5 text-center border-r border-slate-200 font-mono font-semibold ${
                            c.code === 'LIBUR'
                              ? 'bg-red-100/90 text-red-400'
                              : c.code === 'H'
                                ? 'bg-emerald-50/70 text-emerald-700'
                                : c.code === 'S'
                                  ? 'bg-blue-50/70 text-blue-700'
                                  : c.code === 'I'
                                    ? 'bg-amber-50/70 text-amber-800'
                                    : c.code === 'TA'
                                      ? 'bg-red-50/70 text-red-700'
                                      : 'text-slate-300'
                          }`}
                        >
                          {c.code === 'LIBUR' ? '' : c.code}
                        </td>
                      ))}
                      <td className="py-2 px-1.5 text-center font-mono font-bold text-emerald-800 border-r border-slate-200 tabular-nums">
                        {countH}
                      </td>
                      <td className="py-2 px-1.5 text-center font-mono font-bold text-blue-800 border-r border-slate-200 tabular-nums">
                        {countS}
                      </td>
                      <td className="py-2 px-1.5 text-center font-mono font-bold text-amber-800 border-r border-slate-200 tabular-nums">
                        {countI}
                      </td>
                      <td className="py-2 px-1.5 text-center font-mono font-bold text-red-700 border-r border-slate-200 tabular-nums">
                        {countTA}
                      </td>
                      <td className="py-2 px-1.5 text-center font-mono font-bold text-slate-800 bg-slate-50 tabular-nums">
                        {pct}%
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
