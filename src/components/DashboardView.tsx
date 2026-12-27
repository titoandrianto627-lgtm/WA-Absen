import { useMemo, useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Users,
  CheckCircle2,
  Clock,
  UserX,
  ScanLine,
  Search,
  Database,
  ArrowUpRight,
} from 'lucide-react';
import { SchoolCrest } from './SchoolCrest';
import type {
  AttendanceRecord,
  Holiday,
  MenuId,
  SchoolSettings,
  SemesterType,
  Student,
  UserRole,
} from '../types';
import {
  getDayOperationalStatus,
  getJakartaNowParts,
  isValidSafeHttpsOrLocalAsset,
} from '../lib/utils';

interface DashboardViewProps {
  settings: SchoolSettings;
  students: Student[];
  todayAttendance: AttendanceRecord[];
  holidays: Holiday[];
  userRole: UserRole;
  userDisplayName: string;
  userEmail: string;
  userPhotoUrl?: string;
  onChangeSemester: (semester: SemesterType) => Promise<void>;
  onNavigate: (menu: MenuId) => void;
}

function getGreetingByHour(timeText: string): string {
  const hour = Number(timeText.split(':')[0] || 8);
  if (hour < 11) return 'Selamat pagi';
  if (hour < 15) return 'Selamat siang';
  if (hour < 18) return 'Selamat sore';
  return 'Selamat malam';
}

