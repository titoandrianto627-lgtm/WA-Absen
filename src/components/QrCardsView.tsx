import { useState, useMemo, useEffect, useCallback } from 'react';
import QRCode from 'qrcode';
import {
  Search,
  ArrowDownAZ,
  ArrowUpZA,
  CheckSquare,
  Square,
  Printer,
  Download,
  Info,
  Loader2,
  X,
} from 'lucide-react';
import { SchoolCrest } from './SchoolCrest';
import { speakIndonesian } from '../lib/soundEffects';
import type { SchoolSettings, Student } from '../types';

interface QrCardsViewProps {
  settings: SchoolSettings;
  students: Student[];
}

const CARD_WIDTH_PX = 638; // 53.98 mm @ 300 DPI
const CARD_HEIGHT_PX = 1011; // 85.60 mm @ 300 DPI
const INITIAL_RENDER_LIMIT = 60;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current) lines.push(current);

  if (lines.length === maxLines) {
    const lastIdx = maxLines - 1;
    let last = lines[lastIdx];
    while (ctx.measureText(last).width > maxWidth && last.length > 3) {
      last = `${last.slice(0, -4)}...`;
    }
    lines[lastIdx] = last;
  }

  return lines;
}

async function renderCardPngDataUrl(student: Student, settings: SchoolSettings): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH_PX;
  canvas.height = CARD_HEIGHT_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia.');

  const W = CARD_WIDTH_PX;
  const H = CARD_HEIGHT_PX;

  // Background white with rounded corners clip
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, W, H);

  // Subtle background diamond watermark (matching clean KTP portrait style)
  ctx.save();
  ctx.translate(W / 2, H * 0.56);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = 'rgba(15, 41, 66, 0.032)';
  ctx.fillRect(-230, -230, 460, 460);
  ctx.restore();

  // Left crimson red triangle accent
  ctx.beginPath();
  ctx.moveTo(0, H * 0.43);
  ctx.lineTo(132, H * 0.56);
  ctx.lineTo(0, H * 0.69);
  ctx.closePath();
  ctx.fillStyle = '#DC2626';
  ctx.fill();

  // Secondary subtle red accent triangle on bottom-left edge
  ctx.beginPath();
  ctx.moveTo(0, H * 0.61);
  ctx.lineTo(74, H * 0.69);
  ctx.lineTo(0, H * 0.77);
  ctx.closePath();
  ctx.fillStyle = '#991B1B';
  ctx.fill();

  // Bottom-right diagonal corner ribbon
  ctx.beginPath();
  ctx.moveTo(W * 0.76, H);
  ctx.lineTo(W, H * 0.855);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fillStyle = '#DC2626';
  ctx.fill();

  // Outer card thin border
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 3;
  drawRoundedRect(ctx, 1.5, 1.5, W - 3, H - 3, 28);
  ctx.stroke();

  // Header Logo (if available)
  const logoSrc = settings.schoolLogoUrl || '/assets/aistudio/SAPA_MAJA__Absensi_QR_Camp_ernik_808d030c.png';
  const logoImg = await loadImage(logoSrc);
  if (logoImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(82, 86, 40, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(logoImg, 42, 46, 80, 80);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(82, 86, 40, 0, Math.PI * 2);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    ctx.fillStyle = '#0F2942';
    ctx.beginPath();
    ctx.arc(82, 86, 38, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SM', 82, 87);
  }

  // Header Left Text: SAPA MAJA + subtitle
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#0F172A';
  ctx.font = '800 32px sans-serif';
  ctx.fillText('SAPA MAJA', 142, 58);

  ctx.fillStyle = '#64748B';
  ctx.font = '600 18px sans-serif';
  ctx.fillText('KARTU ABSENSI SISWA', 142, 96);

  // Header Right Text: SMAN1 / MAJALAYA
  ctx.textAlign = 'right';
  ctx.fillStyle = '#DC2626';
  ctx.font = '800 28px sans-serif';
  ctx.fillText('SMAN 1', W - 46, 58);
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 19px sans-serif';
  ctx.fillText('MAJALAYA', W - 46, 94);

  // Header divider line
  ctx.beginPath();
  ctx.moveTo(42, 152);
  ctx.lineTo(W - 42, 152);
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Student Name (uppercase, centered, up to 2 lines)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#0F172A';
  const nameUpper = student.name.toUpperCase();
  ctx.font = nameUpper.length > 26 ? '800 31px sans-serif' : '800 35px sans-serif';
  const nameLines = wrapTextLines(ctx, nameUpper, W - 96, 2);
  let yCursor = nameLines.length > 1 ? 238 : 262;
  for (const line of nameLines) {
    ctx.fillText(line, W / 2, yCursor);
    yCursor += 42;
  }

  // NIS
  ctx.fillStyle = '#334155';
  ctx.font = '600 23px monospace';
  ctx.fillText(`NIS : ${student.nis}`, W / 2, yCursor + 20);

  // Class label
  ctx.fillStyle = '#B91C1C';
  ctx.font = '800 26px sans-serif';
  ctx.fillText(`KELAS ${student.className.toUpperCase()}`, W / 2, yCursor + 66);

  // QR Container card
  const qrPayload = student.qrPayload || `SAPAMAJA:${student.nis}`;
  const qrSize = 370;
  const qrBoxSize = qrSize + 44;
  const qrBoxX = (W - qrBoxSize) / 2;
  const qrBoxY = 446;

  ctx.save();
  ctx.shadowColor = 'rgba(15, 23, 42, 0.08)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = '#FFFFFF';
  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 26);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 2.5;
  drawRoundedRect(ctx, qrBoxX, qrBoxY, qrBoxSize, qrBoxSize, 26);
  ctx.stroke();

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, qrPayload, {
    width: qrSize,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#FFFFFF' },
  });
  ctx.drawImage(qrCanvas, qrBoxX + 22, qrBoxY + 22, qrSize, qrSize);

  // Bottom payload code
  ctx.fillStyle = '#475569';
  ctx.font = '600 20px monospace';
  ctx.textAlign = 'center';
  ctx.fillText(qrPayload, W / 2, H - 72);

  return canvas.toDataURL('image/png');
}

