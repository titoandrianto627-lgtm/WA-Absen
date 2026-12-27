import { useState, useMemo } from 'react';
import { Download, Search } from 'lucide-react';
import { exportRowsToExcel, getSanctionCategory } from '../lib/utils';
import type { AttendanceRecord } from '../types';

interface DisciplineViewProps {
  monthAttendance: AttendanceRecord[];
  selectedMonth: string;
  onChangeMonth: (monthKey: string) => void;
}

export function DisciplineView({
  monthAttendance,
  selectedMonth,
  onChangeMonth,
}: DisciplineViewProps) {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');
  const [levelFilter, setLevelFilter] = useState<'ALL' | 'Ringan' | 'Sedang' | 'Berat'>('ALL');

  const lateRecords = useMemo(
    () => monthAttendance.filter((r) => r.status === 'terlambat' && r.lateMinutes > 0),
    [monthAttendance]
  );

  const classes = useMemo(() => {
    const set = new Set<string>();
    for (const r of lateRecords) set.add(r.className);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [lateRecords]);

  const summaryRows = useMemo(() => {
    const byNis = new Map<
      string,
      {
        nis: string;
        name: string;
        className: string;
        lateCount: number;
        totalMinutes: number;
        lastDate: string;
        lastTime: string;
      }
    >();

    for (const r of lateRecords) {
      const prev = byNis.get(r.nis) || {
        nis: r.nis,
        name: r.studentName,
        className: r.className,
        lateCount: 0,
        totalMinutes: 0,
        lastDate: r.dateKey,
        lastTime: r.timeText,
      };
      prev.lateCount += 1;
      prev.totalMinutes += r.lateMinutes;
      if (r.dateKey > prev.lastDate || (r.dateKey === prev.lastDate && r.timeText > prev.lastTime)) {
        prev.lastDate = r.dateKey;
        prev.lastTime = r.timeText;
      }
      byNis.set(r.nis, prev);
    }

    const q = search.trim().toLowerCase();
    return Array.from(byNis.values())
      .map((row) => ({
        ...row,
        sanction: getSanctionCategory(row.totalMinutes, row.lateCount),
      }))
      .filter((row) => (classFilter === 'ALL' ? true : row.className === classFilter))
      .filter((row) => (levelFilter === 'ALL' ? true : row.sanction.level === levelFilter))
      .filter((row) => {
        if (!q) return true;
        return (
          row.nis.toLowerCase().includes(q) ||
          row.name.toLowerCase().includes(q) ||
          row.className.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.totalMinutes - a.totalMinutes);
  }, [lateRecords, classFilter, levelFilter, search]);

  const handleExport = () => {
    const rows = summaryRows.map((r) => ({
      NIS: r.nis,
      Nama: r.name,
      Kelas: r.className,
      Frekuensi_Terlambat: r.lateCount,
      Total_Menit_Terlambat: r.totalMinutes,
      Terakhir_Terlambat: `${r.lastDate} ${r.lastTime}`,
      Kategori_Sanksi: r.sanction.level,
      Tindak_Lanjut: r.sanction.action,
    }));
    exportRowsToExcel(rows, 'Kedisiplinan', `Laporan_Kedisiplinan_${selectedMonth}.xlsx`);
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0F2942]">Kedisiplinan & Keterlambatan Siswa</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Akumulasi menit keterlambatan dan kategori sanksi pembinaan bulan {selectedMonth}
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
              disabled={summaryRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Ekspor Excel
            </button>
          </div>
        </div>

        {/* Criteria summary bar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-slate-100 text-xs">
          <div className="bg-sky-50/70 border border-sky-200/80 rounded-lg p-3">
            <p className="font-bold text-sky-900">Ringan (1–15 menit / 1x)</p>
            <p className="text-sky-800/85 mt-0.5">Teguran lisan & catatan petugas piket</p>
          </div>
          <div className="bg-amber-50/70 border border-amber-200/80 rounded-lg p-3">
            <p className="font-bold text-amber-900">Sedang (16–45 menit / 2x)</p>
            <p className="text-amber-800/85 mt-0.5">Pembinaan wali kelas & surat pernyataan</p>
          </div>
          <div className="bg-red-50/70 border border-red-200/80 rounded-lg p-3">
            <p className="font-bold text-red-900">Berat (&gt;45 menit / ≥3x)</p>
            <p className="text-red-800/85 mt-0.5">Panggilan orang tua & pembinaan Guru BK</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau NIS..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20"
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
          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value as 'ALL' | 'Ringan' | 'Sedang' | 'Berat')}
            className="px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg cursor-pointer"
          >
            <option value="ALL">Semua Sanksi</option>
            <option value="Ringan">Ringan</option>
            <option value="Sedang">Sedang</option>
            <option value="Berat">Berat</option>
          </select>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th className="py-3 px-4 whitespace-nowrap">NIS</th>
                <th className="py-3 px-4 whitespace-nowrap">Nama Siswa</th>
                <th className="py-3 px-4 whitespace-nowrap">Kelas</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Frekuensi</th>
                <th className="py-3 px-4 text-right whitespace-nowrap">Total Menit</th>
                <th className="py-3 px-4 whitespace-nowrap">Terakhir Terlambat</th>
                <th className="py-3 px-4 whitespace-nowrap">Kategori Sanksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {summaryRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center text-xs text-slate-500">
                    Tidak ada catatan keterlambatan siswa pada periode ini.
                  </td>
                </tr>
              ) : (
                summaryRows.map((row) => (
                  <tr key={row.nis} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                      {row.nis}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                      {row.name}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {row.className}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-800 text-right tabular-nums">
                      {row.lateCount}x
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs font-bold text-amber-800 text-right tabular-nums">
                      {row.totalMinutes} mnt
                    </td>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                      {row.lastDate} · {row.lastTime}
                    </td>
                    <td className="py-2.5 px-4 text-xs">
                      <p
                        className={`font-bold ${
                          row.sanction.level === 'Berat'
                            ? 'text-red-700'
                            : row.sanction.level === 'Sedang'
                              ? 'text-amber-800'
                              : 'text-sky-800'
                        }`}
                      >
                        {row.sanction.level}
                      </p>
                      <p className="text-[11px] text-slate-500">{row.sanction.action}</p>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
