import { useState, useMemo, useRef, useEffect, type ChangeEvent, type FormEvent } from 'react';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import {
  Plus,
  Search,
  Upload,
  Download,
  Trash2,
  Pencil,
  QrCode,
  Printer,
  FileSpreadsheet,
  X,
  Database,
} from 'lucide-react';
import {
  doc,
  serverTimestamp,
  setDoc,
  deleteDoc,
  writeBatch,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  downloadStudentExcelTemplate,
  exportRowsToExcel,
  SAMPLE_SEED_STUDENTS,
  sanitizeNis,
} from '../lib/utils';
import { ConfirmModal } from './ConfirmModal';
import { SchoolCrest } from './SchoolCrest';
import type { SchoolSettings, Student, StudentContact } from '../types';

interface StudentsViewProps {
  settings: SchoolSettings;
  students: Student[];
  studentContacts: Map<string, StudentContact>;
}

interface ParsedImportRow {
  nis: string;
  name: string;
  className: string;
  parentName: string;
  parentPhone: string;
  issue?: string;
}

function StudentQrCanvas({ value, size = 180 }: { value: string; size?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvasRef.current) {
      void QRCode.toCanvas(canvasRef.current, value, {
        width: size,
        margin: 2,
        color: { dark: '#0F2942', light: '#FFFFFF' },
      });
    }
  }, [value, size]);
  return <canvas ref={canvasRef} className="rounded-md border border-slate-200 bg-white" />;
}

