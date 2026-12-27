import { useEffect } from 'react';
import { playActionSound, speakIndonesian } from '../lib/soundEffects';

function resolveActionSpeech(btn: HTMLElement): string | null {
  if (btn.dataset.sound === 'none') return null;
  if (btn.dataset.speak) return btn.dataset.speak;

  const rawText = `${btn.getAttribute('aria-label') || ''} ${btn.textContent || ''} ${btn.getAttribute('title') || ''}`
    .replace(/\s+/g, ' ')
    .trim();
  const label = rawText.toLowerCase();

  // Theme toggles
  if (label.includes('mode terang')) return 'Mode terang aktif';
  if (label.includes('mode gelap')) return 'Mode gelap aktif';

  // Auth
  if (label.includes('lanjutkan dengan google')) return 'Membuka login akun Google';
  if (label.includes('keluar')) return 'Keluar dari aplikasi';

  // Navigation menu items
  if (btn.closest('nav') || btn.closest('aside')) {
    if (label.includes('overview') || label.includes('dashboard')) return 'Membuka Dashboard';
    if (label.includes('scanner')) return 'Membuka Scanner';
    if (label.includes('siswa')) return 'Membuka Database Siswa';
    if (label.includes('disiplin') || label.includes('kedisiplinan')) return 'Membuka Kedisiplinan';
    if (label.includes('wali kelas')) return 'Membuka Rekap Wali Kelas';
    if (label.includes('rekap')) return 'Membuka Rekap Kehadiran';
    if (label.includes('absen')) return 'Membuka daftar tidak absen';
    if (label.includes('whatsapp')) return 'Membuka Notifikasi WhatsApp';
    if (label.includes('pengaturan')) return 'Membuka Pengaturan';
    if (label.includes('sapa maja')) return 'Kembali ke Dashboard';
  }

  // Primary CRUD / action buttons
  if (label.includes('ganti / unggah logo')) return 'Pilih file logo sekolah';
  if (label.includes('logo bawaan')) return 'Logo dikembalikan ke bawaan';
  if (label.includes('unggah foto')) return 'Pilih file foto admin';
  if (label.includes('reset')) return 'Mengembalikan ke pengaturan bawaan';
  if (label.includes('simpan')) return 'Menyimpan data';
  if (label.includes('hapus')) return 'Menghapus data';
  if (label.includes('batal')) return 'Dibatalkan';
  if (label.includes('tutup')) return 'Menutup jendela';
  if (label.includes('atur')) return 'Membuka pengaturan';
  if (label.includes('daftarkan')) return 'Mendaftarkan akun pengguna';
  if (label.includes('aktifkan') && !label.includes('non')) return 'Mengaktifkan akun';
  if (label.includes('nonaktifkan')) return 'Menonaktifkan akun';
  if (label.includes('impor')) return 'Memilih file impor siswa';
  if (label.includes('template')) return 'Mengunduh template Excel';
  if (label.includes('ekspor') || label.includes('unduh')) return 'Mengunduh file';
  if (label.includes('cetak')) return 'Membuka tampilan cetak';
  if (label.includes('kirim')) return 'Mengirim notifikasi WhatsApp';
  if (label.includes('tambah')) return 'Menambahkan data';
  if (label.includes('catat')) return 'Mencatat kehadiran';
  if (label.includes('edit')) return 'Membuka edit data';
  if (label.includes('mulai kamera')) return 'Mengaktifkan kamera scanner';
  if (label.includes('hentikan kamera')) return 'Menghentikan kamera scanner';
  if (label.includes('buka database siswa')) return 'Membuka Database Siswa';
  if (label.includes('scanner')) return 'Membuka Scanner';
  if (label.includes('siswa')) return 'Membuka Database Siswa';
  if (label.includes('live')) return 'Membuka Live Report';
  if (label.includes('buka menu')) return 'Membuka menu';

  // Fallback: speak short button label cleanly if readable
  const short = (btn.textContent || btn.getAttribute('aria-label') || '')
    .replace(/\s+/g, ' ')
    .trim();
  if (short && short.length <= 28) {
    return short;
  }
  return 'Aksi dipilih';
}

/**
 * Global interactive micro-interactions controller:
 * - Magnetic pull effect on buttons (desktop fine pointer only)
 * - 3D perspective tilt + cursor glow on [data-tilt] cards (desktop fine pointer only)
 * - Natural Indonesian human voice notification on every button click & control change
 */
