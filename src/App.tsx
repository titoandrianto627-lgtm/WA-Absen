import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  LayoutDashboard,
  ScanLine,
  Users,
  IdCard,
  ShieldAlert,
  Table2,
  ClipboardList,
  UserX,
  MessageSquare,
  Settings,
  LogOut,
  Menu,
  X,
  Sun,
  Moon,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEFAULT_SETTINGS,
  emailToKey,
  getJakartaNowParts,
  isValidSafeHttpsOrLocalAsset,
} from './lib/utils';
import { ErrorBoundary } from './components/ErrorBoundary';
import { InteractiveEffects } from './components/InteractiveEffects';
import { LoginView } from './components/LoginView';
import { GlobalUsbScanner } from './components/GlobalUsbScanner';
import { isSoundEnabled, playActionSound, setSoundEnabled, speakIndonesian } from './lib/soundEffects';
import { SchoolCrest } from './components/SchoolCrest';
import { DashboardView } from './components/DashboardView';
import { ScannerView } from './components/ScannerView';
import { StudentsView } from './components/StudentsView';
import { QrCardsView } from './components/QrCardsView';
import { DisciplineView } from './components/DisciplineView';
import { AttendanceRecapView } from './components/AttendanceRecapView';
import { WaliKelasRecapView } from './components/WaliKelasRecapView';
import { AbsentView } from './components/AbsentView';
import { WhatsAppView } from './components/WhatsAppView';
import { SettingsView } from './components/SettingsView';
import type {
  AttendanceRecord,
  AuthorizedUser,
  Holiday,
  MenuId,
  SchoolSettings,
  SemesterType,
  Student,
  StudentContact,
  UserRole,
  WaliKelasOverride,
} from './types';

interface NavItem {
  id: MenuId;
  label: string;
  shortLabel: string;
  icon: typeof LayoutDashboard;
  adminOnly: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Overview', icon: LayoutDashboard, adminOnly: false },
  { id: 'scanner', label: 'Scanner & Live Report', shortLabel: 'Scanner', icon: ScanLine, adminOnly: false },
  { id: 'students', label: 'Database Siswa', shortLabel: 'Siswa', icon: Users, adminOnly: true },
  { id: 'qrcards', label: 'Cetak Kartu QR', shortLabel: 'Kartu QR', icon: IdCard, adminOnly: false },
  { id: 'discipline', label: 'Kedisiplinan', shortLabel: 'Disiplin', icon: ShieldAlert, adminOnly: true },
  { id: 'recap', label: 'Rekap Kehadiran', shortLabel: 'Rekap', icon: Table2, adminOnly: true },
  { id: 'walikelas', label: 'Rekap Wali Kelas', shortLabel: 'Wali Kelas', icon: ClipboardList, adminOnly: true },
  { id: 'absent', label: 'Tidak Absen', shortLabel: 'Absen', icon: UserX, adminOnly: true },
  { id: 'whatsapp', label: 'Notifikasi WhatsApp', shortLabel: 'WhatsApp', icon: MessageSquare, adminOnly: true },
  { id: 'settings', label: 'Pengaturan', shortLabel: 'Pengaturan', icon: Settings, adminOnly: true },
];

