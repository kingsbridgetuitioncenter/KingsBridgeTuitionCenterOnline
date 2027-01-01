import React, {useCallback, useEffect, useRef, useState} from 'react';
import {onAuthStateChanged, signInWithPopup, signOut} from 'firebase/auth';
import {
  auth,
  googleProvider,
  sendResetEmail,
  signInWithEmail,
  testConnection,
  isDirectorOwnerEmail,
} from './lib/firebase';
import {
  createEczQuiz,
  deleteEczQuiz,
  ensureUserProfile,
  fetchAllSchools,
  fetchMySchools,
  fetchPortalData,
  fetchPublicCourses,
  fetchPublicTutors,
  logAttendance,
  saveQuizAttempt,
  updateSessionStatus,
} from './lib/firestoreService';
import type {QuizSet} from './lib/eczQuizzes';
import {PREVIEW_RESOURCES, PREVIEW_SESSION, PUBLIC_COURSES_FALLBACK, canLearnerAttendSession} from './lib/catalog';
import {consumeBackPop} from './lib/backStack';
import {
  applySchoolModeDocumentMeta,
  clearStoredSchoolMode,
  readStoredSchoolMode,
  saveStoredSchoolMode,
} from './lib/schoolMode';
import {ErrorBoundary} from './components/ErrorBoundary';
import {PublicView} from './components/PublicView';
import {PortalView} from './components/PortalView';
import {LiveClassroomView} from './components/LiveClassroomView';
import {QuizzesView} from './components/QuizzesView';
import {SchoolReportsView} from './components/SchoolReportsView';
import {SchoolSignInView} from './components/SchoolSignInView';
import {AddSchoolModal} from './components/AddSchoolModal';
import {OfflineBanner} from './components/PWAInstallButton';
import {SignInModal} from './components/SignInModal';
import type {
  AdminInvite,
  Assessment,
  AttendanceRecord,
  ClassSession,
  Course,
  Inquiry,
  Invoice,
  PaymentReceipt,
  PortalTab,
  PublicTutor,
  QuizAttempt,
  ResourceItem,
  SchoolRecord,
  Student,
  TutorInvite,
  UserProfile,
} from './types';

type AppView = 'public' | 'portal' | 'classroom' | 'quizzes' | 'school';

interface KbHistoryState {
  kbView: AppView;
  kbTab?: PortalTab;
  kbQuizOpen?: boolean;
}

interface TimedCacheEntry<T> {
  savedAt: number;
  data: T;
}

interface CachedPortalData {
  courses: Course[];
  sessions: ClassSession[];
  students: Student[];
  attendance: AttendanceRecord[];
  assessments: Assessment[];
  invoices: Invoice[];
  payments: PaymentReceipt[];
  quizAttempts: QuizAttempt[];
  customQuizzes: QuizSet[];
  resources: ResourceItem[];
  inquiries: Inquiry[];
  tutorInvites: TutorInvite[];
  adminInvites: AdminInvite[];
  publicTutors: PublicTutor[];
  schools?: SchoolRecord[];
  myAssignedSubjects: string[];
  myPermissions: string[];
}

const SESSION_CACHE_TTL_MS = 60 * 60 * 1000;
const PROFILE_CACHE_PREFIX = 'kb_profile_v1:';
const PORTAL_CACHE_PREFIX = 'kb_portal_v1:';
const LAST_VIEW_KEY = 'kb_last_view_v1';
const LAST_TAB_KEY = 'kb_last_tab_v1';

const VALID_PORTAL_TABS: ReadonlySet<string> = new Set<PortalTab>([
  'overview',
  'classroom',
  'quizzes',
  'students',
  'schedule',
  'attendance',
  'grades',
  'fees',
  'resources',
  'oversight',
  'inquiries',
  'tutors',
]);

function readTimedCache<T>(key: string, maxAgeMs: number): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TimedCacheEntry<T>>;
    if (!parsed || typeof parsed.savedAt !== 'number' || !('data' in parsed)) return null;
    if (Date.now() - parsed.savedAt > maxAgeMs) {
      window.localStorage.removeItem(key);
      return null;
    }
    return parsed.data as T;
  } catch {
    return null;
  }
}

