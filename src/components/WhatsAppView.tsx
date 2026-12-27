import { useState, useEffect, useMemo, type FormEvent } from 'react';
import {
  doc,
  serverTimestamp,
  setDoc,
  collection,
  query,
  orderBy,
  limit,
  getDocs,
} from 'firebase/firestore';
import {
  MessageSquare,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  AlertCircle,
  Search,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  DEFAULT_WA_TEMPLATE_ABSENT,
  DEFAULT_WA_TEMPLATE_LATE,
  DEFAULT_WA_TEMPLATE_PRESENT,
  formatIndonesianDate,
  getDayOperationalStatus,
  getJakartaNowParts,
  renderWaTemplate,
  timeToMinutes,
} from '../lib/utils';
import {
  dispatchQueuedWhatsAppLog,
  fetchWhatsAppServerStatus,
  sendAndLogWhatsApp,
} from '../lib/whatsappService';
import type {
  AttendanceRecord,
  Holiday,
  SchoolSettings,
  Student,
  StudentContact,
  WaMode,
  WhatsAppLog,
  WhatsAppServerStatus,
} from '../types';

interface WhatsAppViewProps {
  settings: SchoolSettings;
  students: Student[];
  studentContacts: Map<string, StudentContact>;
  todayAttendance: AttendanceRecord[];
  holidays: Holiday[];
  onSaveSettings: (patch: Partial<SchoolSettings>) => Promise<void>;
}

