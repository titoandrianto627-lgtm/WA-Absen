import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, X } from 'lucide-react';
import { performAttendanceScan, type ScanFeedback } from '../lib/attendanceScan';
import type {
  Holiday,
  SchoolSettings,
  Student,
  StudentContact,
  UserRole,
} from '../types';

interface GlobalUsbScannerProps {
  enabled: boolean;
  settings: SchoolSettings;
  students: Student[];
  studentContacts: Map<string, StudentContact>;
  holidays: Holiday[];
  userRole: UserRole;
}

const MAX_KEY_GAP_MS = 100;
const MAX_AVG_INTERVAL_MS = 85;
const MIN_SCAN_LENGTH = 3;

function isEditableElement(el: Element | null): boolean {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function GlobalUsbScanner({
  enabled,
  settings,
  students,
  studentContacts,
  holidays,
  userRole,
}: GlobalUsbScannerProps) {
  const [toast, setToast] = useState<ScanFeedback | null>(null);
  const dismissTimerRef = useRef<number | null>(null);
  const processingRef = useRef(false);

  const bufferRef = useRef('');
  const firstKeyAtRef = useRef(0);
  const lastKeyAtRef = useRef(0);

  const latestPropsRef = useRef({
    settings,
    students,
    studentContacts,
    holidays,
    userRole,
  });

  useEffect(() => {
    latestPropsRef.current = { settings, students, studentContacts, holidays, userRole };
  }, [settings, students, studentContacts, holidays, userRole]);

  useEffect(() => {
    if (!enabled) return;

    const resetBuffer = () => {
      bufferRef.current = '';
      firstKeyAtRef.current = 0;
      lastKeyAtRef.current = 0;
    };

    const showToast = (fb: ScanFeedback) => {
      setToast(fb);
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
      }
      dismissTimerRef.current = window.setTimeout(() => {
        setToast(null);
      }, 5500);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      const active = document.activeElement;
      // If focused inside ScannerView's USB input, let that form handle submission directly
      if (active instanceof HTMLInputElement && active.id === 'usb-scanner-input') {
        resetBuffer();
        return;
      }
      // Do not hijack regular typing inside form fields
      if (isEditableElement(active)) {
        resetBuffer();
        return;
      }

      const now = performance.now();

      if (e.key === 'Enter') {
        const raw = bufferRef.current.trim();
        const startedAt = firstKeyAtRef.current;
        const duration = now - startedAt;
        const avgInterval = raw.length > 1 ? duration / (raw.length - 1) : 999;
        resetBuffer();

        const looksLikeScanner =
          raw.length >= MIN_SCAN_LENGTH &&
          (raw.toUpperCase().startsWith('SAPAMAJA:') || avgInterval <= MAX_AVG_INTERVAL_MS);

        if (!looksLikeScanner || processingRef.current) return;

        e.preventDefault();
        processingRef.current = true;
        const props = latestPropsRef.current;
        void performAttendanceScan({
          rawCode: raw,
          method: 'qr_usb',
          settings: props.settings,
          students: props.students,
          studentContacts: props.studentContacts,
          holidays: props.holidays,
          userRole: props.userRole,
        })
          .then((result) => {
            if (result) showToast(result);
          })
          .finally(() => {
            processingRef.current = false;
          });
        return;
      }

      if (e.key.length === 1) {
        if (lastKeyAtRef.current > 0 && now - lastKeyAtRef.current > MAX_KEY_GAP_MS) {
          resetBuffer();
        }
        if (bufferRef.current.length === 0) {
          firstKeyAtRef.current = now;
        }
        bufferRef.current += e.key;
        lastKeyAtRef.current = now;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
      }
    };
  }, [enabled]);

  if (!toast) return null;

  return (
    <div
      role="status"
      aria-live="assertive"
      className={`no-print fixed bottom-5 right-5 z-50 w-[340px] max-w-[calc(100vw-2rem)] rounded-2xl border p-4 shadow-2xl backdrop-blur-md transition-all ${
        toast.type === 'success'
          ? 'bg-emerald-50/95 border-emerald-300 text-emerald-950'
          : toast.type === 'late'
            ? 'bg-amber-50/95 border-amber-300 text-amber-950'
            : 'bg-red-50/95 border-red-300 text-red-950'
      }`}
    >
      <div className="flex items-start gap-3">
        {toast.type === 'success' ? (
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
        ) : toast.type === 'late' || toast.type === 'duplicate' ? (
          <AlertTriangle
            className={`w-5 h-5 shrink-0 mt-0.5 ${
              toast.type === 'late' ? 'text-amber-700' : 'text-red-700'
            }`}
          />
        ) : (
          <XCircle className="w-5 h-5 text-red-700 shrink-0 mt-0.5" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold leading-snug">{toast.title}</p>
          {toast.studentName && (
            <p className="text-xs font-semibold mt-0.5 truncate">
              {toast.studentName} · <span className="font-mono">{toast.nis}</span> · {toast.className}
            </p>
          )}
          <p className="text-xs mt-1 opacity-90 leading-relaxed">{toast.detail}</p>
          {toast.waNote && (
            <p className="text-[11px] mt-1.5 pt-1.5 border-t border-current/15 opacity-85">
              {toast.waNote}
            </p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setToast(null)}
          className="p-1 rounded-full hover:bg-black/10 cursor-pointer shrink-0"
          aria-label="Tutup notifikasi scan"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