function writeTimedCache<T>(key: string, data: T): void {
  try {
    const entry: TimedCacheEntry<T> = {savedAt: Date.now(), data};
    window.localStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

function clearUidCaches(uid: string | null): void {
  if (!uid) return;
  try {
    window.localStorage.removeItem(`${PROFILE_CACHE_PREFIX}${uid}`);
    window.localStorage.removeItem(`${PORTAL_CACHE_PREFIX}${uid}`);
  } catch {
    // Ignore storage errors.
  }
}

function isSchoolOnlyUrl(): boolean {
  try {
    const reqView = new URLSearchParams(window.location.search).get('view');
    return reqView === 'school' || reqView === 'reports';
  } catch {
    return false;
  }
}

function readSchoolNameHint(): string {
  try {
    const fromUrl = (new URLSearchParams(window.location.search).get('name') || '').trim().slice(0, 120);
    if (fromUrl) return fromUrl;
    return readStoredSchoolMode()?.schoolName || '';
  } catch {
    return '';
  }
}

function readInitialView(): AppView {
  try {
    const params = new URLSearchParams(window.location.search);
    const reqView = params.get('view');
    const rawRoom = (params.get('room') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (reqView === 'live' && rawRoom) return 'classroom';
    if (reqView === 'quizzes') return 'quizzes';
    if (reqView === 'school' || reqView === 'reports') return 'school';
    if (reqView === 'portal') return 'portal';
    const saved = window.sessionStorage.getItem(LAST_VIEW_KEY);
    if (saved === 'portal' || saved === 'quizzes' || saved === 'school') return saved;
    if (readStoredSchoolMode()?.active) return 'school';
  } catch {
    // Ignore storage/URL parsing errors.
  }
  return 'public';
}

function readInitialPortalTab(): PortalTab {
  try {
    const saved = window.sessionStorage.getItem(LAST_TAB_KEY);
    if (saved && VALID_PORTAL_TABS.has(saved)) return saved as PortalTab;
  } catch {
    // Ignore storage errors.
  }
  return 'overview';
}

function writeSessionView(nextView: AppView, nextTab?: PortalTab): void {
  try {
    if (nextView !== 'classroom') {
      window.sessionStorage.setItem(LAST_VIEW_KEY, nextView);
    }
    if (nextTab) {
      window.sessionStorage.setItem(LAST_TAB_KEY, nextTab);
    }
  } catch {
    // Ignore storage errors.
  }
}

function clearSessionView(): void {
  try {
    window.sessionStorage.removeItem(LAST_VIEW_KEY);
    window.sessionStorage.removeItem(LAST_TAB_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export default function App() {
  const [view, setView] = useState<AppView>(() => readInitialView());
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [profileLoading, setProfileLoading] = useState<boolean>(() => readInitialView() === 'portal');
  const [authError, setAuthError] = useState('');
  const [showSignInModal, setShowSignInModal] = useState(false);

  const [publicCourses, setPublicCourses] = useState<Course[]>(PUBLIC_COURSES_FALLBACK);
  const [courses, setCourses] = useState<Course[]>([]);
  const [sessions, setSessions] = useState<ClassSession[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [assessments, setAssessments] = useState<Assessment[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<PaymentReceipt[]>([]);
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([]);
  const [customQuizzes, setCustomQuizzes] = useState<QuizSet[]>([]);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [tutorInvites, setTutorInvites] = useState<TutorInvite[]>([]);
  const [adminInvites, setAdminInvites] = useState<AdminInvite[]>([]);
  const [publicTutors, setPublicTutors] = useState<PublicTutor[]>([]);
  const [schools, setSchools] = useState<SchoolRecord[]>([]);
  const [activeSchool, setActiveSchool] = useState<SchoolRecord | null>(null);
  const [showAddSchoolModal, setShowAddSchoolModal] = useState(false);
  const [myAssignedSubjects, setMyAssignedSubjects] = useState<string[]>([]);
  const [myPermissions, setMyPermissions] = useState<string[]>([]);
  const [activeSession, setActiveSession] = useState<ClassSession>(PREVIEW_SESSION);
  const [classroomStageMode, setClassroomStageMode] = useState<'whiteboard' | 'video'>('whiteboard');
  const [portalTab, setPortalTab] = useState<PortalTab>(() => readInitialPortalTab());
  const pendingLiveLinkRef = useRef<{roomId: string; subject: string; title: string} | null>(null);
  const schoolLinkModeRef = useRef<boolean>(isSchoolOnlyUrl() || Boolean(readStoredSchoolMode()?.active));
  const schoolNameHint = readSchoolNameHint();
  const historyDepthRef = useRef(0);
  const profileRef = useRef<UserProfile | null>(null);
  profileRef.current = profile;
  const activeSchoolRef = useRef<SchoolRecord | null>(null);
  activeSchoolRef.current = activeSchool;
  const isAdminRef = useRef(false);
  const lastAuthUidRef = useRef<string | null>(null);
  const forceFreshProfileRef = useRef(false);
  const publicTutorsLenRef = useRef(0);
  publicTutorsLenRef.current = publicTutors.length;

  const navigateView = useCallback(
    (nextView: AppView, opts?: {replace?: boolean; tab?: PortalTab}) => {
      setView(nextView);
      const nextTab = opts?.tab || portalTab;
      if (opts?.tab) {
        setPortalTab(opts.tab);
      }
      writeSessionView(nextView, nextView === 'portal' ? nextTab : undefined);
      const nextState: KbHistoryState = {
        kbView: nextView,
        ...(nextView === 'portal' ? {kbTab: nextTab} : {}),
      };
      if (opts?.replace) {
        window.history.replaceState(nextState, '', window.location.pathname + window.location.search);
      } else {
        historyDepthRef.current += 1;
        window.history.pushState(nextState, '', window.location.pathname + window.location.search);
      }
    },
    [portalTab],
  );

  const handlePortalTabChange = useCallback((nextTab: PortalTab) => {
    setPortalTab(nextTab);
    writeSessionView('portal', nextTab);
    historyDepthRef.current += 1;
    const nextState: KbHistoryState = {kbView: 'portal', kbTab: nextTab};
    window.history.pushState(nextState, '', window.location.pathname + window.location.search);
  }, []);

  const handleBackNavigation = useCallback(
    (fallbackView?: AppView) => {
      if (schoolLinkModeRef.current && !isAdminRef.current) {
        writeSessionView('school');
        setView('school');
        window.history.replaceState(
          {kbView: 'school'} satisfies KbHistoryState,
          '',
          `${window.location.pathname}?view=school`,
        );
        return;
      }
      if (historyDepthRef.current > 0) {
        window.history.back();
        return;
      }
      const target: AppView = fallbackView || (profileRef.current ? 'portal' : 'public');
      if (target === 'portal') {
        setPortalTab('overview');
        writeSessionView('portal', 'overview');
      } else {
        writeSessionView(target);
      }
      setView(target);
      window.history.replaceState(
        {kbView: target, ...(target === 'portal' ? {kbTab: 'overview' as PortalTab} : {})} satisfies KbHistoryState,
        '',
        window.location.pathname,
      );
    },
    [],
  );

  useEffect(() => {
    const initialView = readInitialView();
    const initialTab = readInitialPortalTab();
    const currentState = (window.history.state || {}) as Partial<KbHistoryState>;
    if (!currentState.kbView) {
      window.history.replaceState(
        {kbView: initialView, ...(initialView === 'portal' ? {kbTab: initialTab} : {})} satisfies KbHistoryState,
        '',
        window.location.href,
      );
    }

    const onPopState = (event: PopStateEvent) => {
      if (consumeBackPop(event.state)) return;
      const state = (event.state || {}) as Partial<KbHistoryState>;
      historyDepthRef.current = Math.max(0, historyDepthRef.current - 1);
      pendingLiveLinkRef.current = null;

      // Keep standalone school visitors and school accounts inside the school view on Back.
      if (schoolLinkModeRef.current && !isAdminRef.current) {
        writeSessionView('school');
        setView('school');
        try {
          const url = new URL(window.location.href);
          url.searchParams.set('view', 'school');
          window.history.pushState(
            {kbView: 'school', kbSchoolGuard: true},
            '',
            url.pathname + url.search,
          );
        } catch {
          // Ignore history API errors.
        }
        return;
      }

      const targetView: AppView = state.kbView || 'public';
      if (targetView === 'school' && !profileRef.current) {
        writeSessionView('school');
        setView('school');
        return;
      }
      if (targetView === 'portal' && !profileRef.current) {
        writeSessionView('public');
        setView('public');
        return;
      }
      if (targetView === 'portal' && state.kbTab) {
        setPortalTab(state.kbTab);
        writeSessionView('portal', state.kbTab);
      } else {
        writeSessionView(targetView);
      }
      setView(targetView);
    };

    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const currentSchoolName = activeSchool?.name || schoolNameHint;
    applySchoolModeDocumentMeta(view === 'school', currentSchoolName);
  }, [view, activeSchool?.name, schoolNameHint]);

  useEffect(() => {
    void testConnection();
    void fetchPublicCourses().then((remote) => {
      if (remote.length > 0) setPublicCourses(remote);
    });
    void fetchPublicTutors().then((remote) => {
      setPublicTutors(remote);
    });
    const params = new URLSearchParams(window.location.search);
    const requestedView = params.get('view');
    const rawRoom = (params.get('room') || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (requestedView === 'live' && rawRoom) {
      const subject = (params.get('subject') || 'Live Class').slice(0, 60);
      const title = (params.get('title') || `${subject} Live Class`).slice(0, 120);
      pendingLiveLinkRef.current = {roomId: rawRoom, subject, title};
      setActiveSession({
        id: `instant-${rawRoom}`,
        courseId: 'live-shared',
        courseTitle: title,
        subject,
        tutorName: 'KingsBridge Tutor',
        dateLabel: 'Live Now',
        startTime: 'Now',
        endTime: 'Live',
        mode: 'Online Live',
        roomId: rawRoom,
        meetingProvider: 'Jitsi Built-In',
        meetingUrl: '',
        status: 'Live',
        visibility: 'enrolled',
      });
      setClassroomStageMode('video');
      setView('classroom');
    } else if (requestedView === 'quizzes') {
      setView('quizzes');
    } else if (requestedView === 'portal') {
      setView('portal');
    }
  }, []);

  const isAdmin = Boolean(
    profile &&
      (profile.role === 'admin' ||
        (auth.currentUser?.emailVerified && isDirectorOwnerEmail(profile.email))),
  );
  isAdminRef.current = isAdmin;

  const isStaff = Boolean(isAdmin || profile?.role === 'tutor');

  useEffect(() => {
    if (view !== 'school' || isAdmin) return;
    if (!isSchoolOnlyUrl() && !readStoredSchoolMode()?.active) return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('view') !== 'school' && url.searchParams.get('view') !== 'reports') {
        url.searchParams.set('view', 'school');
        const name = activeSchoolRef.current?.name || schoolNameHint;
        if (name) url.searchParams.set('name', name);
        window.history.replaceState(
          {kbView: 'school'} satisfies KbHistoryState,
          '',
          url.pathname + url.search,
        );
      }
      const curState = (window.history.state || {}) as Record<string, unknown>;
      if (curState.kbView !== 'school' || curState.kbOverlayId) return;
      // Add one sentinel school entry so a Back press stays on the school portal
      // instead of revealing an earlier KingsBridge history entry.
      if (!curState.kbSchoolGuard) {
        window.history.pushState(
          {kbView: 'school', kbSchoolGuard: true},
          '',
          url.pathname + url.search,
        );
      }
    } catch {
      // Ignore history API errors inside restricted iframes.
    }
  }, [view, isAdmin, schoolNameHint]);

  const applyPortalData = useCallback(
    (data: CachedPortalData, adminFlag: boolean, staffFlag: boolean) => {
      setCourses(data.courses);
      if (data.courses.length > 0) setPublicCourses(data.courses);
      setSessions(data.sessions);
      setStudents(data.students);
      setAttendance(data.attendance);
      setAssessments(data.assessments);
      setInvoices(data.invoices);
      setPayments(data.payments);
      setQuizAttempts(data.quizAttempts);
      setCustomQuizzes(data.customQuizzes || []);
      setResources(data.resources);
      setInquiries(data.inquiries);
      setTutorInvites(data.tutorInvites);
      setAdminInvites(data.adminInvites);
      setMyAssignedSubjects(data.myAssignedSubjects || []);
      setMyPermissions(data.myPermissions || []);
      const schoolList = data.schools || [];
      setSchools(schoolList);
      if (adminFlag) {
        setPublicTutors(data.publicTutors);
      } else if (publicTutorsLenRef.current === 0) {
        void fetchPublicTutors().then(setPublicTutors);
      }

      // Route dedicated school accounts directly to ONLY their Report Cards page.
      if (!staffFlag && schoolList.length > 0 && !pendingLiveLinkRef.current) {
        const currentSchool = activeSchoolRef.current;
        const picked =
          currentSchool && schoolList.some((s) => s.id === currentSchool.id)
            ? schoolList.find((s) => s.id === currentSchool.id) || schoolList[0]
            : schoolList[0];
        schoolLinkModeRef.current = true;
        saveStoredSchoolMode(picked.name);
        setActiveSchool(picked);
        navigateView('school', {replace: true});
        return;
      }

      // Clear stale school mode if a KingsBridge staff/admin or non-school account opens the main site directly.
      if ((staffFlag || schoolList.length === 0) && !isSchoolOnlyUrl() && schoolLinkModeRef.current) {
        schoolLinkModeRef.current = false;
        clearStoredSchoolMode();
        if (!pendingLiveLinkRef.current) {
          navigateView('portal', {replace: true});
          return;
        }
      }

      // If someone opened the standalone ?view=school link directly, stay on the school view.
      if (schoolLinkModeRef.current && !pendingLiveLinkRef.current) {
        if (schoolList.length === 1) {
          setActiveSchool(schoolList[0]);
        }
        navigateView('school', {replace: true});
        return;
      }

      // If user arrived via a shared ?view=live&room=... link, open that exact room directly after sign-in
      const pending = pendingLiveLinkRef.current;
      if (pending) {
        pendingLiveLinkRef.current = null;
        const matched = data.sessions.find((s) => s.roomId === pending.roomId);
        const targetSession: ClassSession = matched || {
          id: `instant-${pending.roomId}`,
          courseId: 'live-shared',
          courseTitle: pending.title,
          subject: pending.subject,
          tutorName: 'KingsBridge Tutor',
          dateLabel: 'Live Now',
          startTime: 'Now',
          endTime: 'Live',
          mode: 'Online Live',
          roomId: pending.roomId,
          meetingProvider: 'Jitsi Built-In',
          meetingUrl: '',
          status: 'Live',
          visibility: 'enrolled',
        };
        if (staffFlag || canLearnerAttendSession(targetSession, data.students, staffFlag)) {
          setAuthError('');
          setActiveSession(targetSession);
          setClassroomStageMode('video');
          navigateView('classroom', {replace: true});
        } else {
          setAuthError(
            `Access locked: You have not paid for ${targetSession.subject} (${targetSession.courseTitle}). Go to Fees & MoMo to pay K100/month and unlock this subject.`,
          );
          navigateView('portal', {replace: true, tab: 'fees'});
        }
      }
    },
    [navigateView],
  );

  const loadPortal = useCallback(
    async (userProfile: UserProfile, opts?: {forceRefresh?: boolean}) => {
      const adminFlag =
        userProfile.role === 'admin' ||
        (Boolean(auth.currentUser?.emailVerified) && isDirectorOwnerEmail(userProfile.email));
      const staffFlag = adminFlag || userProfile.role === 'tutor';
      const cacheKey = `${PORTAL_CACHE_PREFIX}${userProfile.uid}`;

      if (!opts?.forceRefresh) {
        const cached = readTimedCache<CachedPortalData>(cacheKey, SESSION_CACHE_TTL_MS);
        if (cached) {
          applyPortalData(cached, adminFlag, staffFlag);
          return;
        }
      }

      setPortalLoading(true);
      try {
        const [data, loadedSchools] = await Promise.all([
          fetchPortalData(userProfile.uid, adminFlag, staffFlag, userProfile.email),
          adminFlag
            ? fetchAllSchools()
            : !staffFlag
              ? fetchMySchools(userProfile.uid, userProfile.email)
              : Promise.resolve([]),
        ]);
        const normalized: CachedPortalData = {
          courses: data.courses,
          sessions: data.sessions,
          students: data.students,
          attendance: data.attendance,
          assessments: data.assessments,
          invoices: data.invoices,
          payments: data.payments,
          quizAttempts: data.quizAttempts,
          customQuizzes: data.customQuizzes || [],
          resources: data.resources,
          inquiries: data.inquiries,
          tutorInvites: data.tutorInvites,
          adminInvites: data.adminInvites,
          publicTutors: data.publicTutors,
          schools: loadedSchools,
          myAssignedSubjects: data.myAssignedSubjects || [],
          myPermissions: data.myPermissions || [],
        };
        writeTimedCache(cacheKey, normalized);
        applyPortalData(normalized, adminFlag, staffFlag);
      } catch (err) {
        console.error('Portal load error:', err);
      } finally {
        setPortalLoading(false);
      }
    },
    [applyPortalData],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser) {
        lastAuthUidRef.current = fbUser.uid;
        const isExplicitSignIn = forceFreshProfileRef.current;
        forceFreshProfileRef.current = false;
        const profileCacheKey = `${PROFILE_CACHE_PREFIX}${fbUser.uid}`;

        if (!isExplicitSignIn) {
          const cachedProfile = readTimedCache<UserProfile>(profileCacheKey, SESSION_CACHE_TTL_MS);
          if (cachedProfile) {
            setAuthError('');
            setProfile(cachedProfile);
            setProfileLoading(false);
            await loadPortal(cachedProfile);
            setAuthReady(true);
            return;
          }
        }

        setProfileLoading(true);
        try {
          const userProf = await ensureUserProfile({
            uid: fbUser.uid,
            displayName: fbUser.displayName,
            email: fbUser.email,
            emailVerified: fbUser.emailVerified,
          });
          writeTimedCache(profileCacheKey, userProf);
          setAuthError('');
          setProfile(userProf);
          setProfileLoading(false);
          await loadPortal(userProf, {forceRefresh: isExplicitSignIn});
        } catch (err) {
          console.error('Profile setup error:', err);
          setProfileLoading(false);
          const raw = err instanceof Error ? err.message : String(err || '');
          const lower = raw.toLowerCase();
          if (lower.includes('quota') || lower.includes('resource-exhausted') || lower.includes('resource_exhausted')) {
            setAuthError(
              'Sign-in succeeded, but the database daily free read quota has been reached. Access will resume after the daily reset (midnight Pacific Time / 10:00 AM CAT) or after upgrading the database plan.',
            );
          } else if (lower.includes('permission') || lower.includes('insufficient')) {
            setAuthError(
              'Sign-in succeeded, but your portal profile could not be loaded due to a database permission error. Please contact the administrator.',
            );
          } else if (lower.includes('offline') || lower.includes('network')) {
            setAuthError(
              'Sign-in succeeded, but we could not reach the database. Please check your internet connection and try again.',
            );
          } else {
            setAuthError(
              'Sign-in succeeded, but your portal profile could not be loaded right now. Please try again in a moment.',
            );
          }
        }
      } else {
        if (lastAuthUidRef.current) {
          clearUidCaches(lastAuthUidRef.current);
          lastAuthUidRef.current = null;
        }
        clearSessionView();
        forceFreshProfileRef.current = false;
        setProfileLoading(false);
        setProfile(null);
        setCourses([]);
        setSessions([]);
        setStudents([]);
        setAttendance([]);
        setAssessments([]);
        setInvoices([]);
        setPayments([]);
        setQuizAttempts([]);
        setCustomQuizzes([]);
        setResources([]);
        setInquiries([]);
        setTutorInvites([]);
        setAdminInvites([]);
        setMyAssignedSubjects([]);
        setMyPermissions([]);
        setSchools([]);
        setActiveSchool(null);
        setView((prev) => {
          if (schoolLinkModeRef.current) return 'school';
          return prev === 'portal' || prev === 'school' ? 'public' : prev;
        });
      }
      setAuthReady(true);
    });
    return unsub;
  }, [loadPortal]);

  const handleOpenSignIn = () => {
    setAuthError('');
    setShowSignInModal(true);
  };

  const handleGoogleSignIn = async () => {
    setAuthError('');
    forceFreshProfileRef.current = true;
    try {
      await signInWithPopup(auth, googleProvider);
      if (!pendingLiveLinkRef.current && !schoolLinkModeRef.current) {
        navigateView('portal', {tab: 'overview'});
      }
    } catch (err) {
      forceFreshProfileRef.current = false;
      throw err;
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setAuthError('');
    forceFreshProfileRef.current = true;
    try {
      await signInWithEmail(email, password);
      if (!pendingLiveLinkRef.current && !schoolLinkModeRef.current) {
        navigateView('portal', {tab: 'overview'});
      }
    } catch (err) {
      forceFreshProfileRef.current = false;
      throw err;
    }
  };

  const handleResetPassword = async (email: string) => {
    await sendResetEmail(email);
  };

  const handleSignOut = async () => {
    const uid = lastAuthUidRef.current || auth.currentUser?.uid || null;
    const isRealSchoolUser = Boolean(!isAdmin && !isStaff && activeSchool);
    const stayOnSchoolPage = isRealSchoolUser || (isSchoolOnlyUrl() && !isAdmin);
    const rememberedName = activeSchool?.name || schoolNameHint;
    clearUidCaches(uid);
    clearSessionView();
    forceFreshProfileRef.current = false;
    await signOut(auth);
    historyDepthRef.current = 0;
    setActiveSchool(null);
    setSchools([]);
    setPortalTab('overview');
    if (stayOnSchoolPage) {
      if (isRealSchoolUser) {
        saveStoredSchoolMode(rememberedName || undefined);
      }
      setView('school');
      const query = rememberedName
        ? `?view=school&name=${encodeURIComponent(rememberedName)}`
        : '?view=school';
      window.history.replaceState(
        {kbView: 'school'} satisfies KbHistoryState,
        '',
        `${window.location.pathname}${query}`,
      );
      return;
    }
    schoolLinkModeRef.current = false;
    clearStoredSchoolMode();
    navigateView('public', {replace: true});
  };

  const handleOpenClassroom = (sess: ClassSession, stageMode: 'whiteboard' | 'video' = 'whiteboard') => {
    if (profile && !isStaff && !canLearnerAttendSession(sess, students, isStaff)) {
      setAuthError(
        `Access locked: You have not paid for ${sess.subject} (${sess.courseTitle}). Go to Fees & MoMo to pay K100/month and unlock this subject.`,
      );
      navigateView('portal', {tab: 'fees'});
      return;
    }
    setAuthError('');
    setActiveSession(sess);
    setClassroomStageMode(stageMode);
    navigateView('classroom');
  };

  const handleClassroomAttendance = async () => {
    if (!profile) return;
    if (!isStaff && !canLearnerAttendSession(activeSession, students, isStaff)) {
      return;
    }
    await logAttendance({
      sessionId: activeSession.id,
      courseTitle: activeSession.courseTitle,
      studentId: students[0]?.id || profile.uid,
      studentName: students[0]?.fullName || profile.displayName,
      parentUid: profile.uid,
      dateLabel: activeSession.dateLabel || new Date().toLocaleDateString('en-ZM'),
      status: 'Present',
      joinedVia: 'Online Classroom',
    });
    await loadPortal(profile, {forceRefresh: true});
  };

  const handleSetActiveSessionStatus = async (nextStatus: 'Live' | 'Completed') => {
    const targetId = activeSession.id;
    setActiveSession((prev) => ({...prev, status: nextStatus}));
    setSessions((prev) => prev.map((s) => (s.id === targetId ? {...s, status: nextStatus} : s)));
    if (profile && isStaff && targetId && !targetId.startsWith('instant-') && targetId !== 'preview-session') {
      try {
        await updateSessionStatus(targetId, nextStatus);
        void loadPortal(profile, {forceRefresh: true});
      } catch (err) {
        console.error('Could not update session status:', err);
      }
    }
  };

  return (
    <ErrorBoundary>
      {authError && (view === 'public' || (view === 'portal' && !profile && !profileLoading)) && (
        <div className="bg-kb-danger-soft-alt border-b border-[#B42318]/20 text-kb-danger-text text-xs font-medium px-6 py-2.5 text-center">
          {authError}
        </div>
      )}

      {view === 'classroom' ? (
        <LiveClassroomView
          session={activeSession}
          resources={resources.length > 0 ? resources : PREVIEW_RESOURCES}
          userId={profile?.uid || 'guest-visitor'}
          userName={profile?.displayName || 'Guest Learner'}
          userRole={profile ? (profile.position || (isAdmin ? 'Director / Admin' : isStaff ? 'Tutor' : 'Student / Parent')) : 'Visitor'}
          onBack={() => {
            pendingLiveLinkRef.current = null;
            if (window.location.search) {
              window.history.replaceState(
                {kbView: 'classroom'} satisfies KbHistoryState,
                '',
                window.location.pathname,
              );
            }
            handleBackNavigation(profile ? 'portal' : 'public');
          }}
          onSignOut={profile ? handleSignOut : undefined}
          isAuthenticated={Boolean(profile)}
          isStaff={isStaff}
          isAdmin={isAdmin}
          onLogAttendance={profile ? handleClassroomAttendance : undefined}
          onStartLiveClass={isStaff ? () => handleSetActiveSessionStatus('Live') : undefined}
          onEndLiveClass={isStaff ? () => handleSetActiveSessionStatus('Completed') : undefined}
          onSignIn={!profile ? handleOpenSignIn : undefined}
          initialStageMode={classroomStageMode}
        />
      ) : view === 'quizzes' ? (
        <QuizzesView
          standalone
          attempts={quizAttempts}
          customQuizzes={customQuizzes}
          isAuthenticated={Boolean(profile)}
          isStaff={isStaff}
          isAdmin={isAdmin}
          isOwner={Boolean(profile && isDirectorOwnerEmail(profile.email))}
          currentUserId={profile?.uid || ''}
          currentUserName={profile?.displayName || 'Tutor'}
          assignedSubjects={myAssignedSubjects}
          students={students}
          onBack={() => handleBackNavigation(profile ? 'portal' : 'public')}
          onSignOut={profile ? handleSignOut : undefined}
          onSaveAttempt={
            profile
              ? async (data) => {
                  await saveQuizAttempt({
                    studentName: students[0]?.fullName || profile.displayName,
                    ...data,
                  });
                  await loadPortal(profile, {forceRefresh: true});
                }
              : undefined
          }
          onCreateQuiz={
            profile && isStaff
              ? async (input) => {
                  const created = await createEczQuiz(input);
                  const next = [created, ...customQuizzes];
                  const cacheKey = `${PORTAL_CACHE_PREFIX}${profile.uid}`;
                  const cached = readTimedCache<CachedPortalData>(cacheKey, SESSION_CACHE_TTL_MS);
                  if (cached) writeTimedCache(cacheKey, {...cached, customQuizzes: next});
                  setCustomQuizzes(next);
                  return created;
                }
              : undefined
          }
          onDeleteQuiz={
            profile && isStaff
              ? async (quizId) => {
                  await deleteEczQuiz(quizId);
                  const next = customQuizzes.filter((q) => q.id !== quizId);
                  const cacheKey = `${PORTAL_CACHE_PREFIX}${profile.uid}`;
                  const cached = readTimedCache<CachedPortalData>(cacheKey, SESSION_CACHE_TTL_MS);
                  if (cached) writeTimedCache(cacheKey, {...cached, customQuizzes: next});
                  setCustomQuizzes(next);
                }
              : undefined
          }
        />
      ) : view === 'portal' && profileLoading && !profile ? (
        <div className="min-h-screen bg-kb-canvas flex items-center justify-center p-6">
          <div className="text-center space-y-2">
            <div className="w-8 h-8 border-2 border-kb-emerald-border border-t-transparent rounded-full animate-spin mx-auto" />
            <p className="text-sm font-medium text-kb-ink">Opening your KingsBridge portal...</p>
          </div>
        </div>
      ) : view === 'school' && activeSchool && profile ? (
        <SchoolReportsView
          school={activeSchool}
          isAdmin={isAdmin}
          currentUserId={profile.uid}
          onSchoolUpdated={(updated) => {
            setActiveSchool(updated);
            if (!isAdmin) saveStoredSchoolMode(updated.name);
            setSchools((prev) => {
              const next = prev.map((s) => (s.id === updated.id ? updated : s));
              const cacheKey = `${PORTAL_CACHE_PREFIX}${profile.uid}`;
              const cached = readTimedCache<CachedPortalData>(cacheKey, SESSION_CACHE_TTL_MS);
              if (cached) writeTimedCache(cacheKey, {...cached, schools: next});
              return next;
            });
          }}
          onSchoolDeleted={(schoolId) => {
            setSchools((prev) => {
              const next = prev.filter((s) => s.id !== schoolId);
              const cacheKey = `${PORTAL_CACHE_PREFIX}${profile.uid}`;
              const cached = readTimedCache<CachedPortalData>(cacheKey, SESSION_CACHE_TTL_MS);
              if (cached) writeTimedCache(cacheKey, {...cached, schools: next});
              return next;
            });
            setActiveSchool(null);
            clearStoredSchoolMode();
            handleBackNavigation('portal');
          }}
          onBack={
            isAdmin
              ? () => {
                  schoolLinkModeRef.current = false;
                  clearStoredSchoolMode();
                  handleBackNavigation('portal');
                }
              : undefined
          }
          onSignOut={handleSignOut}
        />
      ) : view === 'school' ? (
        <SchoolSignInView
          schoolNameHint={schoolNameHint || undefined}
          loading={Boolean(profile) && (portalLoading || !authReady)}
          signedInEmail={profile?.email}
          errorMessage={authError || undefined}
          availableSchools={schools}
          onSelectSchool={(sch) => setActiveSchool(sch)}
          onGoogleSignIn={handleGoogleSignIn}
          onEmailSignIn={handleEmailSignIn}
          onResetPassword={handleResetPassword}
          onSignOut={profile ? handleSignOut : undefined}
        />
      ) : view === 'portal' && profile ? (
        <PortalView
          profile={profile}
          isAdmin={isAdmin}
          isStaff={isStaff}
          loading={portalLoading || !authReady}
          courses={courses}
          sessions={sessions}
          students={students}
          attendance={attendance}
          assessments={assessments}
          invoices={invoices}
          payments={payments}
          quizAttempts={quizAttempts}
          customQuizzes={customQuizzes}
          resources={resources}
          inquiries={inquiries}
          tutorInvites={tutorInvites}
          adminInvites={adminInvites}
          publicTutors={publicTutors}
          schools={schools}
          onAddSchool={isAdmin ? () => setShowAddSchoolModal(true) : undefined}
          onOpenSchool={
            isAdmin
              ? (sch) => {
                  setActiveSchool(sch);
                  navigateView('school');
                }
              : undefined
          }
          myAssignedSubjects={myAssignedSubjects}
          myPermissions={myPermissions}
          activeTab={portalTab}
          onTabChange={handlePortalTabChange}
          onBack={() => handleBackNavigation('public')}
          onRefresh={() => loadPortal(profile, {forceRefresh: true})}
          onOpenClassroom={handleOpenClassroom}
          onViewPublicSite={() => navigateView('public')}
          onSignOut={handleSignOut}
        />
      ) : (
        <PublicView
          courses={publicCourses}
          publicTutors={publicTutors}
          isSignedIn={Boolean(profile)}
          onEnterPortal={() => navigateView('portal', {tab: portalTab})}
          onOpenDemoClassroom={() => handleOpenClassroom(sessions[0] || PREVIEW_SESSION)}
          onOpenQuizzes={() => navigateView('quizzes')}
          onSignIn={handleOpenSignIn}
          onSignOut={handleSignOut}
        />
      )}
      {showAddSchoolModal && profile && (
        <AddSchoolModal
          isAdmin={isAdmin}
          onSaved={(created) => {
            setShowAddSchoolModal(false);
            setSchools((prev) => {
              const next = [...prev.filter((s) => s.id !== created.id), created].sort((a, b) =>
                a.name.localeCompare(b.name),
              );
              const cacheKey = `${PORTAL_CACHE_PREFIX}${profile.uid}`;
              const cached = readTimedCache<CachedPortalData>(cacheKey, SESSION_CACHE_TTL_MS);
              if (cached) writeTimedCache(cacheKey, {...cached, schools: next});
              return next;
            });
            setActiveSchool(created);
            navigateView('school');
          }}
          onClose={() => setShowAddSchoolModal(false)}
        />
      )}
      {showSignInModal && (
        <SignInModal
          onClose={() => setShowSignInModal(false)}
          onGoogleSignIn={handleGoogleSignIn}
          onEmailSignIn={handleEmailSignIn}
          onResetPassword={handleResetPassword}
        />
      )}
      <OfflineBanner />
    </ErrorBoundary>
  );
}