export function WhatsAppView({
  settings,
  students,
  studentContacts,
  todayAttendance,
  holidays,
  onSaveSettings,
}: WhatsAppViewProps) {
  const [tab, setTab] = useState<'config' | 'contacts' | 'logs'>('config');
  const [serverStatus, setServerStatus] = useState<WhatsAppServerStatus | null>(null);
  const [checkingStatus, setCheckingStatus] = useState(false);

  const [waMode, setWaMode] = useState<WaMode>(settings.waMode);
  const [autoOnScan, setAutoOnScan] = useState(settings.waAutoOnScan);
  const [autoOnAbsent, setAutoOnAbsent] = useState(settings.waAutoOnAbsent);
  const [tplPresent, setTplPresent] = useState(settings.waTemplatePresent || DEFAULT_WA_TEMPLATE_PRESENT);
  const [tplLate, setTplLate] = useState(settings.waTemplateLate || DEFAULT_WA_TEMPLATE_LATE);
  const [tplAbsent, setTplAbsent] = useState(settings.waTemplateAbsent || DEFAULT_WA_TEMPLATE_ABSENT);
  const [saving, setSaving] = useState(false);

  const [logs, setLogs] = useState<WhatsAppLog[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);

  const [contactSearch, setContactSearch] = useState('');
  const [editingPhone, setEditingPhone] = useState<{ nis: string; parentName: string; parentPhone: string } | null>(null);
  const [sendingBulk, setSendingBulk] = useState(false);
  const [sendingQueue, setSendingQueue] = useState(false);
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => setToast(null), 4500);
  };

  useEffect(() => {
    setWaMode(settings.waMode);
    setAutoOnScan(settings.waAutoOnScan);
    setAutoOnAbsent(settings.waAutoOnAbsent);
    setTplPresent(settings.waTemplatePresent || DEFAULT_WA_TEMPLATE_PRESENT);
    setTplLate(settings.waTemplateLate || DEFAULT_WA_TEMPLATE_LATE);
    setTplAbsent(settings.waTemplateAbsent || DEFAULT_WA_TEMPLATE_ABSENT);
  }, [settings]);

  const checkStatus = async () => {
    setCheckingStatus(true);
    try {
      const s = await fetchWhatsAppServerStatus();
      setServerStatus(s);
    } catch (err) {
      const detail = err instanceof Error ? err.message : '';
      setServerStatus({
        configured: false,
        provider: 'tidak_terjangkau',
        hasToken: false,
        hasPhoneNumberId: false,
        hasValidApiUrl: false,
        note: detail || 'Tidak dapat menghubungi endpoint status server.',
      });
    } finally {
      setCheckingStatus(false);
    }
  };

  const loadLogs = async () => {
    setLoadingLogs(true);
    try {
      const q = query(collection(db, 'whatsappLogs'), orderBy('createdAt', 'desc'), limit(120));
      const snap = await getDocs(q);
      const list: WhatsAppLog[] = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WhatsAppLog, 'id'>) }));
      setLogs(list);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'whatsappLogs');
    } finally {
      setLoadingLogs(false);
    }
  };

  const queuedLogs = useMemo(
    () => logs.filter((l) => l.deliveryStatus === 'menunggu'),
    [logs]
  );

  const handleDispatchOneLog = async (log: WhatsAppLog) => {
    setRetryingLogId(log.id);
    try {
      const contact = studentContacts.get(log.nis);
      const res = await dispatchQueuedWhatsAppLog({
        logId: log.id,
        phone: contact?.parentPhone || '',
        message: log.messagePreview,
        mode: settings.waMode,
      });
      await loadLogs();
      if (res.deliveryStatus === 'terkirim') {
        showToast('ok', `Pesan WhatsApp ke orang tua ${log.studentName} berhasil terkirim.`);
      } else if (res.deliveryStatus === 'simulasi') {
        showToast('ok', `Log ${log.studentName} diproses dalam mode simulasi.`);
      } else {
        showToast('err', res.errorMessage || `Gagal mengirim pesan untuk ${log.studentName}.`);
      }
    } finally {
      setRetryingLogId(null);
    }
  };

  const handleDispatchQueue = async () => {
    if (queuedLogs.length === 0 || sendingQueue) return;
    setSendingQueue(true);
    let okCount = 0;
    let failCount = 0;
    try {
      for (const log of queuedLogs) {
        const contact = studentContacts.get(log.nis);
        const res = await dispatchQueuedWhatsAppLog({
          logId: log.id,
          phone: contact?.parentPhone || '',
          message: log.messagePreview,
          mode: settings.waMode,
        });
        if (res.deliveryStatus === 'terkirim' || res.deliveryStatus === 'simulasi') {
          okCount++;
        } else {
          failCount++;
        }
      }
      await loadLogs();
      showToast(
        failCount > 0 ? 'err' : 'ok',
        `Antrean selesai diproses: ${okCount} berhasil, ${failCount} gagal.`
      );
    } finally {
      setSendingQueue(false);
    }
  };

  useEffect(() => {
    void checkStatus();
    void loadLogs();
  }, []);

  const handleSaveConfig = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveSettings({
        waMode,
        waAutoOnScan: autoOnScan,
        waAutoOnAbsent: autoOnAbsent,
        waTemplatePresent: tplPresent.slice(0, 1000),
        waTemplateLate: tplLate.slice(0, 1000),
        waTemplateAbsent: tplAbsent.slice(0, 1000),
      });
      showToast('ok', 'Konfigurasi notifikasi WhatsApp berhasil disimpan.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveContact = async () => {
    if (!editingPhone) return;
    const user = auth.currentUser;
    if (!user) return;
    try {
      await setDoc(doc(db, 'studentContacts', editingPhone.nis), {
        nis: editingPhone.nis,
        parentName: editingPhone.parentName.trim().slice(0, 120),
        parentPhone: editingPhone.parentPhone.replace(/[^0-9+\-\s]/g, '').slice(0, 24),
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
      });
      setEditingPhone(null);
      showToast('ok', 'Nomor WhatsApp orang tua diperbarui.');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `studentContacts/${editingPhone.nis}`);
    }
  };

  const todayAbsent = useMemo(() => {
    const now = getJakartaNowParts();
    const op = getDayOperationalStatus(now.dateKey, holidays);
    if (!op.active) return { now, op, list: [] as Student[] };
    const attended = new Set(todayAttendance.map((r) => r.nis));
    const list = students.filter((s) => s.active && !attended.has(s.nis));
    return { now, op, list };
  }, [students, todayAttendance, holidays]);

  const isPastCutoff = useMemo(() => {
    return timeToMinutes(todayAbsent.now.timeText) >= timeToMinutes(settings.absentCutoff);
  }, [todayAbsent.now.timeText, settings.absentCutoff]);

  const handleBulkAbsentDispatch = async () => {
    if (todayAbsent.list.length === 0) return;
    setSendingBulk(true);
    let sent = 0;
    let sim = 0;
    let fail = 0;
    try {
      for (const s of todayAbsent.list.slice(0, 100)) {
        const contact = studentContacts.get(s.nis);
        const msg = renderWaTemplate(tplAbsent, {
          nama: s.name,
          nis: s.nis,
          kelas: s.className,
          tanggal: formatIndonesianDate(todayAbsent.now.dateKey),
          status: 'TIDAK ABSEN',
          sekolah: settings.schoolName,
        });
        const res = await sendAndLogWhatsApp({
          dateKey: todayAbsent.now.dateKey,
          nis: s.nis,
          studentName: s.name,
          className: s.className,
          eventType: 'tidak_absen',
          phone: contact?.parentPhone || '',
          message: msg,
          mode: waMode === 'nonaktif' ? 'simulasi' : waMode,
          isAdmin: true,
        });
        if (res.deliveryStatus === 'terkirim') sent++;
        else if (res.deliveryStatus === 'simulasi') sim++;
        else fail++;
      }
      await loadLogs();
      showToast('ok', `Proses selesai: ${sent} terkirim, ${sim} simulasi, ${fail} gagal.`);
    } finally {
      setSendingBulk(false);
    }
  };

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    return students
      .filter((s) => s.active)
      .filter((s) => {
        if (!q) return true;
        return (
          s.nis.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.className.localeCompare(b.className, 'id') || a.name.localeCompare(b.name, 'id'));
  }, [students, contactSearch]);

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

      {/* Server Integration Status Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {serverStatus?.configured ? (
              <ShieldCheck className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            )}
            <div>
              <h2 className="text-base font-bold text-[#0F2942]">Integrasi Notifikasi WhatsApp Orang Tua</h2>
              <p className="text-xs text-slate-600 mt-0.5">
                {serverStatus?.configured
                  ? `Gateway server aktif (${serverStatus.provider.toUpperCase()}). Token tersimpan aman di server.`
                  : serverStatus?.note || 'Memeriksa konfigurasi gateway WhatsApp server...'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void checkStatus()}
            disabled={checkingStatus}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingStatus ? 'animate-spin' : ''}`} />
            Periksa Gateway
          </button>
        </div>

        <div className="inline-flex p-1 bg-slate-100 rounded-lg gap-1">
          <button
            type="button"
            onClick={() => setTab('config')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'config' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'
            }`}
          >
            Konfigurasi & Template
          </button>
          <button
            type="button"
            onClick={() => setTab('contacts')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'contacts' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'
            }`}
          >
            Nomor Orang Tua ({students.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('logs');
              void loadLogs();
            }}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'logs' ? 'bg-white text-[#0F2942] shadow-sm' : 'text-slate-600'
            }`}
          >
            Status Pengiriman ({logs.length})
          </button>
        </div>
      </div>

      {tab === 'config' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={(e) => void handleSaveConfig(e)} className="lg:col-span-8 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Mode Pengiriman</label>
                <select
                  value={waMode}
                  onChange={(e) => setWaMode(e.target.value as WaMode)}
                  className="w-full px-3 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg cursor-pointer"
                >
                  <option value="simulasi">Simulasi (Catat Log Tanpa Kirim)</option>
                  <option value="aktif_server">Aktif via Gateway Server</option>
                  <option value="nonaktif">Nonaktif</option>
                </select>
              </div>
              <div className="flex flex-col justify-center gap-2 pt-2">
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoOnScan}
                    onChange={(e) => setAutoOnScan(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Otomatis kirim saat siswa scan QR
                </label>
                <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoOnAbsent}
                    onChange={(e) => setAutoOnAbsent(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Siapkan notifikasi otomatis tidak absen ({settings.absentCutoff} WIB)
                </label>
              </div>
            </div>

            <div className="space-y-4 pt-2 border-t border-slate-100">
              <p className="text-[11px] text-slate-500">
                Variabel yang didukung: <span className="font-mono text-slate-700">{'{nama} {nis} {kelas} {waktu} {tanggal} {status} {terlambat_menit} {sekolah}'}</span>
              </p>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Template Hadir Tepat Waktu</label>
                <textarea
                  rows={3}
                  value={tplPresent}
                  onChange={(e) => setTplPresent(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Template Terlambat</label>
                <textarea
                  rows={3}
                  value={tplLate}
                  onChange={(e) => setTplLate(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Template Tidak Absen</label>
                <textarea
                  rows={3}
                  value={tplAbsent}
                  onChange={(e) => setTplAbsent(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2942]/20"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-lg cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Menyimpan...' : 'Simpan Pengaturan WhatsApp'}
              </button>
            </div>
          </form>

          <div className="lg:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#0F2942]">
                <MessageSquare className="w-4 h-4" />
                Kirim Notifikasi Tidak Absen
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {todayAbsent.op.active
                  ? `Saat ini ada ${todayAbsent.list.length} siswa belum absen. Batas waktu: ${settings.absentCutoff} WIB (${isPastCutoff ? 'sudah terlewati' : 'belum terlewati'}).`
                  : `Hari ini libur (${todayAbsent.op.reason}).`}
              </p>
              <button
                type="button"
                disabled={!todayAbsent.op.active || todayAbsent.list.length === 0 || sendingBulk}
                onClick={() => void handleBulkAbsentDispatch()}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {sendingBulk ? 'Mengirim...' : `Kirim ke ${todayAbsent.list.length} Orang Tua`}
              </button>
            </div>

            <div className="bg-sky-50 border border-sky-200 rounded-xl p-5 space-y-2 text-xs text-sky-900">
              <p className="font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-sky-700 shrink-0" />
                Mode Kirim Satu Arah (No-Reply)
              </p>
              <p className="leading-relaxed">
                Server SAPA MAJA hanya mengirim pesan keluar dan <strong>tidak memiliki kotak masuk / webhook balasan</strong>. Setiap pesan otomatis diberi catatan <em>&ldquo;Mohon tidak membalas ke nomor ini&rdquo;</em> di bagian bawah.
              </p>
              <p className="text-[11px] text-sky-800 leading-relaxed">
                Catatan: WhatsApp/Meta tidak menyediakan tombol untuk mengunci kolom ketik pada chat biasa di HP orang tua, sehingga balasan yang masuk tidak akan dibaca atau diproses oleh sistem.
              </p>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-2.5 text-xs text-slate-700">
              <p className="font-bold text-slate-900">Kebutuhan Variabel Server (.env / Secrets)</p>
              <p className="leading-relaxed">
                Demi keamanan, token API tidak disimpan di browser maupun database publik. Atur variabel berikut pada lingkungan server:
              </p>
              <ul className="space-y-1.5 font-mono text-[11px] text-slate-800 bg-white border border-slate-200 rounded-lg p-3">
                <li>WA_PROVIDER=meta_cloud</li>
                <li>WA_PHONE_NUMBER_ID=...</li>
                <li>WA_API_TOKEN=...</li>
                <li>WA_API_URL=https://...</li>
              </ul>
              <p className="text-[11px] text-slate-500 leading-relaxed">
                Mendukung Meta WhatsApp Cloud API resmi, Fonnte, Wablas, atau webhook HTTPS kustom. Tanpa variabel tersebut, pengiriman berjalan dalam mode simulasi log yang transparan.
              </p>
            </div>
          </div>
        </div>
      )}

      {tab === 'contacts' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3">
            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={contactSearch}
                onChange={(e) => setContactSearch(e.target.value)}
                placeholder="Cari siswa atau kelas..."
                className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-2.5 px-4">NIS</th>
                  <th className="py-2.5 px-4">Nama Siswa</th>
                  <th className="py-2.5 px-4">Kelas</th>
                  <th className="py-2.5 px-4">Nama Orang Tua</th>
                  <th className="py-2.5 px-4">No. WhatsApp</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredContacts.map((s) => {
                  const c = studentContacts.get(s.nis);
                  const isEditing = editingPhone?.nis === s.nis;
                  return (
                    <tr key={s.nis} className="hover:bg-slate-50/70">
                      <td className="py-2 px-4 font-mono text-xs text-slate-700">{s.nis}</td>
                      <td className="py-2 px-4 font-medium text-slate-900">{s.name}</td>
                      <td className="py-2 px-4 text-xs text-slate-600">{s.className}</td>
                      <td className="py-2 px-4 text-xs">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editingPhone.parentName}
                            onChange={(e) => setEditingPhone({ ...editingPhone, parentName: e.target.value })}
                            className="px-2 py-1 text-xs border border-slate-300 rounded w-40"
                          />
                        ) : (
                          c?.parentName || '-'
                        )}
                      </td>
                      <td className="py-2 px-4 font-mono text-xs">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editingPhone.parentPhone}
                            onChange={(e) => setEditingPhone({ ...editingPhone, parentPhone: e.target.value })}
                            className="px-2 py-1 text-xs font-mono border border-slate-300 rounded w-40"
                            placeholder="0812xxxxxxxx"
                          />
                        ) : (
                          c?.parentPhone || <span className="text-slate-400 font-sans">Belum diisi</span>
                        )}
                      </td>
                      <td className="py-2 px-4 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleSaveContact()}
                              className="px-2.5 py-1 text-xs font-semibold text-white bg-[#0F2942] rounded cursor-pointer"
                            >
                              Simpan
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingPhone(null)}
                              className="px-2.5 py-1 text-xs border border-slate-300 rounded cursor-pointer"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              setEditingPhone({
                                nis: s.nis,
                                parentName: c?.parentName || '',
                                parentPhone: c?.parentPhone || '',
                              })
                            }
                            className="px-2.5 py-1 text-xs font-medium text-[#0F2942] border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                          >
                            Edit Kontak
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-slate-700">Riwayat Pengiriman Notifikasi (Terbaru di Atas)</p>
              {queuedLogs.length > 0 && (
                <p className="text-[11px] text-amber-700 mt-0.5">
                  Ada {queuedLogs.length} pesan berstatus Antrean (biasanya berasal dari scan oleh Petugas Piket yang tidak memiliki akses nomor HP orang tua).
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {queuedLogs.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleDispatchQueue()}
                  disabled={sendingQueue}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  {sendingQueue ? 'Mengirim Antrean...' : `Kirim Antrean (${queuedLogs.length})`}
                </button>
              )}
              <button
                type="button"
                onClick={() => void loadLogs()}
                disabled={loadingLogs}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingLogs ? 'animate-spin' : ''}`} />
                Muat Ulang
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <tr>
                  <th className="py-2.5 px-4 whitespace-nowrap">Tanggal</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Siswa</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Peristiwa</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Penerima</th>
                  <th className="py-2.5 px-4 whitespace-nowrap">Status</th>
                  <th className="py-2.5 px-4">Ringkasan Pesan / Error</th>
                  <th className="py-2.5 px-4 whitespace-nowrap text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      Belum ada riwayat notifikasi WhatsApp.
                    </td>
                  </tr>
                ) : (
                  logs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono whitespace-nowrap">{l.dateKey}</td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="font-semibold text-slate-900">{l.studentName}</span>
                        <span className="text-slate-500"> · {l.className}</span>
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap capitalize">{l.eventType.replace('_', ' ')}</td>
                      <td className="py-2.5 px-4 font-mono whitespace-nowrap text-slate-600">{l.recipientLabel}</td>
                      <td className="py-2.5 px-4 font-bold whitespace-nowrap">
                        <span
                          className={
                            l.deliveryStatus === 'terkirim'
                              ? 'text-emerald-700'
                              : l.deliveryStatus === 'gagal'
                                ? 'text-red-700'
                                : l.deliveryStatus === 'menunggu'
                                  ? 'text-amber-700'
                                  : 'text-slate-600'
                          }
                        >
                          {l.deliveryStatus === 'terkirim'
                            ? 'Terkirim'
                            : l.deliveryStatus === 'gagal'
                              ? 'Gagal'
                              : l.deliveryStatus === 'menunggu'
                                ? 'Antrean'
                                : 'Simulasi'}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 max-w-md">
                        {l.errorMessage ? (
                          <p className="text-red-700 font-medium break-words">{l.errorMessage}</p>
                        ) : (
                          <p className="truncate" title={l.messagePreview}>{l.messagePreview}</p>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {(l.deliveryStatus === 'menunggu' || l.deliveryStatus === 'gagal') && (
                          <button
                            type="button"
                            disabled={retryingLogId === l.id || sendingQueue}
                            onClick={() => void handleDispatchOneLog(l)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-white bg-[#0F2942] hover:bg-[#163A5C] rounded-md cursor-pointer disabled:opacity-50"
                          >
                            <Send className="w-3 h-3" />
                            {retryingLogId === l.id
                              ? 'Mengirim...'
                              : l.deliveryStatus === 'gagal'
                                ? 'Coba Lagi'
                                : 'Kirim'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