export function StudentsView({ settings, students, studentContacts }: StudentsViewProps) {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');
  const [formOpen, setFormOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [nisInput, setNisInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [classInput, setClassInput] = useState('');
  const [parentNameInput, setParentNameInput] = useState('');
  const [parentPhoneInput, setParentPhoneInput] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [qrModalStudent, setQrModalStudent] = useState<Student | null>(null);
  const [printMode, setPrintMode] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [importRows, setImportRows] = useState<ParsedImportRow[] | null>(null);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4000);
  };

  const classes = useMemo(() => {
    const set = new Set<string>();
    for (const s of students) set.add(s.className);
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [students]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students
      .filter((s) => (classFilter === 'ALL' ? true : s.className === classFilter))
      .filter((s) => {
        if (!q) return true;
        return (
          s.nis.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.className.localeCompare(b.className, 'id') || a.name.localeCompare(b.name, 'id'));
  }, [students, classFilter, search]);

  const openAddModal = () => {
    setEditingStudent(null);
    setNisInput('');
    setNameInput('');
    setClassInput(classFilter !== 'ALL' ? classFilter : '');
    setParentNameInput('');
    setParentPhoneInput('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (s: Student) => {
    const contact = studentContacts.get(s.nis);
    setEditingStudent(s);
    setNisInput(s.nis);
    setNameInput(s.name);
    setClassInput(s.className);
    setParentNameInput(contact?.parentName || '');
    setParentPhoneInput(contact?.parentPhone || '');
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveStudent = async (e: FormEvent) => {
    e.preventDefault();
    const user = auth.currentUser;
    if (!user) return;

    const cleanNis = sanitizeNis(nisInput);
    const cleanName = nameInput.trim().slice(0, 120);
    const cleanClass = classInput.trim().slice(0, 40);
    const cleanParentName = parentNameInput.trim().slice(0, 120);
    const cleanParentPhone = parentPhoneInput.replace(/[^0-9+\-\s]/g, '').slice(0, 24);

    if (cleanNis.length < 2) {
      setFormError('NIS minimal 2 karakter (huruf, angka, tanda hubung, atau garis bawah).');
      return;
    }
    if (cleanName.length < 2) {
      setFormError('Nama lengkap siswa minimal 2 karakter.');
      return;
    }
    if (!cleanClass) {
      setFormError('Kelas wajib diisi.');
      return;
    }

    if (!editingStudent && students.some((s) => s.nis === cleanNis)) {
      setFormError(`NIS ${cleanNis} sudah terdaftar dalam database.`);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const studentRef = doc(db, 'students', cleanNis);
      const qrPayload = `SAPAMAJA:${cleanNis}`;

      if (editingStudent) {
        await updateDoc(studentRef, {
          name: cleanName,
          className: cleanClass,
          qrPayload,
          active: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(studentRef, {
          nis: cleanNis,
          name: cleanName,
          className: cleanClass,
          qrPayload,
          active: true,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const contactRef = doc(db, 'studentContacts', cleanNis);
      await setDoc(contactRef, {
        nis: cleanNis,
        parentName: cleanParentName,
        parentPhone: cleanParentPhone,
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
      });

      setFormOpen(false);
      showToast('ok', editingStudent ? `Data ${cleanName} diperbarui.` : `Siswa ${cleanName} ditambahkan dengan QR Code otomatis.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `students/${cleanNis}`);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOne = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await deleteDoc(doc(db, 'studentContacts', deleteTarget.nis)).catch(() => {});
      await deleteDoc(doc(db, 'students', deleteTarget.nis));
      showToast('ok', `Siswa ${deleteTarget.name} (${deleteTarget.nis}) telah dihapus.`);
      setDeleteTarget(null);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `students/${deleteTarget.nis}`);
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteAllStudents = async () => {
    setDeleting(true);
    try {
      const chunkSize = 200;
      for (let i = 0; i < students.length; i += chunkSize) {
        const batch = writeBatch(db);
        const slice = students.slice(i, i + chunkSize);
        for (const s of slice) {
          batch.delete(doc(db, 'studentContacts', s.nis));
          batch.delete(doc(db, 'students', s.nis));
        }
        await batch.commit();
      }
      setDeleteAllOpen(false);
      showToast('ok', 'Seluruh database siswa berhasil dihapus.');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'students');
    } finally {
      setDeleting(false);
    }
  };

  const handleExcelFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const sheetName = workbook.SheetNames[0];
      if (!sheetName) {
        showToast('err', 'File Excel kosong.');
        return;
      }
      const sheet = workbook.Sheets[sheetName];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });

      const existingSet = new Set(students.map((s) => s.nis));
      const seenInFile = new Set<string>();

      const parsed: ParsedImportRow[] = rawRows.slice(0, 1000).map((row) => {
        const getCol = (...keys: string[]) => {
          for (const k of Object.keys(row)) {
            const norm = k.toLowerCase().replace(/[^a-z0-9]/g, '');
            if (keys.includes(norm)) return String(row[k] ?? '').trim();
          }
          return '';
        };

        const rawNis = getCol('nis', 'nomorinduk', 'nisn');
        const nis = sanitizeNis(rawNis);
        const name = getCol('nama', 'namasiswa', 'namalengkap', 'name').slice(0, 120);
        const className = getCol('kelas', 'class', 'rombel').slice(0, 40);
        const rawParentName = getCol('namaorangtua', 'orangtua', 'wali').slice(0, 120);
        const parentName = /^[-–—]+$/.test(rawParentName) ? '' : rawParentName;
        const rawParentPhone = getCol(
          'nowhatsapporangtua',
          'nowa',
          'nowaortu',
          'nohp',
          'telepon',
          'whatsapp',
          'phone'
        )
          .replace(/[^0-9+\-\s]/g, '')
          .trim()
          .slice(0, 24);
        const parentPhone = /^[-–—\s]+$/.test(rawParentPhone) ? '' : rawParentPhone;

        let issue: string | undefined;
        if (nis.length < 2) issue = 'NIS tidak valid';
        else if (name.length < 2) issue = 'Nama terlalu pendek';
        else if (!className) issue = 'Kelas kosong';
        else if (seenInFile.has(nis)) issue = 'Duplikat di file';
        else if (existingSet.has(nis)) issue = 'NIS sudah ada (akan dilewati)';

        if (nis) seenInFile.add(nis);
        return { nis, name, className, parentName, parentPhone, issue };
      });

      if (parsed.length === 0) {
        showToast('err', 'Tidak ada baris data yang ditemukan pada file.');
        return;
      }
      setImportError(null);
      setImportProgress(null);
      setImportRows(parsed);
    } catch {
      showToast('err', 'Gagal membaca file Excel. Pastikan format .xlsx, .xls, atau .csv valid.');
    }
  };

  const commitImport = async () => {
    const user = auth.currentUser;
    if (!user || !importRows) return;
    const validRows = importRows.filter((r) => !r.issue);
    if (validRows.length === 0) {
      setImportRows(null);
      return;
    }

    setImporting(true);
    setImportError(null);
    let savedStudents = 0;
    let savedContacts = 0;
    try {
      // Pass 1: Commit students documents FIRST so Firestore rules exists(students/{nis}) sees them
      const studentChunkSize = 200;
      for (let i = 0; i < validRows.length; i += studentChunkSize) {
        const batch = writeBatch(db);
        const slice = validRows.slice(i, i + studentChunkSize);
        for (const r of slice) {
          batch.set(doc(db, 'students', r.nis), {
            nis: r.nis,
            name: r.name,
            className: r.className,
            qrPayload: `SAPAMAJA:${r.nis}`,
            active: true,
            createdBy: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        savedStudents += slice.length;
        setImportProgress(`Menyimpan data siswa (${savedStudents}/${validRows.length})...`);
      }

      // Pass 2: Commit non-empty parent contacts in chunks of 10 to stay strictly under
      // Firestore Security Rules' 20 document-lookup cap per batch write.
      const rowsWithContacts = validRows.filter((r) => r.parentPhone || r.parentName);
      const contactChunkSize = 10;
      for (let i = 0; i < rowsWithContacts.length; i += contactChunkSize) {
        const batch = writeBatch(db);
        const slice = rowsWithContacts.slice(i, i + contactChunkSize);
        for (const r of slice) {
          batch.set(doc(db, 'studentContacts', r.nis), {
            nis: r.nis,
            parentName: r.parentName,
            parentPhone: r.parentPhone,
            updatedBy: user.uid,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        savedContacts += slice.length;
        setImportProgress(`Menyimpan kontak WA (${savedContacts}/${rowsWithContacts.length})...`);
      }

      setImportRows(null);
      setImportProgress(null);
      showToast(
        'ok',
        `${savedStudents} siswa berhasil diimpor dengan QR Code otomatis${
          savedContacts > 0 ? ` (${savedContacts} kontak WA ikut tersimpan)` : ''
        }.`
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Terjadi kesalahan saat menyimpan ke database.';
      setImportError(
        savedStudents > 0
          ? `${savedStudents} siswa sudah tersimpan, namun sebagian kontak WA gagal disimpan (${msg}).`
          : `Gagal menyimpan impor siswa: ${msg}`
      );
      showToast('err', 'Impor siswa gagal disimpan. Lihat detail di jendela pratinjau.');
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleLoadSampleData = async () => {
    const user = auth.currentUser;
    if (!user) return;
    setSaving(true);
    try {
      const toAdd = SAMPLE_SEED_STUDENTS.filter((s) => !students.some((ex) => ex.nis === s.nis));
      if (toAdd.length === 0) {
        showToast('ok', 'Semua data contoh sudah ada di database.');
        return;
      }

      // Pass 1: Commit students first
      const studentBatch = writeBatch(db);
      for (const s of toAdd) {
        studentBatch.set(doc(db, 'students', s.nis), {
          nis: s.nis,
          name: s.name,
          className: s.className,
          qrPayload: `SAPAMAJA:${s.nis}`,
          active: true,
          createdBy: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await studentBatch.commit();

      // Pass 2: Commit parent contacts after students exist (chunks of 10)
      for (let i = 0; i < toAdd.length; i += 10) {
        const contactBatch = writeBatch(db);
        const slice = toAdd.slice(i, i + 10);
        for (const s of slice) {
          contactBatch.set(doc(db, 'studentContacts', s.nis), {
            nis: s.nis,
            parentName: s.parentName,
            parentPhone: s.parentPhone,
            updatedBy: user.uid,
            updatedAt: serverTimestamp(),
          });
        }
        await contactBatch.commit();
      }
      showToast('ok', `Data contoh (${toAdd.length} siswa) berhasil dimuat.`);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'students');
    } finally {
      setSaving(false);
    }
  };

  const handleExportStudents = () => {
    const rows = filtered.map((s) => {
      const c = studentContacts.get(s.nis);
      return {
        NIS: s.nis,
        Nama: s.name,
        Kelas: s.className,
        Kode_QR: s.qrPayload,
        Nama_Orang_Tua: c?.parentName || '',
        No_WhatsApp_Orang_Tua: c?.parentPhone || '',
      };
    });
    exportRowsToExcel(rows, 'Data_Siswa', 'Database_Siswa_SAPA_MAJA.xlsx');
  };

  const handleDownloadQrPng = async (s: Student) => {
    try {
      const dataUrl = await QRCode.toDataURL(s.qrPayload, {
        width: 512,
        margin: 2,
        color: { dark: '#0F2942', light: '#FFFFFF' },
      });
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `QR_${s.nis}_${s.name.replace(/\s+/g, '_')}.png`;
      a.click();
    } catch {
      showToast('err', 'Gagal mengunduh gambar QR Code.');
    }
  };

  if (printMode) {
    return (
      <div className="space-y-4">
        <div className="no-print flex items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
          <div>
            <p className="text-sm font-bold text-[#0F2942]">Pratinjau Cetak Kartu QR Code</p>
            <p className="text-xs text-slate-500">
              Menampilkan {filtered.length} siswa {classFilter === 'ALL' ? '(semua kelas)' : `(kelas ${classFilter})`}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] rounded-lg hover:bg-[#163A5C] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak Sekarang
            </button>
            <button
              type="button"
              onClick={() => setPrintMode(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Kembali
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
          {filtered.map((s) => (
            <div
              key={s.nis}
              className="bg-white border border-slate-300 rounded-lg p-4 flex flex-col items-center text-center break-inside-avoid"
            >
              <div className="flex items-center gap-2 mb-2">
                <SchoolCrest src={settings.schoolLogoUrl} sizeClass="w-6 h-6" />
                <span className="text-[10px] font-bold text-[#0F2942] leading-tight text-left">
                  SMAN 1 MAJALAYA
                </span>
              </div>
              <StudentQrCanvas value={s.qrPayload} size={130} />
              <p className="mt-2.5 text-xs font-bold text-slate-900 leading-snug">{s.name}</p>
              <p className="text-[11px] font-mono text-slate-600">NIS: {s.nis}</p>
              <p className="text-[11px] font-medium text-[#0F2942]">Kelas {s.className}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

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

      {/* Action Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-[#0F2942]">Database Siswa & QR Code</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {students.length} siswa terdaftar · QR Code dibuat otomatis saat data ditambahkan
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah Siswa
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Impor Excel
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => void handleExcelFile(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={downloadStudentExcelTemplate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Template Excel
            </button>
            <button
              type="button"
              onClick={handleExportStudents}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Ekspor
            </button>
            <button
              type="button"
              onClick={() => setPrintMode(true)}
              disabled={filtered.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak Kartu QR
            </button>
            {students.length > 0 && (
              <button
                type="button"
                onClick={() => setDeleteAllOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Hapus Semua
              </button>
            )}
          </div>
        </div>

        {/* Search & Class Filter */}
        <div className="flex flex-wrap items-center gap-3 pt-3 border-t border-slate-100">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama siswa atau NIS..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20"
            />
          </div>
          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 cursor-pointer"
          >
            <option value="ALL">Semua Kelas ({students.length})</option>
            {classes.map((cls) => (
              <option key={cls} value={cls}>
                {cls} ({students.filter((s) => s.className === cls).length})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {students.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <Database className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <h3 className="text-base font-bold text-slate-800">Database Siswa Masih Kosong</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto leading-relaxed">
              Tambahkan siswa satu per satu, unggah file Excel menggunakan template resmi, atau muat 10 data contoh untuk mencoba alur pemindaian QR Code.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={openAddModal}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-lg cursor-pointer"
              >
                Tambah Siswa Pertama
              </button>
              <button
                type="button"
                onClick={() => void handleLoadSampleData()}
                disabled={saving}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Memuat...' : 'Muat 10 Siswa Contoh'}
              </button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-3 px-4 whitespace-nowrap">NIS</th>
                  <th className="py-3 px-4 whitespace-nowrap">Nama Lengkap</th>
                  <th className="py-3 px-4 whitespace-nowrap">Kelas</th>
                  <th className="py-3 px-4 whitespace-nowrap">No. WA Orang Tua</th>
                  <th className="py-3 px-4 whitespace-nowrap">Kode QR</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-xs text-slate-500">
                      Tidak ada siswa yang sesuai dengan filter atau pencarian.
                    </td>
                  </tr>
                ) : (
                  filtered.map((s) => {
                    const contact = studentContacts.get(s.nis);
                    return (
                      <tr key={s.nis} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-800 whitespace-nowrap tabular-nums">
                          {s.nis}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                          {s.name}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                          {s.className}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                          {contact?.parentPhone || <span className="text-slate-400 font-sans">Belum diisi</span>}
                        </td>
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-500 whitespace-nowrap">
                          {s.qrPayload}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setQrModalStudent(s)}
                              className="p-1.5 text-[#0F2942] hover:bg-[#0F2942]/10 rounded-md cursor-pointer"
                              title="Lihat QR Code"
                            >
                              <QrCode className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(s)}
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-md cursor-pointer"
                              title="Edit Siswa"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(s)}
                              className="p-1.5 text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                              title="Hapus Siswa"
                            >
                              <Trash2 className="w-4 h-4" />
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
        )}
      </div>

      {/* Add / Edit Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4">
          <form
            onSubmit={(e) => void handleSaveStudent(e)}
            className="w-full max-w-md bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <h3 className="text-base font-bold text-[#0F2942]">
                {editingStudent ? 'Edit Data Siswa' : 'Tambah Siswa Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-6 space-y-4">
              {formError && (
                <div className="px-3.5 py-2.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-lg">
                  {formError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">NIS *</label>
                <input
                  type="text"
                  value={nisInput}
                  disabled={Boolean(editingStudent)}
                  onChange={(e) => setNisInput(e.target.value)}
                  placeholder="Contoh: 20261001"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20 disabled:bg-slate-100"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Nama Lengkap *</label>
                <input
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Contoh: Ahmad Fauzi Pratama"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Kelas *</label>
                <input
                  type="text"
                  value={classInput}
                  onChange={(e) => setClassInput(e.target.value)}
                  placeholder="Contoh: X-1, XI-IPA-1"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20"
                  required
                />
              </div>
              <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nama Orang Tua</label>
                  <input
                    type="text"
                    value={parentNameInput}
                    onChange={(e) => setParentNameInput(e.target.value)}
                    placeholder="Opsional"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">No. WA Orang Tua</label>
                  <input
                    type="text"
                    value={parentPhoneInput}
                    onChange={(e) => setParentPhoneInput(e.target.value)}
                    placeholder="0812xxxxxxxx"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500">
                Nomor WhatsApp orang tua disimpan terpisah dan hanya dapat diakses oleh Administrator.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 px-6 py-4 bg-slate-50 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-lg cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : editingStudent ? 'Simpan Perubahan' : 'Simpan & Buat QR'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* QR Code Preview Modal */}
      {qrModalStudent && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4">
          <div className="w-full max-w-xs bg-white border border-slate-200 rounded-xl shadow-lg p-6 text-center">
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs font-bold text-[#0F2942]">Kartu QR Siswa</span>
              <button
                type="button"
                onClick={() => setQrModalStudent(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-center mb-4">
              <StudentQrCanvas value={qrModalStudent.qrPayload} size={200} />
            </div>
            <p className="text-base font-bold text-slate-900">{qrModalStudent.name}</p>
            <p className="text-xs font-mono text-slate-600 mt-0.5">
              NIS {qrModalStudent.nis} · Kelas {qrModalStudent.className}
            </p>
            <p className="text-[11px] font-mono text-slate-400 mt-1">{qrModalStudent.qrPayload}</p>
            <button
              type="button"
              onClick={() => void handleDownloadQrPng(qrModalStudent)}
              className="mt-5 w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Unduh QR Code (PNG)
            </button>
          </div>
        </div>
      )}

      {/* Excel Import Preview Modal */}
      {importRows && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4">
          <div className="w-full max-w-3xl bg-white border border-slate-200 rounded-xl shadow-lg overflow-hidden max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="text-base font-bold text-[#0F2942]">Pratinjau Impor Excel</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {importRows.filter((r) => !r.issue).length} siap diimpor · {importRows.filter((r) => r.issue).length} dilewati karena duplikat/tidak valid
                </p>
              </div>
              <button
                type="button"
                onClick={() => setImportRows(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-auto flex-1">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                  <tr>
                    <th className="py-2.5 px-3">NIS</th>
                    <th className="py-2.5 px-3">Nama</th>
                    <th className="py-2.5 px-3">Kelas</th>
                    <th className="py-2.5 px-3">No. WA Ortu</th>
                    <th className="py-2.5 px-3">Validasi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {importRows.map((r, i) => (
                    <tr key={`${r.nis}-${i}`} className={r.issue ? 'bg-red-50/40' : ''}>
                      <td className="py-2 px-3 font-mono">{r.nis || '-'}</td>
                      <td className="py-2 px-3 font-medium">{r.name || '-'}</td>
                      <td className="py-2 px-3">{r.className || '-'}</td>
                      <td className="py-2 px-3 font-mono">{r.parentPhone || '-'}</td>
                      <td className="py-2 px-3 font-medium">
                        {r.issue ? (
                          <span className="text-red-700">{r.issue}</span>
                        ) : (
                          <span className="text-emerald-700">Siap impor</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 bg-slate-50 border-t border-slate-200">
              <div className="flex-1 min-w-[200px]">
                {importError && (
                  <p className="text-xs font-medium text-red-700 leading-snug">{importError}</p>
                )}
                {!importError && importProgress && (
                  <p className="text-xs font-medium text-[#0F2942]">{importProgress}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => {
                    setImportError(null);
                    setImportRows(null);
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={() => void commitImport()}
                  disabled={importing || importRows.filter((r) => !r.issue).length === 0}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-lg cursor-pointer disabled:opacity-50"
                >
                  {importing
                    ? importProgress || 'Mengimpor...'
                    : `Impor ${importRows.filter((r) => !r.issue).length} Siswa`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Data Siswa?"
        description={`Data siswa ${deleteTarget?.name || ''} (NIS ${deleteTarget?.nis || ''}) beserta kontak orang tuanya akan dihapus permanen.`}
        confirmLabel="Hapus Siswa"
        loading={deleting}
        onConfirm={handleDeleteOne}
        onClose={() => setDeleteTarget(null)}
      />

      <ConfirmModal
        open={deleteAllOpen}
        title="Hapus Seluruh Database Siswa?"
        description={`Tindakan ini akan menghapus ${students.length} data siswa beserta kontak orang tuanya secara permanen dan tidak dapat dibatalkan.`}
        confirmLabel="Hapus Seluruh Database"
        requireText="HAPUS SEMUA"
        loading={deleting}
        onConfirm={handleDeleteAllStudents}
        onClose={() => setDeleteAllOpen(false)}
      />
    </div>
  );
}