export function InteractiveEffects() {
  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const finePointer = window.matchMedia('(pointer: fine)').matches;

    let activeMagneticBtn: HTMLElement | null = null;
    let activeTiltCard: HTMLElement | null = null;

    const resetMagnetic = (el: HTMLElement | null) => {
      if (!el) return;
      el.classList.remove('fx-magnetic-active');
      el.style.setProperty('--mag-x', '0px');
      el.style.setProperty('--mag-y', '0px');
    };

    const resetTilt = (el: HTMLElement | null) => {
      if (!el) return;
      el.classList.remove('fx-tilt-active');
      el.style.setProperty('--tilt-rx', '0deg');
      el.style.setProperty('--tilt-ry', '0deg');
      el.style.setProperty('--tilt-gx', '50%');
      el.style.setProperty('--tilt-gy', '50%');
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (prefersReduced || !finePointer) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;

      // 1. Magnetic button tracking
      const rawBtn = target.closest('button, a[role="button"]') as HTMLElement | null;
      const isValidMagnetic =
        rawBtn &&
        !(rawBtn as HTMLButtonElement).disabled &&
        rawBtn.dataset.noMagnetic === undefined &&
        !rawBtn.closest('.no-print-magnetic');

      if (isValidMagnetic && rawBtn) {
        if (activeMagneticBtn && activeMagneticBtn !== rawBtn) {
          resetMagnetic(activeMagneticBtn);
        }
        const rect = rawBtn.getBoundingClientRect();
        if (rect.width >= 30 && rect.height >= 26 && rect.width <= 420) {
          activeMagneticBtn = rawBtn;
          const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
          const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
          const maxShift = rect.width > 120 ? 7 : 5;
          const tx = Math.max(-maxShift, Math.min(maxShift, relX * maxShift));
          const ty = Math.max(-maxShift, Math.min(maxShift, relY * maxShift));
          rawBtn.classList.add('fx-magnetic-ready', 'fx-magnetic-active');
          rawBtn.style.setProperty('--mag-x', `${tx.toFixed(2)}px`);
          rawBtn.style.setProperty('--mag-y', `${ty.toFixed(2)}px`);
        }
      } else if (activeMagneticBtn) {
        resetMagnetic(activeMagneticBtn);
        activeMagneticBtn = null;
      }

      // 2. 3D tilt card tracking
      const card = target.closest('[data-tilt]') as HTMLElement | null;
      if (card) {
        if (activeTiltCard && activeTiltCard !== card) {
          resetTilt(activeTiltCard);
        }
        activeTiltCard = card;
        const rect = card.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const px = (e.clientX - rect.left) / rect.width;
          const py = (e.clientY - rect.top) / rect.height;
          const maxDeg = card.dataset.tilt === 'soft' ? 4 : 6;
          const ry = (px - 0.5) * 2 * maxDeg;
          const rx = -(py - 0.5) * 2 * maxDeg;
          card.classList.add('fx-tilt-ready', 'fx-tilt-active');
          card.style.setProperty('--tilt-rx', `${rx.toFixed(2)}deg`);
          card.style.setProperty('--tilt-ry', `${ry.toFixed(2)}deg`);
          card.style.setProperty('--tilt-gx', `${(px * 100).toFixed(1)}%`);
          card.style.setProperty('--tilt-gy', `${(py * 100).toFixed(1)}%`);
        }
      } else if (activeTiltCard) {
        resetTilt(activeTiltCard);
        activeTiltCard = null;
      }
    };

    const handlePointerLeaveWindow = () => {
      resetMagnetic(activeMagneticBtn);
      resetTilt(activeTiltCard);
      activeMagneticBtn = null;
      activeTiltCard = null;
    };

    const handleClickCapture = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const btn = target.closest('button, a[role="button"]') as HTMLElement | null;
      if (!btn || (btn as HTMLButtonElement).disabled) return;

      const phrase = resolveActionSpeech(btn);
      if (phrase) {
        playActionSound('click', phrase);
      }
    };

    const handleChangeCapture = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const tag = target.tagName;
      if (tag === 'SELECT') {
        const select = target as HTMLSelectElement;
        const chosen = select.options[select.selectedIndex]?.text || select.value;
        speakIndonesian(`Dipilih ${chosen}`);
      } else if (tag === 'INPUT') {
        const input = target as HTMLInputElement;
        if (input.type === 'checkbox') {
          speakIndonesian(input.checked ? 'Pilihan diaktifkan' : 'Pilihan dimatikan');
        } else if (input.type === 'date') {
          speakIndonesian('Tanggal diperbarui');
        } else if (input.type === 'time') {
          speakIndonesian('Jam diperbarui');
        } else if (input.type === 'file' && input.files && input.files.length > 0) {
          speakIndonesian('File siap diproses');
        }
      }
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.addEventListener('pointerleave', handlePointerLeaveWindow);
    document.addEventListener('click', handleClickCapture, true);
    document.addEventListener('change', handleChangeCapture, true);

    return () => {
      resetMagnetic(activeMagneticBtn);
      resetTilt(activeTiltCard);
      window.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('pointerleave', handlePointerLeaveWindow);
      document.removeEventListener('click', handleClickCapture, true);
      document.removeEventListener('change', handleChangeCapture, true);
    };
  }, []);

  return null;
}