function QrCardImage({ payload }: { payload: string }) {
  const [src, setSrc] = useState<string>('');

  useEffect(() => {
    let alive = true;
    void QRCode.toDataURL(payload, {
      width: 320,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' },
    })
      .then((url) => {
        if (alive) setSrc(url);
      })
      .catch(() => {
        if (alive) setSrc('');
      });
    return () => {
      alive = false;
    };
  }, [payload]);

  if (!src) {
    return (
      <div className="w-full aspect-square bg-slate-100 rounded-lg animate-pulse flex items-center justify-center">
        <Loader2 className="w-5 h-5 text-slate-400 animate-spin" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`QR ${payload}`}
      className="w-full h-full object-contain block select-none"
      draggable={false}
    />
  );
}

interface SingleQrCardProps {
  student: Student;
  settings: SchoolSettings;
  selected: boolean;
  onToggleSelect: (nis: string) => void;
  onDownloadPng: (student: Student) => void;
  downloading: boolean;
}

function SingleQrCard({
  student,
  settings,
  selected,
  onToggleSelect,
  onDownloadPng,
  downloading,
}: SingleQrCardProps) {
  const qrPayload = student.qrPayload || `SAPAMAJA:${student.nis}`;

  return (
    <div
      className={`qr-card-outer flex flex-col rounded-2xl border p-3 transition-all ${
        selected
          ? 'bg-red-50/70 border-red-400 shadow-[0_6px_24px_-12px_rgba(220,38,38,0.35)]'
          : 'bg-white border-slate-200/90 hover:border-slate-300 shadow-[0_4px_18px_-12px_rgba(15,23,42,0.18)]'
      }`}
    >
      {/* Top selection row (hidden when printing) */}
      <div className="no-print flex items-center justify-between gap-2 pb-2.5 px-0.5">
        <button
          type="button"
          onClick={() => onToggleSelect(student.nis)}
          className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 hover:text-slate-900 cursor-pointer min-w-0"
        >
          {selected ? (
            <CheckSquare className="w-4 h-4 text-red-600 shrink-0" />
          ) : (
            <Square className="w-4 h-4 text-slate-400 shrink-0" />
          )}
          <span className="truncate">{student.className}</span>
        </button>
        <span className="font-mono text-[11px] text-slate-400 shrink-0 tabular-nums">
          5,4×8,6 cm
        </span>
      </div>

      {/* Actual KTP Portrait Card Surface (ALWAYS crisp white even in dark mode!) */}
      <div
        className={`qr-print-card qr-card-surface relative w-full aspect-[53.98/85.6] rounded-xl border overflow-hidden flex flex-col justify-between p-3.5 ${
          selected ? 'border-red-300 border-dashed' : 'border-slate-200 border-dashed'
        }`}
        style={{ backgroundColor: '#FFFFFF', color: '#0F172A' }}
      >
        {/* Subtle center diamond watermark */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[56%] -translate-x-1/2 -translate-y-1/2 w-[72%] aspect-square rotate-45 rounded-sm"
          style={{ backgroundColor: 'rgba(15, 41, 66, 0.035)' }}
        />

        {/* Left crimson geometric wedge */}
        <svg
          aria-hidden="true"
          viewBox="0 0 100 180"
          className="pointer-events-none absolute left-0 top-[36%] h-[42%] w-auto"
          preserveAspectRatio="none"
        >
          <polygon points="0,0 82,72 0,144" fill="#DC2626" />
          <polygon points="0,98 46,138 0,178" fill="#991B1B" />
        </svg>

        {/* Bottom-right crimson corner triangle */}
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          className="pointer-events-none absolute right-0 bottom-0 w-[26%] aspect-square"
          preserveAspectRatio="none"
        >
          <polygon points="100,0 100,100 0,100" fill="#DC2626" />
        </svg>

        {/* Header */}
        <div
          className="relative z-10 flex items-center justify-between gap-2 pb-2.5"
          style={{ borderBottom: '1px solid #E2E8F0' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <SchoolCrest
              src={settings.schoolLogoUrl}
              sizeClass="w-8 h-8 shrink-0"
              alt="Logo SAPA MAJA"
            />
            <div className="min-w-0 leading-tight">
              <p
                className="font-display font-extrabold text-[11px] tracking-tight truncate"
                style={{ color: '#0F172A' }}
              >
                SAPA MAJA
              </p>
              <p
                className="text-[7.5px] font-semibold tracking-wider uppercase truncate"
                style={{ color: '#64748B' }}
              >
                Kartu Absensi Siswa
              </p>
            </div>
          </div>
          <div className="text-right leading-none shrink-0">
            <p className="font-display font-extrabold text-[11px]" style={{ color: '#DC2626' }}>
              SMAN 1
            </p>
            <p
              className="font-display font-bold text-[7.5px] tracking-wider uppercase mt-0.5"
              style={{ color: '#0F172A' }}
            >
              MAJALAYA
            </p>
          </div>
        </div>

        {/* Center Identity & QR */}
        <div className="relative z-10 flex-1 flex flex-col items-center justify-center text-center gap-2 py-2 px-1">
          <div className="space-y-0.5 w-full">
            <p
              className="font-display font-extrabold text-[12px] sm:text-[13px] leading-tight uppercase line-clamp-2"
              style={{ color: '#0F172A' }}
            >
              {student.name}
            </p>
            <p className="font-mono text-[9.5px] font-semibold tabular-nums" style={{ color: '#334155' }}>
              NIS : {student.nis}
            </p>
            <p
              className="text-[9.5px] font-extrabold uppercase tracking-wide"
              style={{ color: '#B91C1C' }}
            >
              KELAS {student.className}
            </p>
          </div>

          <div
            className="w-[68%] aspect-square rounded-xl p-2 shadow-sm flex items-center justify-center"
            style={{ backgroundColor: '#FFFFFF', border: '1px solid #E2E8F0' }}
          >
            <QrCardImage payload={qrPayload} />
          </div>
        </div>

        {/* Footer payload */}
        <div className="relative z-10 text-center pb-0.5">
          <p className="font-mono text-[8.5px] font-semibold truncate" style={{ color: '#475569' }}>
            {qrPayload}
          </p>
        </div>
      </div>

      {/* Bottom quick action (hidden when printing) */}
      <div className="no-print pt-2.5 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onDownloadPng(student)}
          disabled={downloading}
          className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 text-[11px] font-semibold text-[#0F2942] bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
        >
          {downloading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Download className="w-3.5 h-3.5" />
          )}
          PNG 300 DPI
        </button>
      </div>
    </div>
  );
}

export function QrCardsView({ settings, students }: QrCardsViewProps) {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');
  const [sortAsc, setSortAsc] = useState(true);
  const [selectedNis, setSelectedNis] = useState<Set<string>>(() => new Set());
  const [showAll, setShowAll] = useState(false);
  const [downloadingNis, setDownloadingNis] = useState<string | null>(null);
  const [batchDownloading, setBatchDownloading] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [printingSelectedOnly, setPrintingSelectedOnly] = useState(false);

  const activeStudents = useMemo(() => students.filter((s) => s.active !== false), [students]);

  const classOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const s of activeStudents) {
      counts.set(s.className, (counts.get(s.className) || 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0], 'id'));
  }, [activeStudents]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeStudents
      .filter((s) => (classFilter === 'ALL' ? true : s.className === classFilter))
      .filter((s) => {
        if (!q) return true;
        const payload = (s.qrPayload || `SAPAMAJA:${s.nis}`).toLowerCase();
        return (
          s.name.toLowerCase().includes(q) ||
          s.nis.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q) ||
          payload.includes(q)
        );
      })
      .sort((a, b) =>
        sortAsc
          ? a.name.localeCompare(b.name, 'id')
          : b.name.localeCompare(a.name, 'id')
      );
  }, [activeStudents, classFilter, search, sortAsc]);

  const allFilteredSelected =
    filteredStudents.length > 0 && filteredStudents.every((s) => selectedNis.has(s.nis));

  const toggleSelect = useCallback((nis: string) => {
    setSelectedNis((prev) => {
      const next = new Set(prev);
      if (next.has(nis)) {
        next.delete(nis);
      } else {
        next.add(nis);
      }
      return next;
    });
  }, []);

  const handleToggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedNis((prev) => {
        const next = new Set(prev);
        for (const s of filteredStudents) next.delete(s.nis);
        return next;
      });
    } else {
      setSelectedNis((prev) => {
        const next = new Set(prev);
        for (const s of filteredStudents) next.add(s.nis);
        return next;
      });
    }
  };

  const triggerDownload = (dataUrl: string, fileName: string) => {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleDownloadOne = useCallback(
    async (student: Student) => {
      setDownloadingNis(student.nis);
      try {
        const dataUrl = await renderCardPngDataUrl(student, settings);
        const safeName = student.name.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 40);
        triggerDownload(dataUrl, `KartuQR_${student.nis}_${safeName}.png`);
        speakIndonesian(`Kartu QR ${student.name} berhasil diunduh`);
      } finally {
        setDownloadingNis(null);
      }
    },
    [settings]
  );

  const targetForActions = useMemo(() => {
    if (selectedNis.size > 0) {
      return activeStudents.filter((s) => selectedNis.has(s.nis));
    }
    return filteredStudents;
  }, [activeStudents, filteredStudents, selectedNis]);

  const handlePrint = () => {
    if (targetForActions.length === 0) return;
    setPrintingSelectedOnly(selectedNis.size > 0);
    setShowAll(true);
    speakIndonesian(`Menyiapkan cetak ${targetForActions.length} kartu QR`);
    window.setTimeout(() => {
      window.print();
      window.setTimeout(() => setPrintingSelectedOnly(false), 400);
    }, 280);
  };

  const handleBatchDownloadPng = async () => {
    if (targetForActions.length === 0 || batchDownloading) return;
    const batch = targetForActions.slice(0, 30);
    setBatchDownloading(true);
    setBatchProgress({ done: 0, total: batch.length });
    try {
      for (let i = 0; i < batch.length; i++) {
        const student = batch[i];
        const dataUrl = await renderCardPngDataUrl(student, settings);
        const safeName = student.name.replace(/[^a-zA-Z0-9]+/g, '_').slice(0, 40);
        triggerDownload(dataUrl, `KartuQR_${student.nis}_${safeName}.png`);
        setBatchProgress({ done: i + 1, total: batch.length });
        await new Promise((r) => window.setTimeout(r, 140));
      }
      speakIndonesian(`Berhasil mengunduh ${batch.length} kartu QR`);
    } finally {
      setBatchDownloading(false);
      setBatchProgress(null);
    }
  };

  const cardsToDisplay = useMemo(() => {
    const base = printingSelectedOnly ? targetForActions : filteredStudents;
    if (showAll || base.length <= INITIAL_RENDER_LIMIT) return base;
    return base.slice(0, INITIAL_RENDER_LIMIT);
  }, [filteredStudents, printingSelectedOnly, showAll, targetForActions]);

  const hasMoreCards = !printingSelectedOnly && !showAll && filteredStudents.length > INITIAL_RENDER_LIMIT;

  return (
    <div className="space-y-5">
      {/* Control Toolbar Card */}
      <div className="no-print bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-[0_4px_18px_-12px_rgba(15,23,42,0.12)]">
        <div className="flex flex-wrap items-center gap-3">
          {/* Search */}
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama siswa, NIS, atau kode QR..."
              className="w-full pl-10 pr-8 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-full focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 focus:border-[#0F2942]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Hapus pencarian"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Class Filter */}
          <select
            value={classFilter}
            onChange={(e) => {
              setClassFilter(e.target.value);
              setShowAll(false);
            }}
            className="py-2.5 px-4 text-sm font-medium bg-slate-50 border border-slate-200 rounded-full focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 cursor-pointer"
          >
            <option value="ALL">Semua Kelas ({activeStudents.length})</option>
            {classOptions.map(([cls, count]) => (
              <option key={cls} value={cls}>
                {cls} ({count})
              </option>
            ))}
          </select>

          {/* Sort A-Z / Z-A */}
          <button
            type="button"
            onClick={() => setSortAsc((v) => !v)}
            className="inline-flex items-center gap-1.5 py-2.5 px-4 text-xs font-semibold text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-full transition-colors cursor-pointer whitespace-nowrap"
          >
            {sortAsc ? <ArrowDownAZ className="w-4 h-4" /> : <ArrowUpZA className="w-4 h-4" />}
            {sortAsc ? 'A–Z' : 'Z–A'}
          </button>

          {/* Select All */}
          <button
            type="button"
            onClick={handleToggleSelectAll}
            disabled={filteredStudents.length === 0}
            className="inline-flex items-center gap-1.5 py-2.5 px-4 text-xs font-semibold text-slate-700 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-full transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <CheckSquare className="w-4 h-4 text-sky-700" />
            {allFilteredSelected
              ? `Batal Pilih (${filteredStudents.length})`
              : `Pilih Semua (${filteredStudents.length})`}
          </button>
        </div>

        {/* Action Row + Selection Counter */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrint}
              disabled={targetForActions.length === 0}
              className="inline-flex items-center gap-2 py-2 px-4 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-full transition-colors cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-4 h-4" />
              Cetak Kartu ({targetForActions.length})
            </button>
            <button
              type="button"
              onClick={() => void handleBatchDownloadPng()}
              disabled={targetForActions.length === 0 || batchDownloading}
              className="inline-flex items-center gap-2 py-2 px-4 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-full transition-colors cursor-pointer disabled:opacity-50"
            >
              {batchDownloading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              {batchProgress
                ? `Mengunduh ${batchProgress.done}/${batchProgress.total}...`
                : `Unduh PNG (${Math.min(targetForActions.length, 30)})`}
            </button>
            {selectedNis.size > 0 && (
              <button
                type="button"
                onClick={() => setSelectedNis(new Set())}
                className="text-xs font-semibold text-red-700 hover:underline px-2 cursor-pointer"
              >
                Reset Pilihan ({selectedNis.size})
              </button>
            )}
          </div>
          {targetForActions.length > 30 && (
            <span className="text-[11px] text-slate-500">
              Unduhan PNG massal dibatasi 30 kartu sekaligus agar browser tetap ringan (untuk semua kartu gunakan <strong>Cetak → Simpan PDF</strong>).
            </span>
          )}
        </div>

        {/* Precision Print Tip Banner */}
        <div className="flex items-start gap-2.5 px-4 py-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs leading-relaxed">
          <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <p>
            <strong>Tips Cetak Presisi KTP:</strong> Pada dialog cetak browser, atur{' '}
            <strong>Paper Size = A4</strong>, <strong>Scale = 100% (Actual Size)</strong>, dan centang{' '}
            <strong>Background graphics</strong> agar ukuran fisik tepat{' '}
            <strong className="font-mono">53,98 × 85,6 mm</strong> (unduhan PNG otomatis beresolusi{' '}
            <strong>300 DPI: 638 × 1011 px</strong>).
          </p>
        </div>
      </div>

      {/* Meta Count Row */}
      <div className="no-print flex items-center justify-between gap-3 px-1 text-xs text-slate-600">
        <p>
          Menampilkan <strong className="text-slate-900 tabular-nums">{cardsToDisplay.length}</strong>{' '}
          dari <strong className="text-slate-900 tabular-nums">{filteredStudents.length}</strong> kartu siswa
          {selectedNis.size > 0 ? ` · ${selectedNis.size} dipilih` : ''}
        </p>
        <p className="font-mono text-slate-500 tabular-nums">Rasio 53,98 : 85,6 mm</p>
      </div>

      {/* Cards Grid */}
      {filteredStudents.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
          <p className="text-sm font-semibold text-slate-700">Belum ada kartu QR yang ditampilkan</p>
          <p className="text-xs text-slate-500 mt-1">
            {activeStudents.length === 0
              ? 'Tambahkan data siswa terlebih dahulu melalui menu Database Siswa.'
              : 'Ubah kata kunci pencarian atau filter kelas untuk melihat kartu QR siswa.'}
          </p>
        </div>
      ) : (
        <>
          <div className="qr-print-grid grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5">
            {cardsToDisplay.map((student) => (
              <SingleQrCard
                key={student.nis}
                student={student}
                settings={settings}
                selected={selectedNis.has(student.nis)}
                onToggleSelect={toggleSelect}
                onDownloadPng={(st) => void handleDownloadOne(st)}
                downloading={downloadingNis === student.nis}
              />
            ))}
          </div>

          {hasMoreCards && (
            <div className="no-print flex justify-center pt-2">
              <button
                type="button"
                onClick={() => setShowAll(true)}
                className="py-2.5 px-6 text-xs font-semibold text-[#0F2942] bg-white hover:bg-slate-50 border border-slate-300 rounded-full shadow-sm cursor-pointer"
              >
                Tampilkan Semua Kartu ({filteredStudents.length})
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
