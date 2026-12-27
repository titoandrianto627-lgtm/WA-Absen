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
import { speakIndonesian } from '../lib/soundEffects';
import type { SchoolSettings, Student } from '../types';

interface QrCardsViewProps {
  settings: SchoolSettings;
  students: Student[];
}

// Standard Indonesian e-KTP (ISO/IEC 7810 ID-1) Landscape @ 300 DPI
const CARD_WIDTH_PX = 1011; // 85.60 mm = 8.56 cm
const CARD_HEIGHT_PX = 638; // 53.98 mm = 5.398 cm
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

function fitSingleLineText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string {
  let out = text.trim();
  while (ctx.measureText(out).width > maxWidth && out.length > 4) {
    out = `${out.slice(0, -4)}...`;
  }
  return out;
}

function drawQrBadgeCircle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  const grad = ctx.createLinearGradient(cx - r, cy + r, cx + r, cy - r);
  grad.addColorStop(0, '#0F2942');
  grad.addColorStop(1, '#2563EB');
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.4;
  const s = r * 0.44;
  ctx.strokeRect(cx - s, cy - s, s * 0.85, s * 0.85);
  ctx.strokeRect(cx + s * 0.15, cy - s, s * 0.85, s * 0.85);
  ctx.strokeRect(cx - s, cy + s * 0.15, s * 0.85, s * 0.85);
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(cx + s * 0.15, cy + s * 0.15, s * 0.38, s * 0.38);
  ctx.fillRect(cx + s * 0.62, cy + s * 0.62, s * 0.38, s * 0.38);
}

function drawWhatsAppBadgeCircle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#16A34A';
  ctx.fill();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(cx, cy - 1, r * 0.5, 0.25 * Math.PI, 2.05 * Math.PI);
  ctx.lineTo(cx - r * 0.45, cy + r * 0.48);
  ctx.closePath();
  ctx.stroke();

  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.2, cy - r * 0.02);
  ctx.lineTo(cx - r * 0.03, cy + r * 0.16);
  ctx.lineTo(cx + r * 0.24, cy - r * 0.18);
  ctx.stroke();
}