export function DashboardView({
  settings,
  students,
  todayAttendance,
  holidays,
  userRole,
  userDisplayName,
  userEmail,
  userPhotoUrl,
  onChangeSemester,
  onNavigate,
}: DashboardViewProps) {
  const [nowParts, setNowParts] = useState(() => getJakartaNowParts());
  const [activitySearch, setActivitySearch] = useState('');
  const [activityFilter, setActivityFilter] = useState<'ALL' | 'tepat_waktu' | 'terlambat'>('ALL');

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

  const activeStudents = useMemo(() => students.filter((s) => s.active), [students]);

  const stats = useMemo(() => {
    const attendanceMap = new Map<string, AttendanceRecord>();
    for (const rec of todayAttendance) {
      attendanceMap.set(rec.nis, rec);
    }

    let onTime = 0;
    let late = 0;
    for (const s of activeStudents) {
      const rec = attendanceMap.get(s.nis);
      if (rec) {
        if (rec.status === 'terlambat') late++;
        else onTime++;
      }
    }

    const total = activeStudents.length;
    const present = onTime + late;
    const absent = Math.max(0, total - present);
    const pctPresent = total > 0 ? Math.round((present / total) * 100) : 0;

    return { total, onTime, late, present, absent, pctPresent };
  }, [activeStudents, todayAttendance]);

  const histogramData = useMemo(() => {
    const attendanceMap = new Map<string, AttendanceRecord>();
    for (const rec of todayAttendance) {
      attendanceMap.set(rec.nis, rec);
    }

    const classMap = new Map<
      string,
      { kelas: string; tepatWaktu: number; terlambat: number; tidakAbsen: number }
    >();
    for (const s of activeStudents) {
      const current = classMap.get(s.className) || {
        kelas: s.className,
        tepatWaktu: 0,
        terlambat: 0,
        tidakAbsen: 0,
      };
      const rec = attendanceMap.get(s.nis);
      if (rec) {
        if (rec.status === 'terlambat') current.terlambat += 1;
        else current.tepatWaktu += 1;
      } else {
        current.tidakAbsen += 1;
      }
      classMap.set(s.className, current);
    }

    return Array.from(classMap.values()).sort((a, b) => a.kelas.localeCompare(b.kelas, 'id'));
  }, [activeStudents, todayAttendance]);

  const recentActivities = useMemo(() => {
    const q = activitySearch.trim().toLowerCase();
    return [...todayAttendance]
      .filter((r) => (activityFilter === 'ALL' ? true : r.status === activityFilter))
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
      })
      .slice(0, 8);
  }, [todayAttendance, activitySearch, activityFilter]);

  const resolvedAdminPhoto =
    (isValidSafeHttpsOrLocalAsset(settings.adminPhotoUrl) ? settings.adminPhotoUrl : '') ||
    (isValidSafeHttpsOrLocalAsset(userPhotoUrl) ? userPhotoUrl : '');

  const displayAdminName =
    userRole === 'admin' && settings.adminDisplayName?.trim()
      ? settings.adminDisplayName
      : userDisplayName;

  const firstName = displayAdminName.split(' ')[0] || 'Admin';
  const greeting = getGreetingByHour(nowParts.timeText);

  return (
    <div className="space-y-6">
      {/* Greeting Header */}
      <div className="px-1">
        <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#1A1D21] dark:text-white">
          {greeting}, {firstName}
        </h2>
        <p className="text-sm text-neutral-500 dark:text-slate-400 mt-1">
          {settings.schoolName} · NPSN {settings.npsn} · {settings.statusAccreditation} · Kepala Sekolah: {settings.principalName}
        </p>
      </div>

      {/* TOP BENTO GRID (3 Columns matching reference) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Column 1: Clock, Primary Actions & School Mini Cards */}
        <div data-tilt="soft" className="xl:col-span-4 bg-gradient-to-br from-white via-[#F4F8FF] to-[#EAF2FF] dark:from-[#151A21] dark:via-[#161E2C] dark:to-[#132238] border border-sky-200/80 dark:border-sky-400/20 rounded-[24px] p-6 flex flex-col justify-between gap-5 shadow-[0_6px_20px_-8px_rgba(37,99,235,0.16)]">
          <div>
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-semibold text-sky-700 dark:text-sky-300">
                Waktu Sistem (WIB)
              </span>
              <select
                aria-label="Pilih Semester"
                value={settings.activeSemester}
                disabled={userRole !== 'admin'}
                onChange={(e) => void onChangeSemester(e.target.value as SemesterType)}
                className="px-3 py-1 text-xs font-semibold text-indigo-800 dark:text-indigo-200 bg-indigo-100/80 dark:bg-indigo-500/25 border border-indigo-200 dark:border-indigo-400/30 rounded-full focus:outline-none cursor-pointer disabled:opacity-75"
              >
                <option value="Ganjil" className="text-slate-900">Ganjil</option>
                <option value="Genap" className="text-slate-900">Genap</option>
              </select>
            </div>

            <div className="mt-2 font-mono text-4xl sm:text-[42px] font-bold tracking-tight text-slate-900 dark:text-white tabular-nums leading-none">
              {nowParts.timeText}
            </div>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
              {nowParts.readableDate} ·{' '}
              <span
                className={
                  opStatus.active
                    ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                    : 'font-semibold text-rose-600 dark:text-rose-400'
                }
              >
                {opStatus.active ? 'Sesi Aktif' : 'Scanner Nonaktif'}
              </span>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('scanner')}
              className="inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-white bg-gradient-to-r from-[#2563EB] to-[#4F46E5] hover:from-[#1D4ED8] hover:to-[#4338CA] rounded-full shadow-[0_6px_16px_-6px_rgba(37,99,235,0.6)] transition-all whitespace-nowrap cursor-pointer"
            >
              <ScanLine className="w-4 h-4" />
              Scanner
            </button>
            <button
              type="button"
              onClick={() => onNavigate(userRole === 'admin' ? 'students' : 'scanner')}
              className="inline-flex items-center justify-center gap-2 py-2.5 px-4 text-sm font-semibold text-teal-800 dark:text-teal-200 bg-teal-50 hover:bg-teal-100 dark:bg-teal-500/20 dark:hover:bg-teal-500/30 border border-teal-200 dark:border-teal-400/25 rounded-full transition-colors whitespace-nowrap cursor-pointer"
            >
              <Database className="w-4 h-4" />
              {userRole === 'admin' ? 'Siswa' : 'Live'}
            </button>
          </div>

          <div className="pt-4 border-t border-sky-200/70 dark:border-white/10">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-3">
              <span>Info Sesi</span>
              <span className="text-indigo-700 dark:text-indigo-300">TP {settings.academicYear}</span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div className="bg-sky-100/80 dark:bg-sky-500/15 border border-sky-200/80 dark:border-sky-400/20 rounded-2xl p-3">
                <p className="text-[11px] font-medium text-sky-800 dark:text-sky-300">Masuk</p>
                <p className="mt-1 font-mono text-sm font-bold text-sky-950 dark:text-white tabular-nums">
                  {settings.entryDeadline}
                </p>
                <p className="mt-0.5 text-[10px] text-sky-700 dark:text-sky-300 font-semibold">Batas WIB</p>
              </div>
              <div className="bg-violet-100/80 dark:bg-violet-500/15 border border-violet-200/80 dark:border-violet-400/20 rounded-2xl p-3">
                <p className="text-[11px] font-medium text-violet-800 dark:text-violet-300">Kelas</p>
                <p className="mt-1 font-mono text-sm font-bold text-violet-950 dark:text-white tabular-nums">
                  {histogramData.length}
                </p>
                <p className="mt-0.5 text-[10px] text-violet-700 dark:text-violet-300 font-semibold">Rombel</p>
              </div>
              <div
                className={`rounded-2xl p-3 border ${
                  opStatus.active
                    ? 'bg-emerald-100/80 dark:bg-emerald-500/15 border-emerald-200/80 dark:border-emerald-400/20'
                    : 'bg-rose-100/80 dark:bg-rose-500/15 border-rose-200/80 dark:border-rose-400/20'
                }`}
              >
                <p
                  className={`text-[11px] font-medium ${
                    opStatus.active
                      ? 'text-emerald-800 dark:text-emerald-300'
                      : 'text-rose-800 dark:text-rose-300'
                  }`}
                >
                  Hari
                </p>
                <p
                  className={`mt-1 text-xs font-bold truncate ${
                    opStatus.active
                      ? 'text-emerald-900 dark:text-emerald-200'
                      : 'text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {opStatus.active ? 'Efektif' : 'Libur'}
                </p>
                <p
                  className={`mt-0.5 text-[10px] truncate font-medium ${
                    opStatus.active
                      ? 'text-emerald-700 dark:text-emerald-300/80'
                      : 'text-rose-600 dark:text-rose-300/80'
                  }`}
                  title={opStatus.reason}
                >
                  {opStatus.isHoliday ? 'Agenda' : opStatus.isWeekend ? 'Akhir pekan' : 'Sekolah'}
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* Column 2: 2x2 Vibrant Colorful KPI Bento Grid */}
        <div className="xl:col-span-4 bg-white dark:bg-[#151A21] border border-neutral-200/80 dark:border-white/10 rounded-[24px] p-4 grid grid-cols-2 gap-3.5 shadow-[0_4px_18px_-6px_rgba(15,23,42,0.08)]">
          {/* Total Siswa — Coral Orange Gradient */}
          <div data-tilt="" className="rounded-[20px] p-5 bg-gradient-to-br from-[#FF7849] via-[#F2542D] to-[#D93F1E] text-white flex flex-col justify-between min-h-[144px] shadow-[0_10px_22px_-10px_rgba(242,84,45,0.65)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white/95">Total Siswa</span>
              <span className="w-8 h-8 rounded-full bg-white/25 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4 text-white" />
              </span>
            </div>
            <div>
              <p className="font-mono text-3xl sm:text-4xl font-bold tabular-nums leading-none">
                {stats.total}
              </p>
              <p className="mt-2 text-[11px] font-medium text-white/90">
                {histogramData.length} kelas aktif
              </p>
            </div>
          </div>

          {/* Tepat Waktu — Emerald Teal Gradient */}
          <div data-tilt="" className="rounded-[20px] p-5 bg-gradient-to-br from-[#2DD4BF] via-[#10B981] to-[#047857] text-white flex flex-col justify-between min-h-[144px] shadow-[0_10px_22px_-10px_rgba(16,185,129,0.6)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white/95">Tepat Waktu</span>
              <span className="w-8 h-8 rounded-full bg-white/25 flex items-center justify-center shrink-0 text-white">
                <CheckCircle2 className="w-4 h-4" />
              </span>
            </div>
            <div>
              <p className="font-mono text-3xl sm:text-4xl font-bold text-white tabular-nums leading-none">
                {stats.onTime}
              </p>
              <p className="mt-2 text-[11px] text-white/90 font-medium">
                Sebelum {settings.entryDeadline}
              </p>
            </div>
          </div>

          {/* Terlambat — Amber Gold Gradient */}
          <div data-tilt="" className="rounded-[20px] p-5 bg-gradient-to-br from-[#FBBF24] via-[#F59E0B] to-[#D97706] text-white flex flex-col justify-between min-h-[144px] shadow-[0_10px_22px_-10px_rgba(245,158,11,0.6)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white/95">Terlambat</span>
              <span className="w-8 h-8 rounded-full bg-white/25 flex items-center justify-center shrink-0 text-white">
                <Clock className="w-4 h-4" />
              </span>
            </div>
            <div>
              <p className="font-mono text-3xl sm:text-4xl font-bold text-white tabular-nums leading-none">
                {stats.late}
              </p>
              <p className="mt-2 text-[11px] text-white/95 font-medium">
                Lewat {settings.entryDeadline}
              </p>
            </div>
          </div>

          {/* Tidak Absen — Rose Magenta Gradient */}
          <div data-tilt="" className="rounded-[20px] p-5 bg-gradient-to-br from-[#FB7185] via-[#F43F5E] to-[#BE123C] text-white flex flex-col justify-between min-h-[144px] shadow-[0_10px_22px_-10px_rgba(225,29,72,0.6)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white/95">Tidak Absen</span>
              <span className="w-8 h-8 rounded-full bg-white/25 flex items-center justify-center shrink-0 text-white">
                <UserX className="w-4 h-4" />
              </span>
            </div>
            <div>
              <p className="font-mono text-3xl sm:text-4xl font-bold text-white tabular-nums leading-none">
                {stats.absent}
              </p>
              <p className="mt-2 text-[11px] text-white/95 font-medium">
                {stats.pctPresent}% hadir hari ini
              </p>
            </div>
          </div>
        </div>

        {/* Column 3: Histogram Kehadiran per Kelas */}
        <div data-tilt="soft" className="xl:col-span-4 bg-gradient-to-br from-white via-[#F9F6FF] to-[#F1EBFF] dark:from-[#151A21] dark:via-[#1B172B] dark:to-[#1E1933] border border-violet-200/80 dark:border-violet-400/20 rounded-[24px] p-6 flex flex-col justify-between shadow-[0_6px_20px_-8px_rgba(124,58,237,0.14)]">
          <div className="flex items-start justify-between gap-3 mb-3">
            <div>
              <h3 className="text-base font-bold text-violet-950 dark:text-white">
                Histogram per Kelas
              </h3>
              <p className="text-xs text-violet-700/80 dark:text-violet-300/80 mt-0.5">
                Tepat waktu, terlambat & belum absen
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-slate-700 dark:text-slate-300 shrink-0 font-medium">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#10B981]" />
                Hadir
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#EE5D2B]" />
                Absen/Telat
              </span>
            </div>
          </div>

          {histogramData.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-8 px-4 rounded-2xl bg-white/75 dark:bg-white/5 border border-dashed border-violet-300 dark:border-violet-400/30">
              <p className="text-sm font-semibold text-violet-950 dark:text-white">Belum ada data kelas</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Tambahkan siswa agar grafik kehadiran muncul otomatis.
              </p>
              {userRole === 'admin' && (
                <button
                  type="button"
                  onClick={() => onNavigate('students')}
                  className="mt-3 inline-flex items-center gap-1 px-3.5 py-1.5 rounded-full text-xs font-semibold text-white bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:from-violet-700 hover:to-fuchsia-700 shadow-sm cursor-pointer"
                >
                  Buka Database Siswa
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ) : (
            <div className="h-[240px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={histogramData.map((d) => ({
                    kelas: d.kelas,
                    tepatWaktu: d.tepatWaktu,
                    perluPerhatian: d.terlambat + d.tidakAbsen,
                    terlambat: d.terlambat,
                    tidakAbsen: d.tidakAbsen,
                  }))}
                  margin={{ top: 8, right: 6, left: -24, bottom: 0 }}
                  barSize={24}
                >
                  <defs>
                    <pattern
                      id="coralStripe"
                      patternUnits="userSpaceOnUse"
                      width="8"
                      height="8"
                      patternTransform="rotate(45)"
                    >
                      <rect width="8" height="8" fill="#EE5D2B" />
                      <line x1="0" y1="0" x2="0" y2="8" stroke="#F89B78" strokeWidth="2.5" />
                    </pattern>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" strokeOpacity={0.6} vertical={false} />
                  <XAxis
                    dataKey="kelas"
                    tick={{ fill: '#6B7280', fontSize: 11, fontWeight: 500 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: '#9CA3AF', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                    contentStyle={{
                      borderRadius: '14px',
                      border: '1px solid #E5E7EB',
                      fontSize: '12px',
                      boxShadow: '0 10px 30px -10px rgba(0,0,0,0.12)',
                    }}
                  />
                  <Bar
                    dataKey="tepatWaktu"
                    name="Tepat Waktu"
                    stackId="a"
                    fill="#10B981"
                    radius={[6, 6, 6, 6]}
                  />
                  <Bar
                    dataKey="perluPerhatian"
                    name="Terlambat / Tidak Absen"
                    stackId="a"
                    fill="url(#coralStripe)"
                    radius={[6, 6, 6, 6]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM BENTO GRID (Progress + Dual School/Admin Cards | Recent Activities Table) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        {/* Left Stack */}
        <div className="xl:col-span-4 flex flex-col gap-5">
          {/* Progress Meter Card */}
          <div data-tilt="soft" className="bg-gradient-to-br from-white via-[#F0FDF9] to-[#E6FAF4] dark:from-[#151A21] dark:via-[#112420] dark:to-[#0F2A26] border border-emerald-200/80 dark:border-emerald-400/20 rounded-[24px] p-6 shadow-[0_6px_20px_-8px_rgba(16,185,129,0.16)]">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-bold text-emerald-950 dark:text-white">
                Capaian Kehadiran Hari Ini
              </h3>
              <span className="font-mono text-sm font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {stats.pctPresent}%
              </span>
            </div>
            <div className="h-3.5 w-full rounded-full bg-emerald-100/80 dark:bg-white/10 striped-track overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#10B981] via-[#06B6D4] to-[#2563EB] transition-all duration-300"
                style={{ width: `${Math.min(100, stats.pctPresent)}%` }}
              />
            </div>
            <div className="mt-3 flex items-center justify-between text-xs text-slate-600 dark:text-slate-300">
              <span>
                <strong className="font-mono text-emerald-900 dark:text-emerald-200 tabular-nums">{stats.present}</strong> hadir dari target
              </span>
              <span className="font-mono font-semibold text-emerald-900 dark:text-emerald-200 tabular-nums">
                {stats.total} siswa
              </span>
            </div>
          </div>

          {/* Dual Institutional Identity Cards */}
          <div className="flex-1 bg-white dark:bg-[#151A21] border border-neutral-200/80 dark:border-white/10 rounded-[24px] p-6 shadow-[0_4px_18px_-6px_rgba(15,23,42,0.08)]">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-sm font-bold text-[#1A1D21] dark:text-white">
                Identitas & Petugas
              </h3>
              {userRole === 'admin' && (
                <button
                  type="button"
                  onClick={() => onNavigate('settings')}
                  className="text-xs font-semibold text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-500/30 bg-indigo-50 dark:bg-indigo-500/20 border border-indigo-200/80 dark:border-indigo-400/25 px-3 py-1 rounded-full cursor-pointer transition-colors"
                >
                  Atur
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* Royal Blue-Indigo Card: School Profile */}
              <div data-tilt="" className="rounded-[18px] bg-gradient-to-br from-[#1E3A8A] via-[#2563EB] to-[#4338CA] text-white p-4 flex flex-col justify-between min-h-[136px] shadow-[0_10px_20px_-10px_rgba(37,99,235,0.65)]">
                <div className="flex items-center justify-between gap-2">
                  <SchoolCrest src={settings.schoolLogoUrl} sizeClass="w-8 h-8" />
                  <span className="text-[10px] font-medium text-white/85">
                    {settings.statusAccreditation}
                  </span>
                </div>
                <div>
                  <p className="text-[11px] text-white/75">NPSN {settings.npsn}</p>
                  <p className="text-xs font-bold leading-snug mt-0.5 line-clamp-2">
                    {settings.schoolName}
                  </p>
                </div>
              </div>

              {/* Sunset Coral-Pink Card: Admin / Petugas Profile */}
              <div data-tilt="" className="rounded-[18px] bg-gradient-to-br from-[#F97316] via-[#EC4899] to-[#BE185D] text-white p-4 flex flex-col justify-between min-h-[136px] shadow-[0_10px_20px_-10px_rgba(236,72,153,0.6)]">
                <div className="flex items-center justify-between gap-2">
                  {resolvedAdminPhoto ? (
                    <img
                      src={resolvedAdminPhoto}
                      alt={displayAdminName}
                      referrerPolicy="no-referrer"
                      className="w-8 h-8 rounded-full object-cover ring-2 ring-white/50"
                    />
                  ) : (
                    <div className="w-8 h-8 rounded-full bg-white/25 text-white font-bold text-xs flex items-center justify-center">
                      {displayAdminName.slice(0, 2).toUpperCase()}
                    </div>
                  )}
                  <span className="text-[10px] font-semibold text-white/95">
                    {userRole === 'admin' ? 'Admin' : 'Piket'}
                  </span>
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold truncate">{displayAdminName}</p>
                  <p className="text-[10px] text-white/85 truncate mt-0.5">{userEmail}</p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Recent Activities (Live Attendance Feed Table) */}
        <div className="xl:col-span-8 bg-white dark:bg-[#151A21] border border-neutral-200/80 dark:border-white/10 rounded-[24px] p-6 flex flex-col shadow-[0_2px_12px_-4px_rgba(15,23,42,0.05)]">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="text-base font-bold text-[#1A1D21] dark:text-white">
                Aktivitas Absensi Terbaru
              </h3>
              <p className="text-xs text-neutral-500 dark:text-slate-400 mt-0.5">
                {todayAttendance.length} pemindaian hari ini ({nowParts.dateKey})
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={activitySearch}
                  onChange={(e) => setActivitySearch(e.target.value)}
                  placeholder="Cari siswa..."
                  className="pl-8 pr-3 py-1.5 text-xs bg-[#F7F8FA] dark:bg-white/5 border border-neutral-200 dark:border-white/10 rounded-full focus:outline-none focus:ring-2 focus:ring-[#EE5D2B]/25 w-44 sm:w-52"
                />
              </div>
              <select
                aria-label="Filter status"
                value={activityFilter}
                onChange={(e) => setActivityFilter(e.target.value as 'ALL' | 'tepat_waktu' | 'terlambat')}
                className="px-3 py-1.5 text-xs font-medium bg-[#F7F8FA] dark:bg-white/5 border border-neutral-200 dark:border-white/10 rounded-full cursor-pointer"
              >
                <option value="ALL" className="text-slate-900">Semua</option>
                <option value="tepat_waktu" className="text-slate-900">Tepat Waktu</option>
                <option value="terlambat" className="text-slate-900">Terlambat</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-gradient-to-r from-indigo-50 via-sky-50 to-emerald-50 dark:from-indigo-500/15 dark:via-sky-500/10 dark:to-emerald-500/15 text-xs font-semibold text-indigo-900 dark:text-slate-200">
                  <th className="py-3 px-4 rounded-l-xl whitespace-nowrap">NIS</th>
                  <th className="py-3 px-4 whitespace-nowrap">Nama Siswa</th>
                  <th className="py-3 px-4 whitespace-nowrap">Kelas</th>
                  <th className="py-3 px-4 whitespace-nowrap">Status</th>
                  <th className="py-3 px-4 whitespace-nowrap">Waktu Scan</th>
                  <th className="py-3 px-4 rounded-r-xl text-right whitespace-nowrap">Metode</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-white/5 text-sm">
                {recentActivities.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-12 px-4 text-center text-xs text-neutral-500 dark:text-slate-400">
                      {todayAttendance.length === 0
                        ? 'Belum ada aktivitas pemindaian hari ini. Buka menu Scanner untuk mulai absensi.'
                        : 'Tidak ada data yang cocok dengan filter.'}
                    </td>
                  </tr>
                ) : (
                  recentActivities.map((rec) => (
                    <tr
                      key={rec.id}
                      className="hover:bg-[#F7F8FA]/80 dark:hover:bg-white/5 transition-colors"
                    >
                      <td className="py-3 px-4 font-mono text-xs text-neutral-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {rec.nis}
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#1A1D21] dark:text-white whitespace-nowrap">
                        {rec.studentName}
                      </td>
                      <td className="py-3 px-4 text-xs text-neutral-600 dark:text-slate-300 whitespace-nowrap">
                        {rec.className}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold whitespace-nowrap">
                        {rec.status === 'terlambat' ? (
                          <span className="text-[#EE5D2B]">Terlambat (+{rec.lateMinutes} mnt)</span>
                        ) : (
                          <span className="text-emerald-700 dark:text-emerald-400">Tepat Waktu</span>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-neutral-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
                        {rec.timeText} WIB
                      </td>
                      <td className="py-3 px-4 text-xs text-neutral-500 dark:text-slate-400 text-right whitespace-nowrap">
                        {rec.method === 'qr_camera'
                          ? 'Kamera'
                          : rec.method === 'manual_admin'
                            ? 'Manual'
                            : 'USB'}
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