function SapaMajaShell() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [userRole, setUserRole] = useState<UserRole | null>(null);
  const [unauthorizedEmail, setUnauthorizedEmail] = useState<string | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [loginLoading, setLoginLoading] = useState(false);

  const [activeMenu, setActiveMenu] = useState<MenuId>('dashboard');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [soundOn, setSoundOn] = useState(() => isSoundEnabled());
  const pendingWelcomeRef = useRef(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const handleToggleSound = () => {
    const next = !soundOn;
    setSoundEnabled(next);
    setSoundOn(next);
    if (next) {
      playActionSound('success', 'Notifikasi suara aktif');
    }
  };

  const todayInfo = useMemo(() => getJakartaNowParts(), []);
  const [selectedMonth, setSelectedMonth] = useState(todayInfo.monthKey);

  const [settings, setSettings] = useState<SchoolSettings>(DEFAULT_SETTINGS);
  const [uploadedLogoDataUrl, setUploadedLogoDataUrl] = useState('');
  const [uploadedAdminPhotoDataUrl, setUploadedAdminPhotoDataUrl] = useState('');
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [studentContacts, setStudentContacts] = useState<Map<string, StudentContact>>(new Map());
  const [todayAttendance, setTodayAttendance] = useState<AttendanceRecord[]>([]);
  const [monthAttendance, setMonthAttendance] = useState<AttendanceRecord[]>([]);
  const [monthOverrides, setMonthOverrides] = useState<WaliKelasOverride[]>([]);
  const [authorizedUsers, setAuthorizedUsers] = useState<AuthorizedUser[]>([]);

  // 1. Auth readiness & RBAC lookup
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setAuthError(null);
      setUnauthorizedEmail(null);
      if (!user) {
        setFirebaseUser(null);
        setUserRole(null);
        setAuthReady(true);
        return;
      }

      const email = (user.email || '').trim().toLowerCase();
      if (!email || !user.emailVerified) {
        setUnauthorizedEmail(email || 'akun-tidak-terverifikasi');
        setFirebaseUser(user);
        setUserRole(null);
        setAuthReady(true);
        return;
      }

      if (email === BOOTSTRAPPED_ADMIN_EMAIL) {
        setFirebaseUser(user);
        setUserRole('admin');
        setAuthReady(true);
        return;
      }

      try {
        const key = emailToKey(email);
        const snap = await getDoc(doc(db, 'authorizedUsers', key));
        if (snap.exists()) {
          const data = snap.data() as Omit<AuthorizedUser, 'id'>;
          if (data.active && (data.role === 'admin' || data.role === 'piket')) {
            setFirebaseUser(user);
            setUserRole(data.role);
            if (data.role === 'piket') {
              setActiveMenu((prev) => (prev === 'dashboard' || prev === 'scanner' ? prev : 'dashboard'));
            }
            setAuthReady(true);
            return;
          }
        }
        setFirebaseUser(user);
        setUnauthorizedEmail(email);
        setUserRole(null);
      } catch {
        setFirebaseUser(user);
        setUnauthorizedEmail(email);
        setUserRole(null);
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, []);

  // 2. Load School Settings & Branding Logo
  useEffect(() => {
    if (!authReady || !firebaseUser || !userRole) return;
    const unsubSchool = onSnapshot(
      doc(db, 'settings', 'school'),
      (snap) => {
        if (snap.exists()) {
          setSettings({ ...DEFAULT_SETTINGS, ...(snap.data() as Partial<SchoolSettings>) });
        } else {
          setSettings(DEFAULT_SETTINGS);
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'settings/school');
      }
    );
    const unsubBranding = onSnapshot(
      doc(db, 'settings', 'branding'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as { logoDataUrl?: string; adminPhotoDataUrl?: string };
          setUploadedLogoDataUrl(typeof data.logoDataUrl === 'string' ? data.logoDataUrl : '');
          setUploadedAdminPhotoDataUrl(
            typeof data.adminPhotoDataUrl === 'string' ? data.adminPhotoDataUrl : ''
          );
        } else {
          setUploadedLogoDataUrl('');
          setUploadedAdminPhotoDataUrl('');
        }
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, 'settings/branding');
      }
    );
    return () => {
      unsubSchool();
      unsubBranding();
    };
  }, [authReady, firebaseUser, userRole]);

  // 3. Load Holidays, Students, Today Attendance (authorized users)
  useEffect(() => {
    if (!authReady || !firebaseUser || !userRole) return;

    const unsubHolidays = onSnapshot(
      query(collection(db, 'holidays'), limit(100)),
      (snap) => {
        const list: Holiday[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<Holiday, 'id'>) }))
          .sort((a, b) => a.startDate.localeCompare(b.startDate));
        setHolidays(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'holidays')
    );

    const unsubStudents = onSnapshot(
      query(collection(db, 'students'), limit(1000)),
      (snap) => {
        const list: Student[] = snap.docs.map((d) => d.data() as Student);
        setStudents(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'students')
    );

    const unsubToday = onSnapshot(
      query(
        collection(db, 'attendance'),
        where('dateKey', '==', todayInfo.dateKey),
        limit(500)
      ),
      (snap) => {
        const list: AttendanceRecord[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AttendanceRecord, 'id'>),
        }));
        setTodayAttendance(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'attendance')
    );

    return () => {
      unsubHolidays();
      unsubStudents();
      unsubToday();
    };
  }, [authReady, firebaseUser, userRole, todayInfo.dateKey]);

  // 4. Admin-only collections (PII contacts, authorizedUsers, month overrides)
  useEffect(() => {
    if (!authReady || !firebaseUser || userRole !== 'admin') {
      setStudentContacts(new Map());
      setAuthorizedUsers([]);
      setMonthOverrides([]);
      return;
    }

    const unsubContacts = onSnapshot(
      query(collection(db, 'studentContacts'), limit(1000)),
      (snap) => {
        const map = new Map<string, StudentContact>();
        for (const d of snap.docs) {
          const data = d.data() as StudentContact;
          map.set(data.nis, data);
        }
        setStudentContacts(map);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'studentContacts')
    );

    const unsubUsers = onSnapshot(
      query(collection(db, 'authorizedUsers'), limit(100)),
      (snap) => {
        const list: AuthorizedUser[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<AuthorizedUser, 'id'>),
        }));
        setAuthorizedUsers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'authorizedUsers')
    );

    const monthStart = `${selectedMonth}-01`;
    const monthEnd = `${selectedMonth}-31`;
    const unsubOverrides = onSnapshot(
      query(
        collection(db, 'waliKelasOverrides'),
        where('dateKey', '>=', monthStart),
        where('dateKey', '<=', monthEnd),
        limit(2000)
      ),
      (snap) => {
        const list: WaliKelasOverride[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<WaliKelasOverride, 'id'>),
        }));
        setMonthOverrides(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'waliKelasOverrides')
    );

    return () => {
      unsubContacts();
      unsubUsers();
      unsubOverrides();
    };
  }, [authReady, firebaseUser, userRole, selectedMonth]);

  // 5. Fetch monthly attendance for admin views (re-fetched when month or today's scan count changes)
  const loadMonthAttendance = useCallback(async () => {
    if (!authReady || !firebaseUser || userRole !== 'admin') return;
    const monthStart = `${selectedMonth}-01`;
    const monthEnd = `${selectedMonth}-31`;
    try {
      const snap = await getDocs(
        query(
          collection(db, 'attendance'),
          where('dateKey', '>=', monthStart),
          where('dateKey', '<=', monthEnd),
          limit(2500)
        )
      );
      const list: AttendanceRecord[] = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<AttendanceRecord, 'id'>),
      }));
      setMonthAttendance(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'attendance');
    }
  }, [authReady, firebaseUser, userRole, selectedMonth]);

  useEffect(() => {
    if (
      activeMenu === 'discipline' ||
      activeMenu === 'recap' ||
      activeMenu === 'walikelas' ||
      activeMenu === 'absent'
    ) {
      void loadMonthAttendance();
    }
  }, [activeMenu, selectedMonth, todayAttendance.length, loadMonthAttendance]);

  useEffect(() => {
    if (!pendingWelcomeRef.current || !authReady || !firebaseUser) return;
    if (userRole) {
      pendingWelcomeRef.current = false;
      const name = (firebaseUser.displayName || '').trim().split(/\s+/)[0];
      speakIndonesian(name ? `Selamat datang, ${name}, di SAPA MAJA` : 'Selamat datang di SAPA MAJA');
    } else if (unauthorizedEmail) {
      pendingWelcomeRef.current = false;
    }
  }, [authReady, firebaseUser, userRole, unauthorizedEmail]);

  const handleGoogleLogin = async () => {
    setLoginLoading(true);
    setAuthError(null);
    pendingWelcomeRef.current = true;
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      pendingWelcomeRef.current = false;
      const msg = err instanceof Error ? err.message : '';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError('Gagal masuk dengan akun Google. Pastikan jendela pop-up tidak diblokir browser.');
      }
    } finally {
      setLoginLoading(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setActiveMenu('dashboard');
  };

  const handleSaveSettings = async (patch: Partial<SchoolSettings>) => {
    const user = auth.currentUser;
    if (!user || userRole !== 'admin') return;

    const merged: SchoolSettings = {
      ...settings,
      ...patch,
    };

    try {
      await setDoc(doc(db, 'settings', 'school'), {
        schoolName: merged.schoolName.slice(0, 160),
        npsn: merged.npsn.slice(0, 12),
        statusAccreditation: merged.statusAccreditation.slice(0, 80),
        principalName: merged.principalName.slice(0, 120),
        academicYear: merged.academicYear.slice(0, 12),
        activeSemester: merged.activeSemester,
        address: (merged.address || '').slice(0, 260),
        entryDeadline: merged.entryDeadline,
        absentCutoff: merged.absentCutoff,
        schoolLogoUrl:
          merged.schoolLogoUrl && merged.schoolLogoUrl.startsWith('https://')
            ? merged.schoolLogoUrl.slice(0, 500)
            : '',
        adminDisplayName: (merged.adminDisplayName || '').slice(0, 120),
        adminPhotoUrl:
          merged.adminPhotoUrl && merged.adminPhotoUrl.startsWith('https://')
            ? merged.adminPhotoUrl.slice(0, 500)
            : '',
        waMode: merged.waMode,
        waAutoOnScan: Boolean(merged.waAutoOnScan),
        waAutoOnAbsent: Boolean(merged.waAutoOnAbsent),
        waTemplatePresent: (merged.waTemplatePresent || '').slice(0, 1000),
        waTemplateLate: (merged.waTemplateLate || '').slice(0, 1000),
        waTemplateAbsent: (merged.waTemplateAbsent || '').slice(0, 1000),
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/school');
    }
  };

  const handleChangeSemester = async (semester: SemesterType) => {
    await handleSaveSettings({ activeSemester: semester });
  };

  const handleUploadSchoolLogo = async (logoDataUrl: string) => {
    const user = auth.currentUser;
    if (!user || userRole !== 'admin') return;
    try {
      await setDoc(
        doc(db, 'settings', 'branding'),
        {
          logoDataUrl,
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/branding');
    }
  };

  const handleResetSchoolLogo = async () => {
    const user = auth.currentUser;
    if (!user || userRole !== 'admin') return;
    try {
      await setDoc(
        doc(db, 'settings', 'branding'),
        {
          logoDataUrl: '',
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await handleSaveSettings({ schoolLogoUrl: '' });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/branding');
    }
  };

  const handleUploadAdminPhoto = async (adminPhotoDataUrl: string) => {
    const user = auth.currentUser;
    if (!user || userRole !== 'admin') return;
    try {
      await setDoc(
        doc(db, 'settings', 'branding'),
        {
          adminPhotoDataUrl,
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/branding');
    }
  };

  const handleResetAdminPhoto = async () => {
    const user = auth.currentUser;
    if (!user || userRole !== 'admin') return;
    try {
      await setDoc(
        doc(db, 'settings', 'branding'),
        {
          adminPhotoDataUrl: '',
          updatedBy: user.uid,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      await handleSaveSettings({ adminPhotoUrl: '' });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'settings/branding');
    }
  };

  const displaySettings = useMemo<SchoolSettings>(() => {
    return {
      ...settings,
      ...(uploadedLogoDataUrl ? { schoolLogoUrl: uploadedLogoDataUrl } : {}),
      ...(uploadedAdminPhotoDataUrl ? { adminPhotoUrl: uploadedAdminPhotoDataUrl } : {}),
    };
  }, [settings, uploadedLogoDataUrl, uploadedAdminPhotoDataUrl]);

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => (userRole === 'admin' ? true : !item.adminOnly)),
    [userRole]
  );

  const activeNavMeta = visibleNavItems.find((n) => n.id === activeMenu) || visibleNavItems[0];

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F2F3F5] dark:bg-[#0D1014] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <SchoolCrest src={displaySettings.schoolLogoUrl} sizeClass="w-14 h-14 mx-auto" />
          <p className="text-sm font-medium text-neutral-600 dark:text-slate-300">Memuat SAPA MAJA...</p>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !userRole) {
    return (
      <LoginView
        loading={loginLoading}
        errorMessage={authError}
        unauthorizedEmail={unauthorizedEmail}
        onGoogleLogin={handleGoogleLogin}
        onSignOut={handleSignOut}
      />
    );
  }

  const navigate = (menu: MenuId) => {
    const target = visibleNavItems.find((n) => n.id === menu);
    if (!target) return;
    setActiveMenu(menu);
    setMobileDrawerOpen(false);
  };

  const displayUserName =
    userRole === 'admin' && settings.adminDisplayName?.trim()
      ? settings.adminDisplayName
      : firebaseUser.displayName || 'Pengguna';

  const displayUserAvatar =
    (isValidSafeHttpsOrLocalAsset(displaySettings.adminPhotoUrl) ? displaySettings.adminPhotoUrl : '') ||
    (isValidSafeHttpsOrLocalAsset(firebaseUser.photoURL || undefined) ? firebaseUser.photoURL || '' : '');

  const topPillNavItems = visibleNavItems.filter((n) => n.id !== 'settings');

  return (
    <div className="min-h-screen bg-[#F2F3F5] dark:bg-[#0D1014] text-[#1A1D21] dark:text-slate-100 transition-colors">
      <GlobalUsbScanner
        enabled={Boolean(firebaseUser && userRole)}
        settings={displaySettings}
        students={students}
        studentContacts={studentContacts}
        holidays={holidays}
        userRole={userRole}
      />
      <div className="max-w-[1520px] mx-auto px-3 sm:px-5 py-3 sm:py-4 flex flex-col gap-4 min-h-screen print:p-0 print:gap-0 print:max-w-none">
        {/* TOP FLOATING BAR (Brand — Pill Nav — Profile & Actions) */}
        <header className="no-print sticky top-3 z-30 flex items-center justify-between gap-4 bg-white/95 dark:bg-[#151A21]/95 backdrop-blur-md border border-neutral-200/80 dark:border-white/10 rounded-full px-3 sm:px-4 py-2 shadow-[0_4px_20px_-8px_rgba(15,23,42,0.08)]">
          {/* Left: Mobile menu + School logo + Wordmark */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="lg:hidden p-2 text-neutral-600 dark:text-slate-300 hover:text-[#1A1D21] dark:hover:text-white rounded-full hover:bg-neutral-100 dark:hover:bg-white/10 cursor-pointer"
              aria-label="Buka menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => navigate('dashboard')}
              className="flex items-center gap-2.5 cursor-pointer shrink-0"
            >
              <SchoolCrest src={displaySettings.schoolLogoUrl} sizeClass="w-8 h-8" />
              <span className="font-display font-bold text-base tracking-tight text-[#1A1D21] dark:text-white whitespace-nowrap">
                SAPA MAJA
              </span>
            </button>
          </div>

          {/* Center: Floating Pill Navigation */}
          <nav className="hidden lg:flex items-center gap-0.5 xl:gap-1 bg-[#F2F3F5] dark:bg-white/5 p-1 rounded-full overflow-x-auto max-w-full">
            {topPillNavItems.map((item) => {
              const isActive = activeMenu === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.id)}
                  className={`px-2.5 xl:px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-[#1A1D21] text-white dark:bg-[#EE5D2B] shadow-sm'
                      : 'text-neutral-600 dark:text-slate-300 hover:text-[#1A1D21] dark:hover:text-white'
                  }`}
                >
                  {item.shortLabel}
                </button>
              );
            })}
          </nav>

          {/* Right: Settings Icon (Admin) + User Profile */}
          <div className="flex items-center gap-2 shrink-0">
            {userRole === 'admin' && (
              <button
                type="button"
                onClick={() => navigate('settings')}
                title="Pengaturan"
                className={`hidden sm:inline-flex w-9 h-9 items-center justify-center rounded-full border transition-colors cursor-pointer ${
                  activeMenu === 'settings'
                    ? 'bg-[#1A1D21] text-white border-[#1A1D21] dark:bg-[#EE5D2B] dark:border-[#EE5D2B]'
                    : 'bg-[#F7F8FA] dark:bg-white/5 text-neutral-600 dark:text-slate-300 border-neutral-200/80 dark:border-white/10 hover:text-[#1A1D21] dark:hover:text-white'
                }`}
              >
                <Settings className="w-4 h-4" />
              </button>
            )}

            <div className="flex items-center gap-2.5 pl-1 pr-2 py-1 rounded-full bg-[#F7F8FA] dark:bg-white/5 border border-neutral-200/70 dark:border-white/10">
              {displayUserAvatar ? (
                <img
                  src={displayUserAvatar}
                  alt={displayUserName}
                  referrerPolicy="no-referrer"
                  className="w-7 h-7 rounded-full object-cover shrink-0"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-[#1A1D21] dark:bg-[#EE5D2B] text-white text-[11px] font-bold flex items-center justify-center shrink-0">
                  {displayUserName.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="hidden sm:block text-left leading-tight max-w-[140px]">
                <p className="text-xs font-semibold text-[#1A1D21] dark:text-white truncate">
                  {displayUserName}
                </p>
                <p className="text-[10px] text-neutral-500 dark:text-slate-400 truncate">
                  {userRole === 'admin' ? 'Admin' : 'Petugas Piket'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title="Keluar"
                aria-label="Keluar"
                className="p-1.5 text-neutral-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400 rounded-full cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileDrawerOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-black/50 backdrop-blur-[1px]"
              onClick={() => setMobileDrawerOpen(false)}
            />
            <aside className="relative z-10 w-[272px] max-w-[85vw] bg-white dark:bg-[#151A21] text-[#1A1D21] dark:text-white flex flex-col justify-between h-full p-5 shadow-2xl">
              <div>
                <div className="flex items-center justify-between pb-4 mb-4 border-b border-neutral-200 dark:border-white/10">
                  <div className="flex items-center gap-2.5">
                    <SchoolCrest src={displaySettings.schoolLogoUrl} sizeClass="w-9 h-9" />
                    <span className="font-display font-bold text-base">SAPA MAJA</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileDrawerOpen(false)}
                    className="p-1.5 text-neutral-500 dark:text-slate-300"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <nav className="space-y-1">
                  {visibleNavItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeMenu === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => navigate(item.id)}
                        className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-full text-left cursor-pointer ${
                          isActive
                            ? 'bg-[#1A1D21] text-white dark:bg-[#EE5D2B]'
                            : 'text-neutral-600 dark:text-slate-300 hover:bg-neutral-100 dark:hover:bg-white/5'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>
              <div className="space-y-2 pt-4 border-t border-neutral-200 dark:border-white/10">
                <button
                  type="button"
                  data-sound="none"
                  onClick={handleToggleSound}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold bg-[#F2F3F5] dark:bg-white/10 rounded-full cursor-pointer"
                >
                  {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  {soundOn ? 'Suara Aktif' : 'Suara Bisu'}
                </button>
                <button
                  type="button"
                  onClick={() => setDarkMode((v) => !v)}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold bg-[#F2F3F5] dark:bg-white/10 rounded-full cursor-pointer"
                >
                  {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                  {darkMode ? 'Mode Terang' : 'Mode Gelap'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-3 text-xs font-semibold text-white bg-red-600 rounded-full cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  Keluar
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Workspace Row: Slim Left Icon Rail + Main Content */}
        <div className="flex-1 flex gap-4 sm:gap-5 items-start min-w-0">
          {/* Slim Left Icon Rail (Desktop) */}
          <aside className="no-print hidden lg:flex flex-col items-center gap-4 sticky top-[76px] shrink-0 w-[56px]">
            {/* Light/Dark Theme Capsule */}
            <div className="bg-white dark:bg-[#151A21] border border-neutral-200/80 dark:border-white/10 rounded-full p-1.5 flex flex-col gap-1 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
              <button
                type="button"
                onClick={() => setDarkMode(false)}
                title="Mode Terang"
                aria-label="Mode Terang"
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  !darkMode
                    ? 'bg-[#F2F3F5] text-[#1A1D21]'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Sun className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setDarkMode(true)}
                title="Mode Gelap"
                aria-label="Mode Gelap"
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  darkMode
                    ? 'bg-white/15 text-white'
                    : 'text-neutral-400 hover:text-[#1A1D21]'
                }`}
              >
                <Moon className="w-4 h-4" />
              </button>
              <button
                type="button"
                data-sound="none"
                onClick={handleToggleSound}
                title={soundOn ? 'Matikan Suara Aksi' : 'Aktifkan Suara Aksi'}
                aria-label={soundOn ? 'Matikan Suara Aksi' : 'Aktifkan Suara Aksi'}
                className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  soundOn
                    ? 'text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-500/15'
                    : 'text-neutral-400 hover:text-[#1A1D21] dark:hover:text-white'
                }`}
              >
                {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>
            </div>

            {/* Menu Icons Capsule */}
            <div className="bg-white dark:bg-[#151A21] border border-neutral-200/80 dark:border-white/10 rounded-full p-1.5 flex flex-col gap-1 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeMenu === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => navigate(item.id)}
                    title={item.label}
                    aria-label={item.label}
                    className={`w-9 h-9 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#1A1D21] text-white dark:bg-[#EE5D2B] shadow-sm'
                        : 'text-neutral-500 dark:text-slate-400 hover:bg-[#F2F3F5] dark:hover:bg-white/10 hover:text-[#1A1D21] dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                );
              })}
            </div>

            {/* Sign Out Capsule */}
            <div className="bg-white dark:bg-[#151A21] border border-neutral-200/80 dark:border-white/10 rounded-full p-1.5 shadow-[0_2px_10px_-4px_rgba(15,23,42,0.06)]">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title="Keluar"
                aria-label="Keluar"
                className="w-9 h-9 rounded-full flex items-center justify-center text-neutral-500 dark:text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </aside>

          {/* Main Content Viewport */}
          <main className="flex-1 min-w-0 pb-8">
            {activeMenu !== 'dashboard' && (
              <div className="no-print mb-4 px-1 flex items-center justify-between gap-3">
                <h1 className="font-display text-xl sm:text-2xl font-bold text-[#1A1D21] dark:text-white truncate">
                  {activeNavMeta?.label}
                </h1>
                <span className="hidden sm:inline text-xs text-neutral-500 dark:text-slate-400 whitespace-nowrap">
                  Semester {settings.activeSemester} · TP {settings.academicYear}
                </span>
              </div>
            )}
            {activeMenu === 'dashboard' && (
            <DashboardView
              settings={displaySettings}
              students={students}
              todayAttendance={todayAttendance}
              holidays={holidays}
              userRole={userRole}
              userDisplayName={firebaseUser.displayName || 'Pengguna'}
              userEmail={firebaseUser.email || ''}
              userPhotoUrl={firebaseUser.photoURL || undefined}
              onChangeSemester={handleChangeSemester}
              onNavigate={navigate}
            />
          )}

          {activeMenu !== 'dashboard' && (
            <div className="sapa-subpage">
              {activeMenu === 'scanner' && (
                <ScannerView
                  settings={displaySettings}
                  students={students}
                  studentContacts={studentContacts}
                  todayAttendance={todayAttendance}
                  holidays={holidays}
                  userRole={userRole}
                />
              )}

          {activeMenu === 'students' && userRole === 'admin' && (
            <StudentsView
              settings={displaySettings}
              students={students}
              studentContacts={studentContacts}
            />
          )}

          {activeMenu === 'qrcards' && (
            <QrCardsView
              settings={displaySettings}
              students={students}
            />
          )}

          {activeMenu === 'discipline' && userRole === 'admin' && (
            <DisciplineView
              monthAttendance={monthAttendance}
              selectedMonth={selectedMonth}
              onChangeMonth={setSelectedMonth}
            />
          )}

          {activeMenu === 'recap' && userRole === 'admin' && (
            <AttendanceRecapView
              students={students}
              monthAttendance={monthAttendance}
              monthOverrides={monthOverrides}
              holidays={holidays}
              selectedMonth={selectedMonth}
              onChangeMonth={setSelectedMonth}
            />
          )}

          {activeMenu === 'walikelas' && userRole === 'admin' && (
            <WaliKelasRecapView
              students={students}
              monthAttendance={monthAttendance}
              monthOverrides={monthOverrides}
              holidays={holidays}
              selectedMonth={selectedMonth}
              onChangeMonth={setSelectedMonth}
            />
          )}

          {activeMenu === 'absent' && userRole === 'admin' && (
            <AbsentView
              settings={settings}
              students={students}
              studentContacts={studentContacts}
              monthAttendance={monthAttendance}
              monthOverrides={monthOverrides}
              holidays={holidays}
            />
          )}

          {activeMenu === 'whatsapp' && userRole === 'admin' && (
            <WhatsAppView
              settings={settings}
              students={students}
              studentContacts={studentContacts}
              todayAttendance={todayAttendance}
              holidays={holidays}
              onSaveSettings={handleSaveSettings}
            />
          )}

          {activeMenu === 'settings' && userRole === 'admin' && (
            <SettingsView
              settings={settings}
              effectiveLogoUrl={displaySettings.schoolLogoUrl}
              hasUploadedLogo={Boolean(uploadedLogoDataUrl)}
              effectiveAdminPhotoUrl={displayUserAvatar}
              hasUploadedAdminPhoto={Boolean(uploadedAdminPhotoDataUrl)}
              holidays={holidays}
              authorizedUsers={authorizedUsers}
              currentUserEmail={firebaseUser.email || ''}
              onSaveSettings={handleSaveSettings}
              onUploadSchoolLogo={handleUploadSchoolLogo}
              onResetSchoolLogo={handleResetSchoolLogo}
              onUploadAdminPhoto={handleUploadAdminPhoto}
              onResetAdminPhoto={handleResetAdminPhoto}
            />
          )}
            </div>
          )}
          </main>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <InteractiveEffects />
      <SapaMajaShell />
    </ErrorBoundary>
  );
}