async function renderCardPngDataUrl(student: Student, settings: SchoolSettings): Promise<string> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement('canvas');
  canvas.width = CARD_WIDTH_PX;
  canvas.height = CARD_HEIGHT_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas tidak tersedia.');

  const W = CARD_WIDTH_PX;
  const H = CARD_HEIGHT_PX;

  // Clip rounded matte card silhouette (standard e-KTP corner radius ~3.18mm -> ~38px @ 300 DPI)
  ctx.save();
  drawRoundedRect(ctx, 0, 0, W, H, 38);
  ctx.clip();

  // Warm matte off-white card background
  ctx.fillStyle = '#FCFBF9';
  ctx.fillRect(0, 0, W, H);

  // Subtle paper grain texture
  ctx.fillStyle = 'rgba(15, 23, 42, 0.018)';
  for (let i = 0; i < 720; i++) {
    const gx = (i * 197 + 31) % W;
    const gy = (i * 353 + 73) % H;
    ctx.fillRect(gx, gy, 2, 2);
  }

  // Left Column: Large pure-black edge-to-edge QR code
  const qrPayload = student.qrPayload || `SAPAMAJA:${student.nis}`;
  const qrSize = 408;
  const qrX = 56;
  const qrY = (H - qrSize) / 2;

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, qrPayload, {
    width: qrSize,
    margin: 0,
    errorCorrectionLevel: 'M',
    color: { dark: '#111111', light: '#FCFBF9' },
  });
  ctx.drawImage(qrCanvas, qrX, qrY, qrSize, qrSize);

  // Subtle vertical hairline divider between QR and details
  const divX = 504;
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.1)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(divX, 74);
  ctx.lineTo(divX, H - 74);
  ctx.stroke();

  // Right Column Center X
  const rightX = 528;
  const rightW = W - rightX - 44;
  const centerX = rightX + rightW / 2;

  // Heading: Wide uppercase sans "SAPA MAJA"
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#111111';
  ctx.font = '700 54px "Montserrat", "Plus Jakarta Sans", sans-serif';
  ctx.fillText('SAPA MAJA', centerX, 72);

  // Elegant thin cursive script line
  ctx.fillStyle = '#18181B';
  ctx.font = '400 72px "Sacramento", cursive';
  ctx.fillText('Absensi Siswa!', centerX, 138);

  // Student Name in crisp typewriter monospace
  ctx.fillStyle = '#18181B';
  ctx.font = '700 28px "Courier Prime", "JetBrains Mono", monospace';
  ctx.fillText(fitSingleLineText(ctx, student.name, rightW - 12), centerX, 250);

  // Circular badges row (School Logo/QR + WhatsApp)
  const badgeY = 326;
  const badgeR = 26;
  const schoolLogo = await loadImage(settings.schoolLogoUrl || '');
  if (schoolLogo) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(centerX - 34, badgeY, badgeR, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(schoolLogo, centerX - 34 - badgeR, badgeY - badgeR, badgeR * 2, badgeR * 2);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(centerX - 34, badgeY, badgeR, 0, Math.PI * 2);
    ctx.strokeStyle = '#E2E8F0';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else {
    drawQrBadgeCircle(ctx, centerX - 34, badgeY, badgeR);
  }
  drawWhatsAppBadgeCircle(ctx, centerX + 34, badgeY, badgeR);

  // Bottom minimalist typewriter stack
  ctx.fillStyle = '#27272A';
  ctx.font = '400 23px "Courier Prime", "JetBrains Mono", monospace';
  const infoLines = [
    `NIS : ${student.nis}`,
    `KELAS ${student.className.toUpperCase()}`,
    'SMAN 1 Majalaya Karawang',
    `NPSN ${settings.npsn || '69915810'} · TP ${settings.academicYear || '2026/2027'}`,
  ];
  let y = 382;
  for (const line of infoLines) {
    ctx.fillText(fitSingleLineText(ctx, line, rightW - 8), centerX, y);
    y += 35;
  }

  // Tiny QR payload hint at bottom-left centered under QR
  ctx.fillStyle = '#71717A';
  ctx.font = '400 18px "Courier Prime", "JetBrains Mono", monospace';
  ctx.fillText(fitSingleLineText(ctx, qrPayload, qrSize + 20), qrX + qrSize / 2, qrY + qrSize + 24);

  ctx.restore();

  // Outer card hairline border
  ctx.strokeStyle = '#E4E4E7';
  ctx.lineWidth = 2.5;
  drawRoundedRect(ctx, 1.25, 1.25, W - 2.5, H - 2.5, 38);
  ctx.stroke();

  return canvas.toDataURL('image/png');
}

function QrCardImage({ payload }: { payload: string }) {
  const [src, setSrc] = useState<string>('');

  useEffect(() => {
    let alive = true;
    void QRCode.toDataURL(payload, {
      width: 360,
      margin: 0,
      errorCorrectionLevel: 'M',
      color: { dark: '#111111', light: '#FCFBF9' },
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
      <div className="w-full aspect-square bg-stone-100 rounded-md animate-pulse flex items-center justify-center">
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
          ? 'bg-emerald-50/70 border-emerald-500 shadow-[0_6px_24px_-12px_rgba(16,185,129,0.35)]'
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
            <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
          ) : (
            <Square className="w-4 h-4 text-slate-400 shrink-0" />
          )}
          <span className="truncate">{student.className}</span>
        </button>
        <span className="font-mono text-[11px] text-slate-400 shrink-0 tabular-nums">
          8,56×5,398 cm
        </span>
      </div>

      {/* Standard Indonesian e-KTP Landscape QR Card Surface (85.6 × 53.98 mm, ALWAYS warm-white) */}
      <div
        className={`qr-print-card qr-card-surface relative w-full aspect-[85.6/53.98] rounded-[14px] border overflow-hidden grid grid-cols-[44%_1fr] items-center px-3.5 py-3 gap-3 ${
          selected ? 'border-emerald-400 border-dashed' : 'border-zinc-200'
        }`}
        style={{
          backgroundColor: '#FCFBF9',
          color: '#111111',
          backgroundImage:
            'radial-gradient(rgba(15,23,42,0.025) 1px, transparent 1px)',
          backgroundSize: '8px 8px',
        }}
      >
        {/* Left: Large pure-black QR code + compact payload */}
        <div
          className="flex flex-col items-center justify-center h-full pr-3"
          style={{ borderRight: '1px solid rgba(15, 23, 42, 0.1)' }}
        >
          <div className="w-full max-w-[140px] aspect-square flex items-center justify-center">
            <QrCardImage payload={qrPayload} />
          </div>
          <p
            className="mt-1.5 text-[7.5px] leading-none truncate max-w-full"
            style={{
              fontFamily: '"Courier Prime", "JetBrains Mono", monospace',
              color: '#71717A',
            }}
          >
            {qrPayload}
          </p>
        </div>

        {/* Right: Minimalist boutique typographic stack */}
        <div className="flex flex-col items-center justify-center text-center min-w-0 gap-1">
          <div className="leading-none w-full">
            <p
              className="font-bold uppercase tracking-[0.12em] text-[15px] sm:text-[17px] leading-none truncate"
              style={{
                fontFamily: '"Montserrat", "Plus Jakarta Sans", sans-serif',
                color: '#111111',
              }}
            >
              SAPA MAJA
            </p>
            <p
              className="leading-none mt-0.5 text-[23px] sm:text-[26px] truncate"
              style={{
                fontFamily: '"Sacramento", cursive',
                color: '#18181B',
              }}
            >
              Absensi Siswa!
            </p>
          </div>

          <p
            className="text-[9.5px] sm:text-[10.5px] font-bold leading-tight truncate max-w-full px-0.5 mt-0.5"
            style={{
              fontFamily: '"Courier Prime", "JetBrains Mono", monospace',
              color: '#18181B',
            }}
            title={student.name}
          >
            {student.name}
          </p>

          {/* Two circular badges */}
          <div className="flex items-center justify-center gap-1.5 py-0.5">
            {settings.schoolLogoUrl ? (
              <img
                src={settings.schoolLogoUrl}
                alt="Logo sekolah"
                className="w-5 h-5 rounded-full object-cover border border-zinc-200 bg-white"
              />
            ) : (
              <span
                className="w-5 h-5 rounded-full inline-flex items-center justify-center text-white"
                style={{ background: 'linear-gradient(135deg, #0F2942 0%, #2563EB 100%)' }}
              >
                <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.2">
                  <rect x="3" y="3" width="7" height="7" rx="1" />
                  <rect x="14" y="3" width="7" height="7" rx="1" />
                  <rect x="3" y="14" width="7" height="7" rx="1" />
                  <path d="M14 14h3v3h-3zM19 19h2v2h-2z" fill="currentColor" stroke="none" />
                </svg>
              </span>
            )}
            <span
              className="w-5 h-5 rounded-full inline-flex items-center justify-center text-white"
              style={{ backgroundColor: '#16A34A' }}
            >
              <svg viewBox="0 0 24 24" className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
                <path d="M9.5 12.2l1.7 1.7 3.5-3.6" />
              </svg>
            </span>
          </div>

          <div
            className="text-[7.5px] sm:text-[8.5px] leading-[1.35] tracking-[0.015em] w-full"
            style={{
              fontFamily: '"Courier Prime", "JetBrains Mono", monospace',
              color: '#27272A',
            }}
          >
            <p className="tabular-nums truncate">NIS : {student.nis}</p>
            <p className="uppercase truncate">KELAS {student.className}</p>
            <p className="truncate">SMAN 1 Majalaya Karawang</p>
            <p className="tabular-nums truncate">
              NPSN {settings.npsn || '69915810'} · TP {settings.academicYear || '2026/2027'}
            </p>
          </div>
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
          PNG 300 DPI (1011×638)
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
            <strong>Tips Cetak Presisi e-KTP:</strong> Pada dialog cetak browser, atur{' '}
            <strong>Paper Size = A4</strong>, <strong>Scale = 100% (Actual Size)</strong>, dan centang{' '}
            <strong>Background graphics</strong> agar ukuran fisik tepat{' '}
            <strong className="font-mono">8,56 × 5,398 cm (85,6 × 53,98 mm)</strong> — unduhan PNG
            otomatis beresolusi <strong>300 DPI: 1011 × 638 px</strong>.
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
        <p className="font-mono text-slate-500 tabular-nums">Standar e-KTP · 8,56 × 5,398 cm</p>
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
          <div className="qr-print-grid grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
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
