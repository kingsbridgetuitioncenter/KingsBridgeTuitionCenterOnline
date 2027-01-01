import React, {useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  BookOpen,
  Calendar,
  CheckCircle2,
  CheckSquare,
  ClipboardCheck,
  Copy,
  CreditCard,
  Download,
  FileText,
  Globe,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageSquare,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  ADMIN_POSITION_PRESETS,
  ASSETS,
  AVAILABLE_SUBJECTS,
  CENTER_CONTACT,
  LEARNER_LEVELS,
  PREVIEW_SESSION,
  STAFF_PERMISSION_OPTIONS,
  TUTOR_POSITION_PRESETS,
  buildWhatsAppUrl,
  canLearnerAttendSession,
  formatCurrency,
  getPermissionLabel,
  getSessionLockReason,
  getStudentPaidSubjects,
  inferSubjectsFromText,
  isStudentExpired,
  isTutorAssignedToSession,
  normalizeSubjectMatches,
  parseSubjectsCsv,
  sanitizeId,
} from '../lib/catalog';
import {ADMIN_EMAIL, DIRECTOR_EMAIL, createLearnerAuthAccount, isDirectorOwnerEmail} from '../lib/firebase';
import {
  createAdminInvite,
  createAssessment,
  createClassSession,
  createCourse,
  createEczQuiz,
  createInvoice,
  createResource,
  createStudent,
  createTutorInvite,
  deleteAdminInvite,
  deleteAssessment,
  deleteClassSession,
  deleteEczQuiz,
  deletePublicTutor,
  deleteResource,
  deleteStudentRecord,
  deleteTutorInvite,
  endAllLiveSessions,
  logAttendance,
  saveQuizAttempt,
  seedSampleCenterData,
  submitMobileMoneyPayment,
  updateAdminInviteRole,
  updateAllCourseFees,
  updateInquiryStatus,
  updateInvoiceStatus,
  updateSessionStatus,
  updateStudentBilling,
  updateStudentFeeStatus,
  updateStudentPaidSubjects,
  updateStudentProfile,
  updateStudentStatus,
  updateTutorPositionAndRoles,
  updateTutorSubjects,
  upsertPublicTutor,
  verifyMobileMoneyPayment,
} from '../lib/firestoreService';
import {
  downloadAttendancePdf,
  downloadGradesPdf,
  downloadInvoicesPdf,
  downloadReceiptsPdf,
  downloadStudentsPdf,
  downloadTimetablePdf,
  type ReportCardRankInfo,
} from '../lib/pdfExport';
import type {QuizSet} from '../lib/eczQuizzes';
import {ClassReportCardsPanel} from './ClassReportCardsPanel';
import {QuizzesView} from './QuizzesView';
import {FeeReceiptModal, ReportCardModal} from './ReportCardModal';
import {PWAInstallButton} from './PWAInstallButton';
import {SetPasswordModal} from './SetPasswordModal';
import {ThemeToggle} from './ThemeToggle';
import {useBackHandler} from '../lib/backStack';
import type {
  AdminInvite,
  Assessment,
  AttendanceRecord,
  AttendanceStatus,
  ClassFormat,
  ClassSession,
  Course,
  FeeStatus,
  Inquiry,
  InquiryStatus,
  Invoice,
  MeetingProvider,
  MobileMoneyNetwork,
  PaymentReceipt,
  PortalTab,
  PublicTutor,
  QuizAttempt,
  ResourceItem,
  ResourceKind,
  SchoolRecord,
  SessionStatus,
  StaffPermissionId,
  Student,
  StudentStatus,
  SubjectCategory,
  TutorInvite,
  UserProfile,
} from '../types';

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(baseDate: string, days: number): string {
  const safeBase = /^\d{4}-\d{2}-\d{2}$/.test(baseDate) ? baseDate : todayIso();
  const dt = new Date(`${safeBase}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function getExpiryInfo(student: Student): {
  state: 'disabled' | 'expired' | 'soon' | 'active' | 'none';
  daysLeft: number | null;
  label: string;
} {
  if (student.status === 'Disabled') {
    return {state: 'disabled', daysLeft: null, label: 'Disabled'};
  }
  const exp = (student.expiryDate || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(exp)) {
    if (student.feeStatus === 'Overdue') {
      return {state: 'expired', daysLeft: null, label: 'Overdue'};
    }
    return {state: 'none', daysLeft: null, label: 'No date set'};
  }
  const now = new Date(`${todayIso()}T00:00:00Z`).getTime();
  const target = new Date(`${exp}T00:00:00Z`).getTime();
  const daysLeft = Math.round((target - now) / 86400000);
  if (daysLeft < 0) {
    return {
      state: 'expired',
      daysLeft,
      label: `Expired ${Math.abs(daysLeft)}d ago`,
    };
  }
  if (daysLeft === 0) {
    return {state: 'soon', daysLeft: 0, label: 'Expires today'};
  }
  if (daysLeft <= 5) {
    return {state: 'soon', daysLeft, label: `Expires in ${daysLeft}d`};
  }
  return {state: 'active', daysLeft, label: `${daysLeft}d left`};
}

interface PortalViewProps {
  profile: UserProfile;
  isAdmin: boolean;
  isStaff: boolean;
  loading: boolean;
  courses: Course[];
  sessions: ClassSession[];
  students: Student[];
  attendance: AttendanceRecord[];
  assessments: Assessment[];
  invoices: Invoice[];
  payments: PaymentReceipt[];
  quizAttempts: QuizAttempt[];
  customQuizzes?: QuizSet[];
  resources: ResourceItem[];
  inquiries: Inquiry[];
  tutorInvites: TutorInvite[];
  adminInvites: AdminInvite[];
  publicTutors: PublicTutor[];
  schools?: SchoolRecord[];
  onAddSchool?: () => void;
  onOpenSchool?: (school: SchoolRecord) => void;
  myAssignedSubjects: string[];
  myPermissions: string[];
  activeTab?: PortalTab;
  onTabChange?: (tab: PortalTab) => void;
  onBack?: () => void;
  onRefresh: () => Promise<void>;
  onOpenClassroom: (session: ClassSession, stageMode?: 'whiteboard' | 'video') => void;
  onViewPublicSite: () => void;
  onSignOut: () => void;
}

export function PortalView({
  profile,
  isAdmin,
  isStaff,
  loading,
  courses,
  sessions,
  students,
  attendance,
  assessments,
  invoices,
  payments,
  quizAttempts,
  customQuizzes = [],
  resources,
  inquiries,
  tutorInvites,
  adminInvites,
  publicTutors,
  schools = [],
  onAddSchool,
  onOpenSchool,
  myAssignedSubjects,
  myPermissions,
  activeTab: controlledTab,
  onTabChange,
  onBack,
  onRefresh,
  onOpenClassroom,
  onViewPublicSite,
  onSignOut,
}: PortalViewProps) {
  const [internalTab, setInternalTab] = useState<PortalTab>('overview');
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = (next: PortalTab) => {
    if (next === activeTab) return;
    if (onTabChange) {
      onTabChange(next);
    } else {
      setInternalTab(next);
    }
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [actionBusy, setActionBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState('');
  const [reportStudent, setReportStudent] = useState<Student | null>(null);
  const [reportRankInfo, setReportRankInfo] = useState<ReportCardRankInfo | undefined>(undefined);
  const [reportGradesOverride, setReportGradesOverride] = useState<Assessment[] | undefined>(undefined);
  const [activeReceipt, setActiveReceipt] = useState<PaymentReceipt | null>(null);

  // Forms state
  const [showStudentForm, setShowStudentForm] = useState(false);
  const [stuName, setStuName] = useState('');
  const [stuGrade, setStuGrade] = useState('Grade 12');
  const [stuParentName, setStuParentName] = useState('');
  const [stuParentEmail, setStuParentEmail] = useState('');
  const [stuCourse, setStuCourse] = useState('ECZ Mathematics (4024) — SC & GCE');
  const [stuFee, setStuFee] = useState('100');
  const [stuPaymentDate, setStuPaymentDate] = useState('');
  const [stuExpiryDate, setStuExpiryDate] = useState('');
  const [stuPaidSubjects, setStuPaidSubjects] = useState<string[]>(['Mathematics']);
  const [stuNotes, setStuNotes] = useState('');
  const [stuCreateLogin, setStuCreateLogin] = useState(false);
  const [stuLoginEmail, setStuLoginEmail] = useState('');
  const [stuLoginPassword, setStuLoginPassword] = useState('');
  const [stuError, setStuError] = useState('');
  const [stuSuccess, setStuSuccess] = useState('');
  const [stuSaving, setStuSaving] = useState(false);
  const [createdLoginInfo, setCreatedLoginInfo] = useState<{
    learnerName: string;
    email: string;
    password: string;
  } | null>(null);

  // Inline student profile, billing date & paid subjects editors
  const [editingStudentId, setEditingStudentId] = useState<string | null>(null);
  const [editStuName, setEditStuName] = useState('');
  const [editStuGrade, setEditStuGrade] = useState('Grade 12');
  const [editStuParentName, setEditStuParentName] = useState('');
  const [editStuParentEmail, setEditStuParentEmail] = useState('');
  const [editStuCourse, setEditStuCourse] = useState('');
  const [editStuFee, setEditStuFee] = useState('100');
  const [editStuFeeStatus, setEditStuFeeStatus] = useState<FeeStatus>('Pending');
  const [editStuStatus, setEditStuStatus] = useState<StudentStatus>('Active');
  const [editStuNotes, setEditStuNotes] = useState('');
  const [editingDatesId, setEditingDatesId] = useState<string | null>(null);
  const [editPayDate, setEditPayDate] = useState('');
  const [editExpDate, setEditExpDate] = useState('');
  const [editingSubjectsId, setEditingSubjectsId] = useState<string | null>(null);
  const [editSubjects, setEditSubjects] = useState<string[]>([]);
  const [editSyncFee, setEditSyncFee] = useState(true);
  const [showTimetableModal, setShowTimetableModal] = useState(false);

  const [showPasswordModal, setShowPasswordModal] = useState(false);

  useBackHandler(showTimetableModal, () => setShowTimetableModal(false));
  useBackHandler(showPasswordModal, () => setShowPasswordModal(false));
  const [confirmDeleteAssessmentId, setConfirmDeleteAssessmentId] = useState<string | null>(null);
  const [showCourseForm, setShowCourseForm] = useState(false);
  const [courseTitle, setCourseTitle] = useState('');
  const [courseSubject, setCourseSubject] = useState<SubjectCategory>('Mathematics');
  const [courseLevel, setCourseLevel] = useState('Grades 10–12 · Forms 1–6 & GCE');
  const [courseFormat, setCourseFormat] = useState<ClassFormat>('Hybrid');
  const [courseTutor, setCourseTutor] = useState(CENTER_CONTACT.founderFullName);
  const [courseSchedule, setCourseSchedule] = useState('Tue & Thu · 16:30–18:00 CAT');
  const [courseFee, setCourseFee] = useState('100');
  const [courseDesc, setCourseDesc] = useState('');

  const [showSessionForm, setShowSessionForm] = useState(false);
  const [sessTitle, setSessTitle] = useState('ECZ Mathematics (4024) — SC & GCE');
  const [sessSubject, setSessSubject] = useState('Mathematics');
  const [sessTutor, setSessTutor] = useState(CENTER_CONTACT.founderFullName);
  const [sessDate, setSessDate] = useState('Friday');
  const [sessStart, setSessStart] = useState('16:30');
  const [sessEnd, setSessEnd] = useState('18:00');
  const [sessMode, setSessMode] = useState<ClassFormat>('Online Live');
  const [sessProvider, setSessProvider] = useState<MeetingProvider>('Jitsi Built-In');
  const [sessUrl, setSessUrl] = useState('');

  // Strict tutor subject isolation: non-admin tutors only access their assigned subjects
  const isRestrictedTutor = isStaff && !isAdmin;
  const allowedLiveSubjects = isRestrictedTutor ? myAssignedSubjects : [...AVAILABLE_SUBJECTS];
  const [liveSubject, setLiveSubject] = useState<string>(allowedLiveSubjects[0] || '');
  const [liveTopic, setLiveTopic] = useState('');
  const [liveProvider, setLiveProvider] = useState<MeetingProvider>('Jitsi Built-In');
  const [liveMeetingUrl, setLiveMeetingUrl] = useState('');
  const [livePublishSession, setLivePublishSession] = useState(true);

  const [showGradeForm, setShowGradeForm] = useState(false);
  const [gradeStudentId, setGradeStudentId] = useState('');
  const [gradeTitle, setGradeTitle] = useState('');
  const [gradeScore, setGradeScore] = useState('78');
  const [gradeMax, setGradeMax] = useState('100');
  const [gradeLabel, setGradeLabel] = useState('1 – Distinction');
  const [gradeFeedback, setGradeFeedback] = useState('');

  const [showInvoiceForm, setShowInvoiceForm] = useState(false);
  const [invStudentId, setInvStudentId] = useState('');
  const [invPeriod, setInvPeriod] = useState('Term 1 — February');
  const [invAmount, setInvAmount] = useState('100');
  const [invDueDate, setInvDueDate] = useState('2027-02-05');

  // Mobile Money Payment Submission
  const [showPayForm, setShowPayForm] = useState(false);
  const [payInvoiceId, setPayInvoiceId] = useState('');
  const [paySubject, setPaySubject] = useState('');
  const [payNetwork, setPayNetwork] = useState<MobileMoneyNetwork>('MTN MoMo');
  const [payPhone, setPayPhone] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payAmount, setPayAmount] = useState('100');
  const [lastPaymentWaUrl, setLastPaymentWaUrl] = useState('');

  const [showResourceForm, setShowResourceForm] = useState(false);
  const [resCourse, setResCourse] = useState('ECZ Mathematics (4024) — SC & GCE');
  const [resTitle, setResTitle] = useState('');
  const [resKind, setResKind] = useState<ResourceKind>('Worksheet');
  const [resUrl, setResUrl] = useState('');
  const [resSummary, setResSummary] = useState('');

  // Tutor invite & public profile form
  const [showTutorForm, setShowTutorForm] = useState(false);
  const [tutorName, setTutorName] = useState('');
  const [tutorEmail, setTutorEmail] = useState('');
  const [tutorSubject, setTutorSubject] = useState('Biology, Chemistry, Physics');
  const [tutorAssignedSubjects, setTutorAssignedSubjects] = useState<string[]>(['Biology', 'Chemistry', 'Physics']);
  const [tutorPhone, setTutorPhone] = useState('');
  const [tutorRoleTitle, setTutorRoleTitle] = useState('Subject Tutor');
  const [tutorCredentials, setTutorCredentials] = useState('');
  const [tutorBio, setTutorBio] = useState('');
  const [tutorPhotoUrl, setTutorPhotoUrl] = useState('');
  const [tutorPublishPublic, setTutorPublishPublic] = useState(true);
  const [tutorCreateLogin, setTutorCreateLogin] = useState(true);
  const [tutorLoginPassword, setTutorLoginPassword] = useState('');
  const [createdTutorLoginInfo, setCreatedTutorLoginInfo] = useState<{
    tutorName: string;
    email: string;
    password: string;
    subjects: string;
  } | null>(null);
  const [tutorPositionPreset, setTutorPositionPreset] = useState('Subject Tutor');
  const [tutorCustomPosition, setTutorCustomPosition] = useState('');
  const [tutorPermissions, setTutorPermissions] = useState<string[]>(
    TUTOR_POSITION_PRESETS[0].defaultPermissions,
  );
  const [editingTutorSubjectsId, setEditingTutorSubjectsId] = useState<string | null>(null);
  const [editTutorSubjects, setEditTutorSubjects] = useState<string[]>([]);
  const [editingTutorRoleId, setEditingTutorRoleId] = useState<string | null>(null);
  const [editTutorPosition, setEditTutorPosition] = useState('');
  const [editTutorPermissions, setEditTutorPermissions] = useState<string[]>([]);
  const [oversightTutorId, setOversightTutorId] = useState<string | null>(null);

  // Director / Co-Admin invite form
  const [showAdminForm, setShowAdminForm] = useState(false);
  const [adminName, setAdminName] = useState('');
  const [adminEmail, setAdminEmail] = useState('');
  const [adminPhone, setAdminPhone] = useState('');
  const [adminPositionPreset, setAdminPositionPreset] = useState('Director');
  const [adminCustomPosition, setAdminCustomPosition] = useState('');
  const [adminPermissions, setAdminPermissions] = useState<string[]>(
    ADMIN_POSITION_PRESETS[0].defaultPermissions,
  );
  const [adminCreateLogin, setAdminCreateLogin] = useState(true);
  const [adminLoginPassword, setAdminLoginPassword] = useState('');
  const [createdAdminLoginInfo, setCreatedAdminLoginInfo] = useState<{
    fullName: string;
    email: string;
    password: string;
    position: string;
    roles: string;
  } | null>(null);
  const [editingAdminRoleId, setEditingAdminRoleId] = useState<string | null>(null);
  const [editAdminPosition, setEditAdminPosition] = useState('');
  const [editAdminPermissions, setEditAdminPermissions] = useState<string[]>([]);

  // WhatsApp announcement draft
  const [announcementText, setAnnouncementText] = useState(
    'Reminder from KingsBridge Tuition Center (Monze): Classes continue this week (in-center and online). Tuition is K100 per subject per month via MTN MoMo / Airtel Money (+260 979 197 369).',
  );

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 3400);
  };

  const handleManualRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
      notify('Refreshed latest portal data.');
    } catch {
      notify('Could not refresh right now. Check your internet connection.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleReloadApp = async () => {
    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        await reg?.update();
      }
    } catch {
      // Reload anyway
    }
    window.location.reload();
  };

  const isOwner = isDirectorOwnerEmail(profile.email);
  const hasPerm = (perm: StaffPermissionId): boolean => {
    if (isOwner) return true;
    if (isAdmin && myPermissions.length === 0) return true;
    return myPermissions.includes(perm);
  };

  const navItems: Array<{id: PortalTab; label: string; Icon: React.ElementType; visible: boolean}> = [
    {id: 'overview', label: 'Overview', Icon: LayoutDashboard, visible: true},
    {id: 'classroom', label: 'Live Classroom', Icon: Video, visible: true},
    {id: 'quizzes', label: 'ECZ Quizzes', Icon: ClipboardCheck, visible: true},
    {
      id: 'students',
      label: isStaff ? 'Students' : 'My Profile',
      Icon: Users,
      visible:
        !isStaff ||
        !isAdmin ||
        hasPerm('manage_students') ||
        hasPerm('oversight_tutors') ||
        hasPerm('manage_grades') ||
        hasPerm('manage_billing'),
    },
    {id: 'schedule', label: 'Courses & Schedule', Icon: Calendar, visible: true},
    {id: 'attendance', label: 'Attendance', Icon: CheckSquare, visible: true},
    {id: 'grades', label: 'Progress & Grades', Icon: GraduationCap, visible: true},
    {
      id: 'fees',
      label: 'Fees & MoMo',
      Icon: CreditCard,
      visible: !isStaff || hasPerm('manage_billing'),
    },
    {id: 'resources', label: 'Resources', Icon: FileText, visible: true},
    {
      id: 'oversight',
      label: 'Tutor Oversight',
      Icon: BookOpen,
      visible: isStaff && hasPerm('oversight_tutors'),
    },
    {
      id: 'inquiries',
      label: 'Trial Inquiries',
      Icon: Inbox,
      visible: isAdmin && hasPerm('manage_inquiries'),
    },
    {
      id: 'tutors',
      label: 'Directors & Tutors',
      Icon: UserPlus,
      visible: isAdmin && hasPerm('manage_staff'),
    },
  ];

  const visibleNav = navItems.filter((item) => item.visible);

  const isLearnerDisabled =
    !isStaff && students.length > 0 && students.every((s) => s.status === 'Disabled');

  const billingReminders = useMemo(() => {
    if (!isAdmin || !hasPerm('manage_billing')) return [];
    const rank = (state: string) => {
      if (state === 'expired') return 0;
      if (state === 'disabled') return 1;
      if (state === 'soon') return 2;
      return 3;
    };
    return students
      .map((student) => ({student, info: getExpiryInfo(student)}))
      .filter(
        ({student, info}) =>
          info.state === 'expired' ||
          info.state === 'soon' ||
          info.state === 'disabled' ||
          student.feeStatus === 'Overdue',
      )
      .sort((a, b) => rank(a.info.state) - rank(b.info.state));
  }, [isAdmin, isOwner, myPermissions, students]);

  const oversightGroups = useMemo(() => {
    if (!isStaff || !hasPerm('oversight_tutors')) return [];
    if (tutorInvites.length > 0) {
      return tutorInvites.map((t) => {
        const nameKey = t.fullName.trim().toLowerCase();
        const uidKey = (t.linkedUid || '').trim();
        return {
          id: t.id,
          name: t.fullName,
          position: t.position || 'Subject Tutor',
          email: t.email,
          subjects: t.assignedSubjects || parseSubjectsCsv(t.subjectArea),
          sessions: sessions.filter(
            (s) => (uidKey && s.createdByUid === uidKey) || s.tutorName.trim().toLowerCase() === nameKey,
          ),
          resources: resources.filter(
            (r) => (uidKey && r.authorUid === uidKey) || r.authorName.trim().toLowerCase() === nameKey,
          ),
          assessments: assessments.filter((a) => Boolean(uidKey && a.authorUid === uidKey)),
          attendance: attendance.filter((att) => Boolean(uidKey && att.recordedByUid === uidKey)),
        };
      });
    }
    const nameSet = new Set<string>();
    sessions.forEach((s) => s.tutorName.trim() && nameSet.add(s.tutorName.trim()));
    resources.forEach((r) => r.authorName.trim() && nameSet.add(r.authorName.trim()));
    return Array.from(nameSet).map((name) => {
      const key = name.toLowerCase();
      return {
        id: `grp-${key.replace(/[^a-z0-9]/g, '_')}`,
        name,
        position: 'Tutor / Staff',
        email: '',
        subjects: [],
        sessions: sessions.filter((s) => s.tutorName.trim().toLowerCase() === key),
        resources: resources.filter((r) => r.authorName.trim().toLowerCase() === key),
        assessments: [] as Assessment[],
        attendance: [] as AttendanceRecord[],
      };
    });
  }, [isStaff, isAdmin, isOwner, myPermissions, tutorInvites, sessions, resources, assessments, attendance]);

  const visibleCourses = useMemo(() => {
    if (!isRestrictedTutor) return courses;
    if (myAssignedSubjects.length === 0) return [];
    return courses.filter((c) =>
      normalizeSubjectMatches(myAssignedSubjects, {subject: c.subject, courseTitle: c.title}),
    );
  }, [isRestrictedTutor, myAssignedSubjects, courses]);

  const visibleSessions = useMemo(() => {
    if (!isRestrictedTutor) return sessions;
    return sessions.filter((s) => isTutorAssignedToSession(s, myAssignedSubjects, isAdmin));
  }, [isRestrictedTutor, myAssignedSubjects, isAdmin, sessions]);

  const visibleStudents = useMemo(() => {
    if (!isRestrictedTutor) return students;
    if (myAssignedSubjects.length === 0) return [];
    return students.filter(
      (s) =>
        normalizeSubjectMatches(myAssignedSubjects, {courseTitle: s.primaryCourse}) ||
        getStudentPaidSubjects(s).some((ps) =>
          normalizeSubjectMatches(myAssignedSubjects, {subject: ps, courseTitle: ps}),
        ),
    );
  }, [isRestrictedTutor, myAssignedSubjects, students]);

  const visibleAssessments = useMemo(() => {
    if (!isRestrictedTutor) return assessments;
    if (myAssignedSubjects.length === 0) return [];
    return assessments.filter((a) =>
      normalizeSubjectMatches(myAssignedSubjects, {courseTitle: a.courseTitle}),
    );
  }, [isRestrictedTutor, myAssignedSubjects, assessments]);

  const visibleResources = useMemo(() => {
    if (!isRestrictedTutor) return resources;
    if (myAssignedSubjects.length === 0) return [];
    return resources.filter((r) =>
      normalizeSubjectMatches(myAssignedSubjects, {courseTitle: r.courseTitle}),
    );
  }, [isRestrictedTutor, myAssignedSubjects, resources]);

  const visibleAttendance = useMemo(() => {
    if (!isRestrictedTutor) return attendance;
    if (myAssignedSubjects.length === 0) return [];
    return attendance.filter((att) =>
      normalizeSubjectMatches(myAssignedSubjects, {courseTitle: att.courseTitle}),
    );
  }, [isRestrictedTutor, myAssignedSubjects, attendance]);

  const visibleQuizAttempts = useMemo(() => {
    if (!isRestrictedTutor) return quizAttempts;
    if (myAssignedSubjects.length === 0) return [];
    return quizAttempts.filter((att) =>
      normalizeSubjectMatches(myAssignedSubjects, {subject: att.subject, courseTitle: att.quizTitle}),
    );
  }, [isRestrictedTutor, myAssignedSubjects, quizAttempts]);

  const filteredStudents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return visibleStudents;
    return visibleStudents.filter(
      (s) =>
        s.fullName.toLowerCase().includes(q) ||
        s.primaryCourse.toLowerCase().includes(q) ||
        s.parentName.toLowerCase().includes(q),
    );
  }, [visibleStudents, searchQuery]);

  const totalPendingFees = useMemo(
    () => invoices.filter((i) => i.status !== 'Paid').reduce((acc, i) => acc + i.amount, 0),
    [invoices],
  );
  const newInquiryCount = inquiries.filter((i) => i.status === 'New').length;
  const pendingReceiptsCount = payments.filter((p) => p.status === 'Submitted').length;

  const handleSeedData = async () => {
    setActionBusy(true);
    try {
      await seedSampleCenterData();
      await onRefresh();
      notify('Sample KingsBridge Monze courses, learners, and sessions loaded.');
    } catch {
      notify('Could not load sample data.');
    } finally {
      setActionBusy(false);
    }
  };

  const generateTempPassword = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(10);
    crypto.getRandomValues(bytes);
    const pwd = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    setStuLoginPassword(pwd);
  };

  const formatStudentSaveError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err || '');
    const lower = raw.toLowerCase();
    if (lower.includes('already exists') || lower.includes('email-already-in-use')) {
      return 'That email already has a portal login. Uncheck "Also create learner portal login" below to save this student record without creating a duplicate login.';
    }
    if (lower.includes('email/password sign-in') || lower.includes('operation-not-allowed')) {
      return 'Email/Password sign-in is not turned on in Firebase Console yet. Uncheck "Also create learner portal login" to save the student record now.';
    }
    if (lower.includes('timed out')) {
      return 'Saving took too long to reach the database. Check your internet connection and tap Save Learner again.';
    }
    if (lower.includes('permission') || lower.includes('insufficient')) {
      return `Database permission denied for ${profile.email || 'this account'}. Please sign out and sign in with Google using levaskamwajo@gmail.com or moonzelovewell65@gmail.com, then try again.`;
    }
    if (lower.includes('offline') || lower.includes('network')) {
      return 'No internet connection right now. Please reconnect and tap Save Learner again.';
    }
    if (raw.startsWith('{')) {
      try {
        const parsed = JSON.parse(raw) as {error?: string};
        if (parsed.error) return `Could not save learner: ${parsed.error}`;
      } catch {
        // Fallback below
      }
      return 'Could not save learner details. Please check every field and try again.';
    }
    return raw || 'Could not enroll learner.';
  };

  const saveStudentRecord = async (createLogin: boolean) => {
    setStuError('');
    setStuSuccess('');
    const cleanName = stuName.trim();
    const cleanParentName = stuParentName.trim();
    const cleanParentEmail = stuParentEmail.trim().toLowerCase();
    const cleanCourse = stuCourse.trim() || `${stuPaidSubjects[0] || 'General'} Tuition`;

    if (cleanName.length < 2) {
      setStuError('Please enter the learner full name (at least 2 characters).');
      return;
    }
    if (cleanParentName.length < 2) {
      setStuError('Please enter the parent or guardian full name (at least 2 characters).');
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanParentEmail)) {
      setStuError('Please enter a valid parent email address (e.g. parent@gmail.com).');
      return;
    }

    setStuSaving(true);
    try {
      let linkedUid = profile.uid;
      let issuedLogin: {learnerName: string; email: string; password: string} | null = null;

      if (createLogin) {
        const loginEmail = (stuLoginEmail.trim() || cleanParentEmail).toLowerCase();
        if (!stuLoginPassword || stuLoginPassword.length < 8) {
          setStuError('Please enter or generate a password (at least 8 characters).');
          setStuSaving(false);
          return;
        }
        const created = await createLearnerAuthAccount({
          email: loginEmail,
          password: stuLoginPassword,
          displayName: cleanName,
        });
        linkedUid = created.uid;
        issuedLogin = {
          learnerName: cleanName,
          email: created.email,
          password: stuLoginPassword,
        };
      }

      const timeoutPromise = new Promise<never>((_, reject) => {
        window.setTimeout(() => reject(new Error('Request timed out')), 15000);
      });

      await Promise.race([
        createStudent({
          fullName: cleanName,
          gradeLevel: stuGrade,
          parentUid: linkedUid,
          parentName: cleanParentName,
          parentEmail: cleanParentEmail,
          primaryCourse: cleanCourse,
          monthlyFeeDue: Number(stuFee) || 0,
          status: 'Active',
          paymentDate: stuPaymentDate,
          expiryDate: stuExpiryDate,
          paidSubjects: stuPaidSubjects,
          feeStatus: stuPaymentDate || stuPaidSubjects.length > 0 ? 'Paid' : 'Pending',
          notes: stuNotes,
        }),
        timeoutPromise,
      ]);

      setStuName('');
      setStuParentName('');
      setStuParentEmail('');
      setStuPaymentDate('');
      setStuExpiryDate('');
      setStuPaidSubjects(['Mathematics']);
      setStuNotes('');
      setStuLoginEmail('');
      setStuLoginPassword('');
      setStuError('');
      setShowStudentForm(false);
      if (issuedLogin) {
        setCreatedLoginInfo(issuedLogin);
      }
      setStuSuccess(
        issuedLogin
          ? `${cleanName} was enrolled and their portal login was created.`
          : `${cleanName} was saved to the student roster.`,
      );
      notify(
        issuedLogin
          ? 'Learner enrolled and portal login created.'
          : 'Learner enrolled successfully.',
      );
      void onRefresh();
    } catch (err) {
      console.error('Student registration save failed:', err);
      const msg = formatStudentSaveError(err);
      setStuError(msg);
      notify('Could not save learner — see the message inside the form.');
    } finally {
      setStuSaving(false);
    }
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveStudentRecord(stuCreateLogin);
  };

  const handleRenewStudent30Days = async (student: Student) => {
    setActionBusy(true);
    try {
      const today = todayIso();
      const baseExpiry =
        student.expiryDate && student.expiryDate > today ? student.expiryDate : today;
      await updateStudentBilling(student.id, {
        paymentDate: today,
        expiryDate: addDaysIso(baseExpiry, 30),
        feeStatus: 'Paid',
        status: 'Active',
      });
      await onRefresh();
      notify(`${student.fullName} renewed for 30 days and set to Active.`);
    } catch {
      notify('Could not renew learner billing dates.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveStudentDates = async (studentId: string) => {
    setActionBusy(true);
    try {
      await updateStudentBilling(studentId, {
        paymentDate: editPayDate,
        expiryDate: editExpDate,
        feeStatus: editPayDate ? 'Paid' : 'Pending',
      });
      setEditingDatesId(null);
      await onRefresh();
      notify('Payment and expiry dates updated.');
    } catch {
      notify('Could not save billing dates.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleStudentDisabled = async (student: Student) => {
    setActionBusy(true);
    try {
      const nextStatus = student.status === 'Disabled' ? 'Active' : 'Disabled';
      await updateStudentStatus(student.id, nextStatus);
      await onRefresh();
      notify(
        nextStatus === 'Disabled'
          ? `${student.fullName} disabled due to unpaid tuition.`
          : `${student.fullName} re-enabled and granted access.`,
      );
    } catch {
      notify('Could not update learner status.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleOpenEditStudent = (student: Student) => {
    if (editingStudentId === student.id) {
      setEditingStudentId(null);
      return;
    }
    setEditingSubjectsId(null);
    setEditingDatesId(null);
    setEditingStudentId(student.id);
    setEditStuName(student.fullName);
    setEditStuGrade(student.gradeLevel || 'Grade 12');
    setEditStuParentName(student.parentName || '');
    setEditStuParentEmail(student.parentEmail || '');
    setEditStuCourse(student.primaryCourse || '');
    setEditStuFee(String(student.monthlyFeeDue ?? 0));
    setEditStuFeeStatus(student.feeStatus);
    setEditStuStatus(student.status);
    setEditStuNotes(student.notes || '');
  };

  const handleSaveStudentProfile = async (studentId: string) => {
    if (!editStuName.trim()) {
      notify('Learner name cannot be empty.');
      return;
    }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(editStuParentEmail.trim())) {
      notify('Please enter a valid guardian/learner email address.');
      return;
    }
    setActionBusy(true);
    try {
      await updateStudentProfile(studentId, {
        fullName: editStuName,
        gradeLevel: editStuGrade,
        parentName: editStuParentName,
        parentEmail: editStuParentEmail,
        primaryCourse: editStuCourse,
        monthlyFeeDue: Number(editStuFee) || 0,
        feeStatus: editStuFeeStatus,
        status: editStuStatus,
        notes: editStuNotes,
      });
      setEditingStudentId(null);
      await onRefresh();
      notify(`${editStuName.trim()} details updated.`);
    } catch {
      notify('Could not update learner details. Please check fields and try again.');
    } finally {
      setActionBusy(false);
    }
  };

  const generateAdminTempPassword = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(10);
    crypto.getRandomValues(bytes);
    const pwd = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    setAdminLoginPassword(pwd);
  };

  const togglePermissionInList = (list: string[], permId: string): string[] => {
    if (list.includes(permId)) return list.filter((p) => p !== permId);
    return [...list, permId];
  };

  const handleSelectAdminPreset = (presetTitle: string) => {
    setAdminPositionPreset(presetTitle);
    const found = ADMIN_POSITION_PRESETS.find((p) => p.title === presetTitle);
    if (found) {
      setAdminPermissions([...found.defaultPermissions]);
    }
  };

  const handleSelectTutorPreset = (presetTitle: string) => {
    setTutorPositionPreset(presetTitle);
    const found = TUTOR_POSITION_PRESETS.find((p) => p.title === presetTitle);
    if (found) {
      setTutorRoleTitle(found.title);
      setTutorPermissions([...found.defaultPermissions]);
    }
  };

  const handleInviteAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminName.trim() || !adminEmail.trim()) return;
    const finalPosition =
      adminPositionPreset === 'Custom'
        ? adminCustomPosition.trim() || 'Administrator'
        : adminPositionPreset;
    setActionBusy(true);
    try {
      let linkedUid: string | undefined;
      let issuedLogin: {
        fullName: string;
        email: string;
        password: string;
        position: string;
        roles: string;
      } | null = null;

      if (adminCreateLogin) {
        if (!adminLoginPassword || adminLoginPassword.length < 8) {
          notify('Please enter or generate a password (at least 8 characters).');
          setActionBusy(false);
          return;
        }
        const created = await createLearnerAuthAccount({
          email: adminEmail.trim().toLowerCase(),
          password: adminLoginPassword,
          displayName: adminName.trim(),
        });
        linkedUid = created.uid;
        issuedLogin = {
          fullName: adminName.trim(),
          email: created.email,
          password: adminLoginPassword,
          position: finalPosition,
          roles: adminPermissions.map(getPermissionLabel).join(', ') || 'Standard Admin',
        };
      }

      await createAdminInvite({
        fullName: adminName,
        email: adminEmail,
        position: finalPosition,
        permissions: adminPermissions,
        linkedUid,
        phone: adminPhone,
      });
      setAdminName('');
      setAdminEmail('');
      setAdminPhone('');
      setAdminCustomPosition('');
      setAdminLoginPassword('');
      setShowAdminForm(false);
      if (issuedLogin) {
        setCreatedAdminLoginInfo(issuedLogin);
      }
      await onRefresh();
      notify(
        issuedLogin
          ? `${finalPosition} account and password login created.`
          : `${finalPosition} added. They will get access when they sign in with that Google email.`,
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not add leadership account. Please check the email and try again.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveAdminRole = async (inviteId: string) => {
    setActionBusy(true);
    try {
      await updateAdminInviteRole(
        inviteId,
        editAdminPosition.trim() || 'Center Administrator',
        editAdminPermissions,
      );
      setEditingAdminRoleId(null);
      await onRefresh();
      notify('Position and role permissions updated.');
    } catch {
      notify('Could not update position and roles.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveTutorRole = async (inviteId: string) => {
    setActionBusy(true);
    try {
      await updateTutorPositionAndRoles(
        inviteId,
        editTutorPosition.trim() || 'Subject Tutor',
        editTutorPermissions,
      );
      setEditingTutorRoleId(null);
      await onRefresh();
      notify('Tutor position and responsibilities updated.');
    } catch {
      notify('Could not update tutor position and roles.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCreateCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseTitle.trim()) return;
    setActionBusy(true);
    try {
      await createCourse({
        title: courseTitle,
        subject: courseSubject,
        level: courseLevel,
        format: courseFormat,
        tutorName: courseTutor,
        schedule: courseSchedule,
        monthlyFee: Number(courseFee) || 0,
        capacity: 10,
        description: courseDesc,
      });
      setCourseTitle('');
      setCourseDesc('');
      setShowCourseForm(false);
      await onRefresh();
      notify('Program added to catalog.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleStartLiveVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRestrictedTutor && allowedLiveSubjects.length === 0) {
      notify('No subjects are assigned to your tutor account yet. Ask Mr. Lovewell Moonze or Levas Kamwajo to assign your subjects.');
      return;
    }
    const chosenSubject = (
      allowedLiveSubjects.includes(liveSubject) ? liveSubject : allowedLiveSubjects[0] || ''
    ).trim();
    if (!chosenSubject) return;
    const trimmedUrl = liveMeetingUrl.trim();
    if (liveProvider !== 'Jitsi Built-In' && !/^https?:\/\//i.test(trimmedUrl)) {
      notify(`Please paste a valid https:// ${liveProvider} link (or switch to Built-In Video).`);
      return;
    }
    const title = liveTopic.trim() || `${chosenSubject} Live Class`;
    const nowTime = new Date().toTimeString().slice(0, 5);
    const endDate = new Date(Date.now() + 90 * 60000);
    const endTime = endDate.toTimeString().slice(0, 5);
    const roomSlug = sanitizeId(`kb-monze-${chosenSubject}-${Date.now().toString(36).slice(-4)}`);
    const meetingUrl = liveProvider === 'Jitsi Built-In' ? '' : trimmedUrl;

    if (livePublishSession) {
      setActionBusy(true);
      try {
        // Automatically close any older Live session by this tutor for the same subject so duplicates don't pile up
        const myTutorName = (profile.displayName || CENTER_CONTACT.founderFullName).trim().toLowerCase();
        const duplicateLiveIds = sessions
          .filter(
            (s) =>
              s.status === 'Live' &&
              !s.id.startsWith('instant-') &&
              s.id !== PREVIEW_SESSION.id &&
              s.id !== 'preview-session' &&
              s.subject.toLowerCase() === chosenSubject.toLowerCase() &&
              s.tutorName.trim().toLowerCase() === myTutorName,
          )
          .map((s) => s.id);
        if (duplicateLiveIds.length > 0) {
          await endAllLiveSessions(duplicateLiveIds).catch(() => 0);
        }

        const created = await createClassSession({
          courseId: courses.find((c) => c.subject.toLowerCase() === chosenSubject.toLowerCase())?.id || 'live-instant',
          courseTitle: title,
          subject: chosenSubject,
          tutorName: profile.displayName || CENTER_CONTACT.founderFullName,
          dateLabel: 'Live Now',
          startTime: nowTime,
          endTime,
          mode: 'Online Live',
          meetingProvider: liveProvider,
          meetingUrl,
          status: 'Live',
          roomId: roomSlug,
        });
        setLiveTopic('');
        setLiveMeetingUrl('');
        onOpenClassroom(created, 'video');
        void onRefresh();
      } catch {
        notify('Could not publish live session. Opening instant room locally.');
        onOpenClassroom(
          {
            id: `instant-${Date.now()}`,
            courseId: 'live-instant',
            courseTitle: title,
            subject: chosenSubject,
            tutorName: profile.displayName || CENTER_CONTACT.founderFullName,
            dateLabel: 'Live Now',
            startTime: nowTime,
            endTime,
            mode: 'Online Live',
            roomId: roomSlug,
            meetingProvider: liveProvider,
            meetingUrl,
            status: 'Live',
            visibility: 'enrolled',
          },
          'video',
        );
      } finally {
        setActionBusy(false);
      }
      return;
    }

    onOpenClassroom(
      {
        id: `instant-${Date.now()}`,
        courseId: 'live-instant',
        courseTitle: title,
        subject: chosenSubject,
        tutorName: profile.displayName || CENTER_CONTACT.founderFullName,
        dateLabel: 'Instant Room',
        startTime: nowTime,
        endTime,
        mode: 'Online Live',
        roomId: roomSlug,
        meetingProvider: liveProvider,
        meetingUrl,
        status: 'Live',
        visibility: 'enrolled',
      },
      'video',
    );
  };

  const handleCreateSession = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessTitle.trim()) return;
    if (isRestrictedTutor && allowedLiveSubjects.length === 0) {
      notify('No subjects are assigned to your tutor account yet.');
      return;
    }
    const effectiveSubject = allowedLiveSubjects.includes(sessSubject)
      ? sessSubject
      : allowedLiveSubjects[0] || sessSubject;
    setActionBusy(true);
    try {
      await createClassSession({
        courseId: visibleCourses.find((c) => c.title === sessTitle)?.id || 'custom',
        courseTitle: sessTitle,
        subject: effectiveSubject,
        tutorName: sessTutor,
        dateLabel: sessDate,
        startTime: sessStart,
        endTime: sessEnd,
        mode: sessMode,
        meetingProvider: sessProvider,
        meetingUrl: sessUrl,
        status: 'Scheduled',
      });
      setSessUrl('');
      setShowSessionForm(false);
      await onRefresh();
      notify('Class session scheduled.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCreateGrade = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isRestrictedTutor && allowedLiveSubjects.length === 0) {
      notify('No subjects are assigned to your tutor account yet.');
      return;
    }
    const stu = visibleStudents.find((s) => s.id === gradeStudentId) || visibleStudents[0];
    if (!stu || !gradeTitle.trim()) return;
    setActionBusy(true);
    try {
      const courseForGrade = isRestrictedTutor
        ? visibleCourses[0]?.title || allowedLiveSubjects[0] || stu.primaryCourse
        : stu.primaryCourse;
      await createAssessment({
        studentId: stu.id,
        studentName: stu.fullName,
        parentUid: stu.parentUid || profile.uid,
        courseTitle: courseForGrade,
        title: gradeTitle,
        score: Number(gradeScore) || 0,
        maxScore: Number(gradeMax) || 100,
        gradeLabel,
        feedback: gradeFeedback,
      });
      setGradeTitle('');
      setGradeFeedback('');
      setShowGradeForm(false);
      await onRefresh();
      notify('Assessment recorded.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCreateInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    const stu = students.find((s) => s.id === invStudentId) || students[0];
    if (!stu || !invPeriod.trim()) return;
    setActionBusy(true);
    try {
      await createInvoice({
        studentId: stu.id,
        studentName: stu.fullName,
        parentUid: stu.parentUid || profile.uid,
        periodLabel: invPeriod,
        amount: Number(invAmount) || 0,
        dueDate: invDueDate,
        status: 'Pending',
      });
      setShowInvoiceForm(false);
      await onRefresh();
      notify('Invoice issued.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payPhone.trim() || !payRef.trim()) return;
    if (payPhone.trim().length < 6 || payRef.trim().length < 4) {
      notify('Enter a valid sender number (6+ digits) and transaction reference (4+ characters).');
      return;
    }
    const inv =
      payInvoiceId === 'invoice-manual'
        ? undefined
        : invoices.find((i) => i.id === payInvoiceId) || invoices[0];
    const studentName = inv?.studentName || students[0]?.fullName || profile.displayName;
    const basePeriod = inv?.periodLabel || 'Current Term';
    const cleanSubj = paySubject.trim();
    const periodLabel = (
      cleanSubj && !basePeriod.toLowerCase().includes(cleanSubj.toLowerCase())
        ? `${cleanSubj} · ${basePeriod}`
        : basePeriod
    ).slice(0, 60);
    const amount = Number(payAmount) || inv?.amount || 100;

    const waUrl = buildWhatsAppUrl(
      [
        `Hello ${CENTER_CONTACT.founderFullName}, I have submitted a Mobile Money tuition payment for KingsBridge Tuition Center:`,
        `- Learner: ${studentName}`,
        cleanSubj ? `- Subject: ${cleanSubj}` : '',
        `- Period: ${periodLabel}`,
        `- Network: ${payNetwork}`,
        `- Amount: K${amount}`,
        `- Sender Number: ${payPhone.trim()}`,
        `- Reference ID: ${payRef.trim()}`,
      ]
        .filter(Boolean)
        .join('\n'),
    );
    setLastPaymentWaUrl(waUrl);
    const link = document.createElement('a');
    link.href = waUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setActionBusy(true);
    try {
      await submitMobileMoneyPayment({
        invoiceId: inv?.id || 'invoice-manual',
        studentName,
        periodLabel,
        network: payNetwork,
        senderPhone: payPhone,
        reference: payRef,
        amount,
      });
      setPayRef('');
      setPayPhone('');
      setPaySubject('');
      setShowPayForm(false);
      await onRefresh();
      notify('Payment reference saved and opened in WhatsApp for confirmation.');
    } catch {
      notify('Could not save payment reference in the portal, but WhatsApp proof was opened.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCreateResource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resTitle.trim()) return;
    if (isRestrictedTutor && allowedLiveSubjects.length === 0) {
      notify('No subjects are assigned to your tutor account yet.');
      return;
    }
    const effectiveCourse = isRestrictedTutor
      ? resCourse.trim() && normalizeSubjectMatches(myAssignedSubjects, {courseTitle: resCourse})
        ? resCourse.trim()
        : visibleCourses[0]?.title || allowedLiveSubjects[0]
      : resCourse;
    setActionBusy(true);
    try {
      await createResource({
        courseTitle: effectiveCourse,
        title: resTitle,
        kind: resKind,
        url: resUrl,
        summary: resSummary,
        authorName: profile.displayName,
      });
      setResTitle('');
      setResUrl('');
      setResSummary('');
      setShowResourceForm(false);
      await onRefresh();
      notify('Resource published.');
    } finally {
      setActionBusy(false);
    }
  };

  const toggleSubjectInList = (list: string[], subject: string): string[] => {
    const exists = list.some((s) => s.toLowerCase() === subject.toLowerCase());
    if (exists) return list.filter((s) => s.toLowerCase() !== subject.toLowerCase());
    return [...list, subject];
  };

  const handleSaveStudentSubjects = async (studentId: string) => {
    setActionBusy(true);
    try {
      const feeUpdate = editSyncFee ? editSubjects.length * 100 : undefined;
      await updateStudentPaidSubjects(studentId, editSubjects, feeUpdate);
      setEditingSubjectsId(null);
      await onRefresh();
      notify(
        editSubjects.length > 0
          ? `Paid subjects saved (${editSubjects.join(', ')}).`
          : 'Cleared paid subjects. Learner cannot enter live classes until a subject is paid.',
      );
    } catch {
      notify('Could not update paid subjects.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSaveTutorSubjects = async (inviteId: string) => {
    setActionBusy(true);
    try {
      await updateTutorSubjects(inviteId, editTutorSubjects);
      setEditingTutorSubjectsId(null);
      await onRefresh();
      notify('Assigned subjects updated for tutor.');
    } catch {
      notify('Could not update tutor assigned subjects.');
    } finally {
      setActionBusy(false);
    }
  };

  const findStudentForPayment = (p: PaymentReceipt): Student | undefined => {
    const inv =
      p.invoiceId && p.invoiceId !== 'invoice-manual'
        ? invoices.find((i) => i.id === p.invoiceId)
        : undefined;
    if (inv?.studentId) {
      const byInv = students.find((s) => s.id === inv.studentId);
      if (byInv) return byInv;
    }
    const targetName = (p.studentName || '').trim().toLowerCase();
    if (targetName) {
      const byExact = students.find((s) => s.fullName.trim().toLowerCase() === targetName);
      if (byExact) return byExact;
    }
    if (p.parentUid) {
      const byParent = students.find((s) => s.parentUid && s.parentUid === p.parentUid);
      if (byParent) return byParent;
    }
    return undefined;
  };

  const buildStudentUnlockForPayment = (
    p: PaymentReceipt,
    student: Student,
  ): {
    studentId: string;
    paidSubjects: string[];
    paymentDate: string;
    expiryDate: string;
  } => {
    const today = todayIso();
    const existingExp = (student.expiryDate || '').trim();
    const keepExp = /^\d{4}-\d{2}-\d{2}$/.test(existingExp) && existingExp >= today;
    const expiryDate = keepExp ? existingExp : addDaysIso(today, 30);
    const existingSubjects = getStudentPaidSubjects(student);
    const fromPeriod = inferSubjectsFromText(p.periodLabel);
    const mergedSet = new Map<string, string>();
    [...existingSubjects, ...fromPeriod].forEach((subj) => {
      const clean = subj.trim();
      if (clean && !mergedSet.has(clean.toLowerCase())) {
        mergedSet.set(clean.toLowerCase(), clean);
      }
    });
    if (mergedSet.size === 0) {
      const fromCourse = inferSubjectsFromText(student.primaryCourse);
      fromCourse.forEach((subj) => {
        if (!mergedSet.has(subj.toLowerCase())) mergedSet.set(subj.toLowerCase(), subj);
      });
    }
    return {
      studentId: student.id,
      paidSubjects: Array.from(mergedSet.values()),
      paymentDate: keepExp && student.paymentDate ? student.paymentDate : today,
      expiryDate,
    };
  };

  const paymentNeedsAccessSync = (p: PaymentReceipt): {student: Student; missingSubjects: string[]} | null => {
    if (p.status !== 'Verified') return null;
    const student = findStudentForPayment(p);
    if (!student || student.status === 'Disabled') return null;
    const existingPaid = getStudentPaidSubjects(student);
    const periodSubjs = inferSubjectsFromText(p.periodLabel);
    const missingSubjects = periodSubjs.filter(
      (subj) => !existingPaid.some((x) => x.toLowerCase() === subj.toLowerCase()),
    );
    const needsUnlock =
      student.feeStatus !== 'Paid' ||
      isStudentExpired(student) ||
      existingPaid.length === 0 ||
      missingSubjects.length > 0;
    return needsUnlock ? {student, missingSubjects} : null;
  };

  const openPayForSubject = (subject: string) => {
    setPaySubject(subject);
    setPayAmount('100');
    setShowPayForm(true);
    setActiveTab('fees');
    notify(`Submit your MTN MoMo / Airtel Money reference (K100) to unlock ${subject}.`);
  };

  const learnerPaidSubjects = useMemo(() => {
    if (isStaff) return [];
    const unique = new Set<string>();
    students.forEach((s) => {
      if (s.status !== 'Disabled') {
        getStudentPaidSubjects(s).forEach((subj) => unique.add(subj));
      }
    });
    return Array.from(unique);
  }, [isStaff, students]);

  const firstJoinableSession = useMemo(() => {
    if (isRestrictedTutor) return visibleSessions[0] || null;
    if (isStaff) return sessions[0] || null;
    if (isLearnerDisabled) return null;
    return sessions.find((sess) => canLearnerAttendSession(sess, students, isStaff)) || null;
  }, [isRestrictedTutor, isStaff, isLearnerDisabled, visibleSessions, sessions, students]);

  const generateTutorTempPassword = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
    const bytes = new Uint8Array(10);
    crypto.getRandomValues(bytes);
    const pwd = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    setTutorLoginPassword(pwd);
  };

  const getTutorWorkSummary = (tutor: TutorInvite) => {
    const nameKey = tutor.fullName.trim().toLowerCase();
    const uidKey = (tutor.linkedUid || '').trim();
    const tutorSessions = sessions.filter(
      (s) =>
        (uidKey && s.createdByUid === uidKey) ||
        s.tutorName.trim().toLowerCase() === nameKey,
    );
    const tutorResources = resources.filter(
      (r) =>
        (uidKey && r.authorUid === uidKey) ||
        r.authorName.trim().toLowerCase() === nameKey,
    );
    const tutorAssessments = assessments.filter((a) => uidKey && a.authorUid === uidKey);
    const tutorAttendance = attendance.filter((att) => uidKey && att.recordedByUid === uidKey);
    return {
      sessions: tutorSessions,
      resources: tutorResources,
      assessments: tutorAssessments,
      attendance: tutorAttendance,
    };
  };

  const handleInviteTutor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tutorName.trim() || !tutorEmail.trim()) return;
    setActionBusy(true);
    const chosenSubjects =
      tutorAssignedSubjects.length > 0
        ? tutorAssignedSubjects
        : parseSubjectsCsv(tutorSubject);
    const subjectSummary = chosenSubjects.join(', ') || tutorSubject.trim() || 'General Tuition';
    try {
      let linkedUid: string | undefined;
      let issuedLogin: {tutorName: string; email: string; password: string; subjects: string} | null = null;

      if (tutorCreateLogin) {
        if (!tutorLoginPassword || tutorLoginPassword.length < 8) {
          notify('Please enter or generate a tutor password (at least 8 characters).');
          setActionBusy(false);
          return;
        }
        const created = await createLearnerAuthAccount({
          email: tutorEmail.trim().toLowerCase(),
          password: tutorLoginPassword,
          displayName: tutorName.trim(),
        });
        linkedUid = created.uid;
        issuedLogin = {
          tutorName: tutorName.trim(),
          email: created.email,
          password: tutorLoginPassword,
          subjects: subjectSummary,
        };
      }

      const finalTutorPosition =
        tutorPositionPreset === 'Custom'
          ? tutorCustomPosition.trim() || tutorRoleTitle.trim() || 'Subject Tutor'
          : tutorPositionPreset;

      await createTutorInvite({
        fullName: tutorName,
        email: tutorEmail,
        subjectArea: subjectSummary,
        assignedSubjects: chosenSubjects,
        position: finalTutorPosition,
        permissions: tutorPermissions,
        linkedUid,
        phone: tutorPhone,
      });
      if (tutorPublishPublic) {
        const pubId = tutorEmail.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 80);
        await upsertPublicTutor({
          id: pubId,
          fullName: tutorName,
          roleTitle: finalTutorPosition || tutorRoleTitle || 'Subject Tutor',
          credentials: tutorCredentials,
          subjects: subjectSummary,
          bio: tutorBio,
          photoUrl: tutorPhotoUrl,
          isPublic: true,
        });
      }
      setTutorName('');
      setTutorEmail('');
      setTutorPhone('');
      setTutorCredentials('');
      setTutorBio('');
      setTutorPhotoUrl('');
      setTutorLoginPassword('');
      setTutorCustomPosition('');
      setTutorPositionPreset('Subject Tutor');
      setTutorPermissions(TUTOR_POSITION_PRESETS[0].defaultPermissions);
      setTutorAssignedSubjects(['Mathematics']);
      setShowTutorForm(false);
      if (issuedLogin) {
        setCreatedTutorLoginInfo(issuedLogin);
      }
      await onRefresh();
      notify(
        issuedLogin
          ? 'Tutor account, password login, and assigned subjects created.'
          : tutorPublishPublic
            ? 'Tutor login granted, subjects assigned, and published to the website.'
            : 'Tutor login access added with assigned subjects.',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not save tutor record. Please check the email and try again.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleMarkAttendance = async (stu: Student, sess: ClassSession, status: AttendanceStatus) => {
    setActionBusy(true);
    try {
      await logAttendance({
        sessionId: sess.id,
        courseTitle: sess.courseTitle,
        studentId: stu.id,
        studentName: stu.fullName,
        parentUid: stu.parentUid || profile.uid,
        dateLabel: sess.dateLabel,
        status,
        joinedVia: isStaff ? 'Manual Log' : 'Online Classroom',
      });
      await onRefresh();
      notify(`Marked ${stu.fullName} as ${status}.`);
    } finally {
      setActionBusy(false);
    }
  };

  const currentTabLabel = visibleNav.find((n) => n.id === activeTab)?.label || 'Overview';
  const roleLabel = profile.position || (isAdmin ? 'Director / Admin' : isStaff ? 'Tutor' : 'Parent / Student');

  return (
    <div className="min-h-screen bg-kb-canvas flex overflow-x-clip">
      {/* Sidebar */}
      <aside className="hidden md:flex w-64 flex-col bg-kb-surface border-r border-kb-border shrink-0 no-print">
        <div className="h-16 px-6 flex items-center border-b border-kb-border">
          <button
            type="button"
            onClick={onViewPublicSite}
            className="inline-flex items-center gap-2.5 font-serif text-xl font-semibold tracking-tight text-kb-ink cursor-pointer"
          >
            <img
              src={ASSETS.logoMark}
              alt="KingsBridge Tuition Center logo"
              className="w-8 h-8 object-contain shrink-0"
            />
            <span>KingsBridge</span>
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {visibleNav.map(({id, label, Icon}) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-md transition-colors cursor-pointer ${
                activeTab === id
                  ? 'bg-kb-emerald-soft text-kb-emerald-text'
                  : 'text-kb-muted hover:bg-kb-subtle hover:text-kb-ink'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon className="w-4 h-4 shrink-0" />
                {label}
              </span>
              {id === 'overview' && isAdmin && billingReminders.length > 0 && (
                <span className="font-mono text-xs tabular-nums text-kb-danger-text">{billingReminders.length}</span>
              )}
              {id === 'inquiries' && newInquiryCount > 0 && (
                <span className="font-mono text-xs tabular-nums text-kb-emerald-text">{newInquiryCount}</span>
              )}
              {id === 'fees' && isAdmin && pendingReceiptsCount > 0 && (
                <span className="font-mono text-xs tabular-nums text-kb-brass-text">{pendingReceiptsCount}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="p-4 border-t border-kb-border space-y-3">
          <PWAInstallButton compact alwaysShow fullWidth label="Install Mobile App" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-kb-ink truncate">{profile.displayName}</p>
            <p className="text-xs text-kb-muted truncate">
              {roleLabel} · {profile.email}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
            <button
              type="button"
              onClick={onViewPublicSite}
              className="inline-flex items-center gap-1 text-kb-muted hover:text-kb-ink cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              Website
            </button>
            <button
              type="button"
              onClick={() => setShowPasswordModal(true)}
              className="inline-flex items-center gap-1 text-kb-muted hover:text-kb-emerald-text cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              Password
            </button>
            <button
              type="button"
              onClick={() => void handleReloadApp()}
              className="inline-flex items-center gap-1 text-kb-muted hover:text-kb-emerald-text cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Update App
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1 text-kb-muted hover:text-kb-danger-text cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
          <p className="text-[10px] text-kb-muted pt-2 border-t border-kb-border">
            Developed by Star Tech Solutions Ltd
          </p>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0 no-print">
        <header className="sticky top-0 z-30 h-14 sm:h-16 bg-kb-surface border-b border-kb-border px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                if (onBack) {
                  onBack();
                } else if (activeTab !== 'overview') {
                  setActiveTab('overview');
                } else {
                  onViewPublicSite();
                }
              }}
              aria-label="Go back"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-kb-ink bg-kb-canvas border border-kb-border-strong rounded-md hover:bg-kb-emerald-soft hover:border-kb-emerald-border hover:text-kb-emerald-text transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Back</span>
            </button>
            <span className="text-sm text-kb-muted hidden md:inline">KingsBridge Monze /</span>
            <h1 className="font-serif text-base sm:text-lg font-semibold text-kb-ink truncate">{currentTabLabel}</h1>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              disabled={!firstJoinableSession}
              onClick={() => firstJoinableSession && onOpenClassroom(firstJoinableSession)}
              className={`inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                !firstJoinableSession
                  ? 'bg-kb-border text-kb-muted cursor-not-allowed'
                  : 'bg-[#0F4C3A] text-white hover:bg-[#0B3A2C] cursor-pointer'
              }`}
            >
              {firstJoinableSession ? <Video className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">
                {isLearnerDisabled
                  ? 'Classroom Paused'
                  : !firstJoinableSession
                    ? 'No Paid Class'
                    : 'Enter Classroom'}
              </span>
              <span className="sm:hidden">
                {isLearnerDisabled ? 'Paused' : !firstJoinableSession ? 'Locked' : 'Class'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void handleManualRefresh()}
              disabled={refreshing || loading}
              title="Refresh latest data"
              aria-label="Refresh latest data"
              className="inline-flex items-center gap-1 p-1.5 sm:px-2.5 sm:py-2 text-xs font-semibold text-kb-ink border border-kb-border bg-kb-surface rounded-md hover:bg-kb-subtle disabled:opacity-60 cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing || loading ? 'animate-spin' : ''}`} />
              <span className="hidden lg:inline">Refresh</span>
            </button>
            <ThemeToggle />
            <button
              type="button"
              onClick={onViewPublicSite}
              title="Public Website"
              aria-label="Open public website"
              className="md:hidden inline-flex items-center justify-center p-1.5 sm:p-2 text-kb-muted border border-kb-border rounded-md hover:bg-kb-subtle cursor-pointer shrink-0"
            >
              <Globe className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onSignOut}
              aria-label="Log out"
              className="inline-flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 text-xs font-semibold text-white bg-[#B42318] sm:text-kb-danger-text sm:bg-kb-danger-soft border border-[#B42318]/30 rounded-md hover:bg-[#912018] sm:hover:bg-kb-danger-soft-alt transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5 shrink-0" />
              <span>Log Out</span>
            </button>
          </div>
        </header>

        {/* Mobile Tab Bar */}
        <div className="md:hidden bg-kb-surface border-b border-kb-border px-3 py-2 flex items-center gap-1 overflow-x-auto">
          {visibleNav.map(({id, label}) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveTab(id)}
              className={`px-3 py-1.5 text-xs font-medium rounded whitespace-nowrap shrink-0 ${
                activeTab === id ? 'bg-kb-emerald-soft text-kb-emerald-text' : 'text-kb-muted'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-6">
          {toast && (
            <div className="bg-kb-emerald-soft border border-kb-emerald-border/20 text-kb-emerald-text text-sm font-medium px-4 py-2.5 rounded-md">
              {toast}
            </div>
          )}

          {isLearnerDisabled && (
            <div className="bg-kb-danger-soft border border-[#B42318]/30 rounded-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-serif text-base font-semibold text-kb-danger-text flex items-center gap-2">
                  <Ban className="w-4 h-4 shrink-0" />
                  Account Paused — Tuition Renewal Required
                </h2>
                <p className="text-sm text-kb-ink">
                  Your Live Classroom access is temporarily paused because monthly tuition ({formatCurrency(100)} per subject) is unpaid or expired. Pay via MTN MoMo or Airtel Money to <span className="font-mono font-semibold">{CENTER_CONTACT.phoneDisplay}</span> and submit your reference to restore access.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab('fees')}
                  className="px-3.5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] cursor-pointer whitespace-nowrap"
                >
                  Fees &amp; MoMo
                </button>
                <a
                  href={buildWhatsAppUrl(
                    `Hello ${CENTER_CONTACT.founderFullName}, I would like to renew tuition and re-enable access for ${students.map((s) => s.fullName).join(', ')} at KingsBridge Tuition Center.`,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3.5 py-2 text-xs font-semibold border border-kb-emerald-border text-kb-emerald-text bg-kb-surface rounded-md hover:bg-kb-emerald-soft whitespace-nowrap"
                >
                  WhatsApp Admin
                </a>
              </div>
            </div>
          )}

          {isAdmin && !loading && courses.length === 0 && students.length === 0 && (
            <div className="bg-kb-surface border border-kb-border rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="font-serif text-lg font-semibold text-kb-ink">Start with sample Monze center records</h2>
                <p className="text-sm text-kb-muted">
                  Populate starter ECZ courses, learners, live sessions, mock grades, invoices, and past-paper notes in Firestore.
                </p>
              </div>
              <button
                type="button"
                disabled={actionBusy}
                onClick={handleSeedData}
                className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {actionBusy ? 'Loading...' : 'Load Sample Data'}
              </button>
            </div>
          )}

          {/* OVERVIEW TAB */}
          {activeTab === 'overview' && (
            <div className="space-y-8">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="bg-kb-surface border border-kb-border rounded-lg p-5">
                  <p className="text-xs text-kb-muted">{isStaff ? 'Enrolled Learners' : 'Linked Learners'}</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-kb-ink tabular-nums">{visibleStudents.length}</p>
                </div>
                <div className="bg-kb-surface border border-kb-border rounded-lg p-5">
                  <p className="text-xs text-kb-muted">Scheduled Classes</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-kb-ink tabular-nums">{visibleSessions.length}</p>
                </div>
                <div className="bg-kb-surface border border-kb-border rounded-lg p-5">
                  <p className="text-xs text-kb-muted">ECZ Quiz Attempts</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-kb-ink tabular-nums">{visibleQuizAttempts.length}</p>
                </div>
                <div className="bg-kb-surface border border-kb-border rounded-lg p-5">
                  <p className="text-xs text-kb-muted">{isAdmin ? 'Open Tuition Fees' : 'Balance Due'}</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-kb-ink tabular-nums">
                    {formatCurrency(totalPendingFees)}
                  </p>
                </div>
              </div>

              {isStaff && (
                <div className="bg-kb-surface border border-kb-border rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-kb-muted">Your Position:</span>
                    <span className="px-2.5 py-0.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded">
                      {roleLabel}
                    </span>
                    {myPermissions.slice(0, 4).map((permId) => (
                      <span
                        key={permId}
                        className="px-2 py-0.5 text-[11px] font-medium bg-kb-canvas border border-kb-border text-kb-muted rounded"
                      >
                        {getPermissionLabel(permId)}
                      </span>
                    ))}
                    {myPermissions.length > 4 && (
                      <span className="text-[11px] text-kb-muted">
                        +{myPermissions.length - 4} more
                      </span>
                    )}
                  </div>
                  {hasPerm('oversight_tutors') && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('oversight')}
                      className="text-xs font-semibold text-kb-emerald-text underline underline-offset-4 cursor-pointer whitespace-nowrap"
                    >
                      Open Tutor Oversight
                    </button>
                  )}
                </div>
              )}

              {!isAdmin && isStaff && (
                <div className="bg-kb-surface border border-kb-border rounded-lg px-5 py-4 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-kb-muted mr-1">Your Assigned Subjects:</span>
                  {myAssignedSubjects.length === 0 ? (
                    <span className="text-xs text-kb-muted">No specific subjects assigned yet. Contact admin to assign your subjects.</span>
                  ) : (
                    myAssignedSubjects.map((subj) => (
                      <span
                        key={subj}
                        className="px-2.5 py-1 text-xs font-semibold bg-kb-emerald-soft text-kb-emerald-text border border-kb-emerald-border/15 rounded"
                      >
                        {subj}
                      </span>
                    ))
                  )}
                </div>
              )}

              {!isStaff && (
                <div className="bg-kb-surface border border-kb-border rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-kb-muted mr-1">Your Paid Subjects:</span>
                    {learnerPaidSubjects.length === 0 ? (
                      <span className="text-xs text-kb-brass-text">No active paid subjects yet ({formatCurrency(100)}/subject/month).</span>
                    ) : (
                      learnerPaidSubjects.map((subj) => (
                        <span
                          key={subj}
                          className="px-2.5 py-1 text-xs font-semibold bg-kb-emerald-soft text-kb-emerald-text border border-kb-emerald-border/15 rounded"
                        >
                          {subj}
                        </span>
                      ))
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => openPayForSubject('additional subject')}
                    className="text-xs font-semibold text-kb-emerald-text underline underline-offset-4 cursor-pointer whitespace-nowrap"
                  >
                    Pay / Add Subject
                  </button>
                </div>
              )}

              {isAdmin && hasPerm('manage_billing') && students.length > 0 && (
                <section className="bg-kb-surface border border-kb-border rounded-lg p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-serif text-lg font-semibold text-kb-ink flex items-center gap-2">
                        {billingReminders.length > 0 ? (
                          <AlertTriangle className="w-4 h-4 text-kb-danger-text" />
                        ) : (
                          <CheckCircle2 className="w-4 h-4 text-kb-emerald-text" />
                        )}
                        Payment Expiry &amp; Overdue Reminders
                      </h2>
                      <p className="text-xs text-kb-muted mt-0.5">
                        Tracks learners whose tuition has expired, expires within 5 days, is overdue, or is currently disabled.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveTab('students')}
                      className="text-xs font-semibold text-kb-emerald-text underline underline-offset-4 cursor-pointer"
                    >
                      Manage Students
                    </button>
                  </div>

                  {billingReminders.length === 0 ? (
                    <p className="text-sm text-kb-emerald-text bg-kb-emerald-soft border border-kb-emerald-border/15 rounded-md px-4 py-3">
                      All active learners are paid up and not expiring within the next 5 days.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#E2E5DE]">
                      {billingReminders.map(({student: s, info}) => {
                        const badgeClass =
                          info.state === 'expired' || info.state === 'disabled'
                            ? 'text-kb-danger-text bg-kb-danger-soft border-[#B42318]/20'
                            : 'text-kb-brass-text bg-kb-brass-soft border-[#9C7125]/25';
                        const reminderMsg = `Hello ${s.parentName}, friendly reminder from KingsBridge Tuition Center (Monze): Monthly tuition (${formatCurrency(s.monthlyFeeDue)}) for ${s.fullName} (${s.primaryCourse}) is ${
                          info.state === 'expired'
                            ? `expired (${s.expiryDate || 'overdue'})`
                            : info.state === 'disabled'
                              ? 'paused pending renewal'
                              : `expiring on ${s.expiryDate}`
                        }. Pay via MTN MoMo / Airtel Money to ${CENTER_CONTACT.phoneDisplay} to keep classes active.`;
                        return (
                          <div key={s.id} className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-kb-ink">{s.fullName}</span>
                                <span className={`px-2 py-0.5 text-[11px] font-semibold border rounded ${badgeClass}`}>
                                  {info.label}
                                </span>
                              </div>
                              <p className="text-xs text-kb-muted">
                                {s.primaryCourse} · Parent: {s.parentName}
                                {s.paymentDate ? ` · Paid: ${s.paymentDate}` : ''}
                                {s.expiryDate ? ` · Expires: ${s.expiryDate}` : ''}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleRenewStudent30Days(s)}
                                className="px-2.5 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer whitespace-nowrap"
                              >
                                Renew +30d
                              </button>
                              <a
                                href={`https://wa.me/?text=${encodeURIComponent(reminderMsg)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="px-2.5 py-1.5 text-xs font-medium border border-kb-emerald-border text-kb-emerald-text rounded hover:bg-kb-emerald-soft whitespace-nowrap"
                              >
                                WhatsApp Remind
                              </a>
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleToggleStudentDisabled(s)}
                                className={`px-2.5 py-1.5 text-xs font-medium border rounded cursor-pointer whitespace-nowrap ${
                                  s.status === 'Disabled'
                                    ? 'border-kb-emerald-border text-kb-emerald-text hover:bg-kb-emerald-soft'
                                    : 'border-[#B42318]/40 text-kb-danger-text hover:bg-kb-danger-soft'
                                }`}
                              >
                                {s.status === 'Disabled' ? 'Enable' : 'Disable'}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              )}

              <div className="grid lg:grid-cols-12 gap-6">
                <section className="lg:col-span-7 bg-kb-surface border border-kb-border rounded-lg p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-serif text-lg font-semibold text-kb-ink">Upcoming Classes</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('schedule')}
                      className="text-xs font-semibold text-kb-emerald-text underline underline-offset-4 cursor-pointer"
                    >
                      View Schedule
                    </button>
                  </div>
                  {visibleSessions.length === 0 ? (
                    <div className="py-6 text-sm text-kb-muted flex items-center justify-between gap-4">
                      <span>
                        {isRestrictedTutor && myAssignedSubjects.length === 0
                          ? 'No subjects assigned yet — ask Mr. Lovewell Moonze or Levas Kamwajo to assign your subjects.'
                          : isRestrictedTutor
                            ? 'No classes scheduled for your assigned subjects yet.'
                            : 'No live or scheduled classes yet.'}
                      </span>
                      {firstJoinableSession ? (
                        <button
                          type="button"
                          onClick={() => onOpenClassroom(firstJoinableSession)}
                          className="text-xs font-semibold text-kb-emerald-text underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Open Room
                        </button>
                      ) : !isStaff ? (
                        <button
                          type="button"
                          onClick={() => setActiveTab('fees')}
                          className="text-xs font-semibold text-kb-brass-text underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Fees &amp; MoMo
                        </button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="divide-y divide-[#E2E5DE]">
                      {visibleSessions.slice(0, 5).map((sess) => {
                        const allowed = canLearnerAttendSession(sess, students, isStaff);
                        const lockReason = !isStaff && !allowed ? getSessionLockReason(sess, students) : 'Not Paid';
                        const assignedToTutor = isTutorAssignedToSession(sess, myAssignedSubjects, isAdmin);
                        return (
                          <div key={sess.id} className="py-3.5 flex items-center justify-between gap-4">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <p className="text-sm font-semibold text-kb-ink truncate">{sess.courseTitle}</p>
                                {!isAdmin && isStaff && myAssignedSubjects.length > 0 && assignedToTutor && (
                                  <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-kb-emerald-soft text-kb-emerald-text rounded shrink-0">
                                    Assigned
                                  </span>
                                )}
                                {!isStaff && !allowed && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-kb-brass-soft text-kb-brass-text border border-[#9C7125]/25 rounded shrink-0">
                                    <Lock className="w-2.5 h-2.5" />
                                    {lockReason}
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-kb-muted">
                                {sess.dateLabel} · {sess.startTime}–{sess.endTime} · {sess.mode} · {sess.status}
                              </p>
                            </div>
                            {isStaff || allowed ? (
                              <button
                                type="button"
                                onClick={() => onOpenClassroom(sess)}
                                className="px-3 py-1.5 text-xs font-semibold border border-kb-emerald-border text-kb-emerald-text hover:bg-kb-emerald-soft rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                Join
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openPayForSubject(sess.subject)}
                                className="px-3 py-1.5 text-xs font-semibold border border-[#9C7125]/40 text-kb-brass-text bg-kb-brass-soft hover:bg-kb-brass-soft-hover rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                {isLearnerDisabled ? 'Paused' : 'Pay K100'}
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="lg:col-span-5 bg-kb-surface border border-kb-border rounded-lg p-6 space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="font-serif text-lg font-semibold text-kb-ink">
                      {isAdmin ? 'Recent Trial Inquiries' : 'Recent Assessments'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab(isAdmin ? 'inquiries' : 'grades')}
                      className="text-xs font-semibold text-kb-emerald-text underline underline-offset-4 cursor-pointer"
                    >
                      View All
                    </button>
                  </div>
                  {isAdmin ? (
                    inquiries.length === 0 ? (
                      <p className="py-6 text-sm text-kb-muted">
                        Public trial-class requests submitted on the website will appear here.
                      </p>
                    ) : (
                      <div className="divide-y divide-[#E2E5DE]">
                        {inquiries.slice(0, 4).map((inq) => (
                          <div key={inq.id} className="py-3 space-y-0.5">
                            <div className="flex items-center justify-between text-xs text-kb-muted">
                              <span className="font-semibold text-kb-ink">{inq.parentName}</span>
                              <span>{inq.status}</span>
                            </div>
                            <p className="text-xs text-kb-muted">
                              {inq.studentName} · {inq.gradeLevel} · {inq.subjectInterest}
                            </p>
                          </div>
                        ))}
                      </div>
                    )
                  ) : assessments.length === 0 ? (
                    <p className="py-6 text-sm text-kb-muted">Tutor assessments and feedback notes will appear here.</p>
                  ) : (
                    <div className="divide-y divide-[#E2E5DE]">
                      {assessments.slice(0, 4).map((a) => (
                        <div key={a.id} className="py-3 flex items-baseline justify-between gap-4">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-kb-ink truncate">{a.title}</p>
                            <p className="text-xs text-kb-muted truncate">{a.studentName} · {a.gradeLabel}</p>
                          </div>
                          <span className="font-mono text-sm font-semibold text-kb-emerald-text tabular-nums shrink-0">
                            {a.score}/{a.maxScore}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>

              {isStaff && (
                <section className="bg-kb-surface border border-kb-border rounded-lg p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="font-serif text-lg font-semibold text-kb-ink flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-kb-emerald-text" />
                        One-Click WhatsApp Announcements
                      </h2>
                      <p className="text-xs text-kb-muted mt-0.5">
                        Pick a template to remind parents and learners about classes, exams, or K100/subject fees.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const s = sessions[0];
                          setAnnouncementText(
                            s
                              ? `KingsBridge Tuition Center (Monze) Class Reminder: ${s.courseTitle} is scheduled for ${s.dateLabel} at ${s.startTime}–${s.endTime} CAT (${s.mode}). Join online or in-center on time.`
                              : `KingsBridge Tuition Center (Monze) Class Reminder: Our next tuition session starts this week. Please log in to your KingsBridge portal to join live or confirm attendance.`,
                          );
                        }}
                        className="px-3 py-1.5 text-xs font-medium border border-kb-border rounded-md hover:bg-kb-subtle cursor-pointer"
                      >
                        Class Reminder
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setAnnouncementText(
                            `Friendly Fee Reminder from ${CENTER_CONTACT.founderFullName} (KingsBridge Tuition Center, Monze): Tuition is K100 per subject per month. Pay via MTN MoMo or Airtel Money to ${CENTER_CONTACT.phoneDisplay} and submit your SMS reference in the portal.`,
                          )
                        }
                        className="px-3 py-1.5 text-xs font-medium border border-kb-border rounded-md hover:bg-kb-subtle cursor-pointer"
                      >
                        K100 Fee Reminder
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setAnnouncementText(
                            `ECZ & Form 1–6 Exam Prep Notice (KingsBridge Monze): New Biology, Chemistry, Physics, Mathematics & English practice quizzes and printable worksheets are now live inside the app.`,
                          )
                        }
                        className="px-3 py-1.5 text-xs font-medium border border-kb-border rounded-md hover:bg-kb-subtle cursor-pointer"
                      >
                        Exam Notice
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={announcementText}
                    onChange={(e) => setAnnouncementText(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm border border-kb-border rounded-md bg-kb-canvas focus:outline-none focus:border-kb-emerald-border"
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(announcementText)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C]"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      Share on WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(announcementText);
                        notify('Announcement copied to clipboard.');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      Copy Message
                    </button>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* LIVE CLASSROOM TAB */}
          {activeTab === 'classroom' && (
            <div className="space-y-6">
              <div className="bg-kb-surface border border-kb-border rounded-lg p-6 space-y-5">
                <div className="space-y-1">
                  <h2 className="font-serif text-xl font-semibold text-kb-ink">Online Classroom Rooms</h2>
                  <p className="text-sm text-kb-muted">
                    {isStaff
                      ? 'Choose a subject below to start a live video class right now, or launch any scheduled session below.'
                      : 'You can enter live classrooms for the subjects you have paid for (K100/subject/month). Other subjects stay locked until payment is verified.'}
                  </p>
                </div>

                {isStaff && (
                  isRestrictedTutor && allowedLiveSubjects.length === 0 ? (
                    <div className="bg-kb-brass-soft border border-[#9C7125]/30 rounded-lg p-4 text-xs text-kb-brass-dark">
                      No subjects are assigned to your tutor account yet. Ask Mr. Lovewell Moonze or Levas Kamwajo to assign your subjects under Directors &amp; Tutors before starting a live class.
                    </div>
                  ) : (
                  <form
                    onSubmit={handleStartLiveVideo}
                    className="bg-kb-canvas border border-kb-border rounded-lg p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-kb-ink flex items-center gap-1.5">
                        <Video className="w-3.5 h-3.5 text-kb-emerald-text" />
                        Start Instant Live Video Class
                      </p>
                      {isRestrictedTutor && (
                        <span className="text-[11px] text-kb-muted">Showing only your assigned subjects</span>
                      )}
                    </div>
                    <div className="grid sm:grid-cols-12 gap-3 items-end">
                      <div className="sm:col-span-4 space-y-1">
                        <label htmlFor="live-subject-select" className="text-[11px] font-semibold text-kb-muted">
                          Select Subject *
                        </label>
                        <select
                          id="live-subject-select"
                          value={allowedLiveSubjects.includes(liveSubject) ? liveSubject : allowedLiveSubjects[0]}
                          onChange={(e) => setLiveSubject(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface"
                        >
                          {allowedLiveSubjects.map((subj) => (
                            <option key={subj} value={subj}>
                              {subj}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-4 space-y-1">
                        <label htmlFor="live-topic-input" className="text-[11px] font-semibold text-kb-muted">
                          Lesson Topic (optional)
                        </label>
                        <input
                          id="live-topic-input"
                          value={liveTopic}
                          onChange={(e) => setLiveTopic(e.target.value)}
                          placeholder={`e.g. ${allowedLiveSubjects.includes(liveSubject) ? liveSubject : allowedLiveSubjects[0]} Revision`}
                          className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface"
                        />
                      </div>
                      <div className="sm:col-span-4 space-y-1">
                        <label htmlFor="live-provider-select" className="text-[11px] font-semibold text-kb-muted">
                          Video Method
                        </label>
                        <select
                          id="live-provider-select"
                          value={liveProvider}
                          onChange={(e) => setLiveProvider(e.target.value as MeetingProvider)}
                          className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface"
                        >
                          <option value="Jitsi Built-In">Built-In Video (No Login)</option>
                          <option value="Google Meet">Google Meet Link</option>
                          <option value="Zoom">Zoom Link</option>
                        </select>
                      </div>
                    </div>
                    {liveProvider !== 'Jitsi Built-In' && (
                      <div className="space-y-1">
                        <label htmlFor="live-meeting-url" className="text-[11px] font-semibold text-kb-muted">
                          {liveProvider} Invite Link *
                        </label>
                        <input
                          id="live-meeting-url"
                          type="url"
                          value={liveMeetingUrl}
                          onChange={(e) => setLiveMeetingUrl(e.target.value)}
                          placeholder={
                            liveProvider === 'Google Meet'
                              ? 'https://meet.google.com/xxx-xxxx-xxx'
                              : 'https://zoom.us/j/...'
                          }
                          className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface"
                        />
                      </div>
                    )}
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <label className="inline-flex items-center gap-2 text-xs text-kb-muted cursor-pointer">
                        <input
                          type="checkbox"
                          checked={livePublishSession}
                          onChange={(e) => setLivePublishSession(e.target.checked)}
                          className="accent-[#0F4C3A]"
                        />
                        Also list this class as Live so learners who paid for this subject can join
                      </label>
                      <button
                        type="submit"
                        disabled={actionBusy}
                        className="inline-flex items-center justify-center gap-1.5 px-5 py-2 text-xs font-semibold bg-[#B42318] text-white rounded-md hover:bg-[#912018] disabled:opacity-60 whitespace-nowrap cursor-pointer shrink-0"
                      >
                        <Video className="w-3.5 h-3.5" />
                        {actionBusy ? 'Starting...' : 'Go Live Now'}
                      </button>
                    </div>
                  </form>
                  )
                )}
              </div>

              {isStaff && (() => {
                const activeLiveIds = visibleSessions
                  .filter((s) => s.status === 'Live' && !s.id.startsWith('instant-') && s.id !== PREVIEW_SESSION.id && s.id !== 'preview-session')
                  .map((s) => s.id);
                if (activeLiveIds.length === 0) return null;
                return (
                  <div className="bg-kb-danger-soft border border-[#B42318]/30 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-xs font-semibold text-kb-danger-dark">
                      <span className="w-2 h-2 rounded-full bg-[#B42318] animate-pulse shrink-0" />
                      <span>
                        {activeLiveIds.length === 1
                          ? '1 class is currently showing Live.'
                          : `${activeLiveIds.length} classes are currently showing Live.`}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={async () => {
                        setActionBusy(true);
                        try {
                          const count = await endAllLiveSessions(activeLiveIds);
                          notify(`Ended ${count} live ${count === 1 ? 'class' : 'classes'}.`);
                          await onRefresh();
                        } catch (err) {
                          const msg = err instanceof Error ? err.message : 'Check your connection and try again.';
                          notify(`Could not end live classes: ${msg}`);
                        } finally {
                          setActionBusy(false);
                        }
                      }}
                      className="px-3.5 py-1.5 text-xs font-semibold bg-[#B42318] text-white rounded-md hover:bg-[#912018] disabled:opacity-60 whitespace-nowrap cursor-pointer"
                    >
                      End All Live ({activeLiveIds.length})
                    </button>
                  </div>
                );
              })()}

              <div className="grid md:grid-cols-2 gap-4">
                {visibleSessions.length === 0 ? (
                  <div className="md:col-span-2 bg-kb-surface border border-kb-border rounded-lg p-6 text-sm text-kb-muted">
                    {isRestrictedTutor && myAssignedSubjects.length === 0
                      ? 'No subjects are assigned to your tutor account yet. Contact Mr. Lovewell Moonze or Levas Kamwajo to assign your subjects.'
                      : isRestrictedTutor
                        ? 'No live or scheduled classes for your assigned subjects yet.'
                        : isStaff
                          ? 'No live or scheduled classes yet. Use Start Live Class Now above to begin a lesson.'
                          : 'No live or scheduled classes yet. Check back when your tutor starts a class.'}
                  </div>
                ) : [...visibleSessions]
                  .sort((a, b) => {
                    const rank = (status: string) =>
                      status === 'Live' ? 0 : status === 'Scheduled' ? 1 : status === 'Completed' ? 2 : 3;
                    return rank(a.status) - rank(b.status);
                  })
                  .map((sess) => {
                  const allowed = canLearnerAttendSession(sess, students, isStaff);
                  const lockReason = !isStaff && !allowed ? getSessionLockReason(sess, students) : 'Not Paid';
                  const assignedToTutor = isTutorAssignedToSession(sess, myAssignedSubjects, isAdmin);
                  const displayDateLabel =
                    sess.status !== 'Live' && sess.dateLabel === 'Live Now' ? 'Ended' : sess.dateLabel;
                  const isRealSession =
                    !sess.id.startsWith('instant-') && sess.id !== PREVIEW_SESSION.id && sess.id !== 'preview-session';
                  return (
                    <div
                      key={sess.id}
                      className={`bg-kb-surface border rounded-lg p-5 space-y-4 ${
                        sess.status === 'Live'
                          ? 'border-[#B42318]/40'
                          : !isStaff && !allowed
                            ? 'border-kb-border bg-kb-canvas/70'
                            : 'border-kb-border'
                      }`}
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {sess.status === 'Live' && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold uppercase bg-[#B42318] text-white rounded">
                                <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                                Live
                              </span>
                            )}
                            <p className="text-xs text-kb-muted">
                              {sess.subject} · {sess.mode} · {sess.meetingProvider === 'Jitsi Built-In' ? 'Built-In Live' : sess.meetingProvider} · {sess.status}
                            </p>
                          </div>
                          {!isAdmin && isStaff && myAssignedSubjects.length > 0 && assignedToTutor && (
                            <span className="px-2 py-0.5 text-[11px] font-semibold bg-kb-emerald-soft text-kb-emerald-text rounded">
                              Assigned Subject
                            </span>
                          )}
                          {!isStaff && (
                            allowed ? (
                              <span className="px-2 py-0.5 text-[11px] font-semibold bg-kb-emerald-soft text-kb-emerald-text rounded">
                                Paid &amp; Unlocked
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-kb-brass-soft text-kb-brass-text border border-[#9C7125]/25 rounded">
                                <Lock className="w-3 h-3" />
                                {lockReason}
                              </span>
                            )
                          )}
                        </div>
                        <h3 className="font-serif text-lg font-semibold text-kb-ink">{sess.courseTitle}</h3>
                        <p className="text-xs text-kb-muted">
                          {sess.tutorName} · {displayDateLabel} ({sess.startTime}–{sess.endTime} CAT)
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-kb-border">
                        <span className="font-mono text-xs text-kb-muted">Room: {sess.roomId}</span>
                        {isStaff || allowed ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onOpenClassroom(sess, 'video')}
                              className={`inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold rounded-md cursor-pointer ${
                                sess.status === 'Live'
                                  ? 'bg-[#B42318] text-white hover:bg-[#912018]'
                                  : 'border border-kb-emerald-border text-kb-emerald-text hover:bg-kb-emerald-soft'
                              }`}
                            >
                              <Video className="w-3.5 h-3.5" />
                              {sess.status === 'Live'
                                ? isStaff
                                  ? 'Join Live Class'
                                  : 'Watch Live'
                                : isStaff
                                  ? 'Go Live'
                                  : 'Live Class'}
                            </button>
                            {isStaff && sess.status === 'Live' && isRealSession && (
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={async () => {
                                  setActionBusy(true);
                                  try {
                                    await updateSessionStatus(sess.id, 'Completed');
                                    notify(`${sess.courseTitle} marked as ended.`);
                                    await onRefresh();
                                  } catch (err) {
                                    const msg = err instanceof Error ? err.message : 'Check your connection and try again.';
                                    notify(`Could not end live status: ${msg}`);
                                  } finally {
                                    setActionBusy(false);
                                  }
                                }}
                                className="px-3 py-2 text-xs font-semibold border border-[#B42318]/40 text-kb-danger-text bg-kb-danger-soft hover:bg-kb-danger-soft-alt rounded-md disabled:opacity-60 cursor-pointer"
                              >
                                End Live
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenClassroom(sess, 'whiteboard')}
                              className="px-3.5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] cursor-pointer"
                            >
                              Whiteboard
                            </button>
                            {isAdmin && isRealSession && (
                              <button
                                type="button"
                                disabled={actionBusy}
                                title="Delete class card"
                                onClick={async () => {
                                  setActionBusy(true);
                                  try {
                                    await deleteClassSession(sess.id);
                                    notify(`Removed "${sess.courseTitle}".`);
                                    await onRefresh();
                                  } catch (err) {
                                    const msg = err instanceof Error ? err.message : 'Try again.';
                                    notify(`Could not delete class: ${msg}`);
                                  } finally {
                                    setActionBusy(false);
                                  }
                                }}
                                className="p-2 text-kb-danger-text border border-[#B42318]/25 bg-kb-danger-soft hover:bg-kb-danger-soft-alt rounded-md disabled:opacity-60 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openPayForSubject(sess.subject)}
                            className="px-4 py-2 text-xs font-semibold border border-[#9C7125]/40 text-kb-brass-text bg-kb-brass-soft rounded-md hover:bg-kb-brass-soft-hover cursor-pointer"
                          >
                            Pay K100 to Unlock
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* ECZ QUIZZES TAB */}
          {activeTab === 'quizzes' && (
            <QuizzesView
              attempts={visibleQuizAttempts}
              customQuizzes={customQuizzes}
              isAuthenticated
              isStaff={isStaff}
              isAdmin={isAdmin}
              isOwner={isOwner}
              currentUserId={profile.uid}
              currentUserName={profile.displayName}
              assignedSubjects={myAssignedSubjects}
              students={students}
              onSaveAttempt={async (data) => {
                await saveQuizAttempt({
                  studentName: students[0]?.fullName || profile.displayName,
                  ...data,
                });
                await onRefresh();
              }}
              onCreateQuiz={
                isStaff
                  ? async (input) => {
                      const created = await createEczQuiz(input);
                      await onRefresh();
                      notify(`Published quiz "${created.title}".`);
                      return created;
                    }
                  : undefined
              }
              onDeleteQuiz={
                isStaff
                  ? async (quizId) => {
                      await deleteEczQuiz(quizId);
                      await onRefresh();
                      notify('Deleted quiz.');
                    }
                  : undefined
              }
            />
          )}

          {/* STUDENTS TAB */}
          {activeTab === 'students' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="relative max-w-xs w-full">
                  <Search className="w-4 h-4 text-kb-muted absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search learner or course..."
                    className="w-full pl-9 pr-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface focus:outline-none focus:border-kb-emerald-border"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {filteredStudents.length > 0 && (
                    <button
                      type="button"
                      onClick={() => downloadStudentsPdf(filteredStudents)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-subtle whitespace-nowrap cursor-pointer"
                    >
                      <Download className="w-4 h-4 text-kb-emerald-text" />
                      Download PDF
                    </button>
                  )}
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowStudentForm((v) => !v);
                        setStuError('');
                        setStuSuccess('');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Enroll Learner
                    </button>
                  )}
                </div>
              </div>

              {stuSuccess && (
                <div className="bg-kb-emerald-soft border border-kb-emerald-border/30 rounded-lg px-4 py-3 flex items-center justify-between gap-3">
                  <p className="text-xs font-semibold text-kb-emerald-text">{stuSuccess}</p>
                  <button
                    type="button"
                    onClick={() => setStuSuccess('')}
                    className="text-xs font-medium text-kb-muted hover:text-kb-ink cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {createdLoginInfo && isAdmin && (
                <div className="bg-kb-emerald-soft border border-kb-emerald-border/30 rounded-lg p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-serif text-base font-semibold text-kb-ink">
                        Portal Login Created for {createdLoginInfo.learnerName}
                      </h3>
                      <p className="text-xs text-kb-muted">
                        Share these credentials now—for security, the password is not saved anywhere after you close this box.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCreatedLoginInfo(null)}
                      className="text-xs font-medium text-kb-muted hover:text-kb-ink cursor-pointer"
                    >
                      Hide &amp; Clear
                    </button>
                  </div>
                  <div className="bg-kb-surface border border-kb-border rounded-md px-4 py-3 text-xs space-y-1 font-mono text-kb-ink">
                    <p><span className="text-kb-muted">Email:</span> {createdLoginInfo.email}</p>
                    <p><span className="text-kb-muted">Temporary Password:</span> {createdLoginInfo.password}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(
                        `KingsBridge Tuition Center Portal Login for ${createdLoginInfo.learnerName}\nWebsite: ${window.location.origin}\nEmail: ${createdLoginInfo.email}\nPassword: ${createdLoginInfo.password}\n\nTap Sign In / Portal and enter your email and password.`,
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C]"
                    >
                      Send Login on WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(
                          `Email: ${createdLoginInfo.email}\nPassword: ${createdLoginInfo.password}`,
                        );
                        notify('Login details copied.');
                      }}
                      className="px-3.5 py-2 text-xs font-medium border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-canvas cursor-pointer"
                    >
                      Copy Details
                    </button>
                  </div>
                </div>
              )}

              {showStudentForm && isAdmin && (
                <form noValidate onSubmit={handleCreateStudent} className="bg-kb-surface border border-kb-border rounded-lg p-6 grid sm:grid-cols-3 gap-4">
                  <input value={stuName} onChange={(e) => { setStuName(e.target.value); if (stuError) setStuError(''); }} placeholder="Learner full name *" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <select value={stuGrade} onChange={(e) => setStuGrade(e.target.value)} className="px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface">
                    {LEARNER_LEVELS.map((lvl) => (
                      <option key={lvl} value={lvl}>{lvl}</option>
                    ))}
                  </select>
                  <input value={stuCourse} onChange={(e) => setStuCourse(e.target.value)} placeholder="Primary course" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input value={stuParentName} onChange={(e) => { setStuParentName(e.target.value); if (stuError) setStuError(''); }} placeholder="Parent / Guardian name *" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input type="email" value={stuParentEmail} onChange={(e) => { setStuParentEmail(e.target.value); if (stuError) setStuError(''); }} placeholder="Parent email (e.g. parent@gmail.com) *" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input type="number" step="any" min={0} value={stuFee} onChange={(e) => setStuFee(e.target.value)} placeholder="Monthly fee (ZMW / K)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <label className="space-y-1 text-xs text-kb-muted">
                    <span className="block font-medium">Payment Date (optional)</span>
                    <input
                      type="date"
                      value={stuPaymentDate}
                      onChange={(e) => {
                        const val = e.target.value;
                        setStuPaymentDate(val);
                        if (val && !stuExpiryDate) {
                          setStuExpiryDate(addDaysIso(val, 30));
                        }
                      }}
                      className="w-full px-3 py-2 text-sm text-kb-ink border border-kb-border rounded-md bg-kb-surface"
                    />
                  </label>
                  <label className="space-y-1 text-xs text-kb-muted">
                    <span className="block font-medium">Expiry Date (optional)</span>
                    <input
                      type="date"
                      value={stuExpiryDate}
                      onChange={(e) => setStuExpiryDate(e.target.value)}
                      className="w-full px-3 py-2 text-sm text-kb-ink border border-kb-border rounded-md bg-kb-surface"
                    />
                  </label>
                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => {
                        const base = stuPaymentDate || todayIso();
                        setStuPaymentDate(base);
                        setStuExpiryDate(addDaysIso(base, 30));
                      }}
                      className="w-full px-3 py-2 text-xs font-medium border border-kb-emerald-border text-kb-emerald-text rounded-md hover:bg-kb-emerald-soft cursor-pointer"
                    >
                      Set Paid Today (+30 Days)
                    </button>
                  </div>
                  <div className="sm:col-span-3 space-y-2 border-t border-kb-border pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-kb-ink">
                        Paid Subjects (learner can ONLY attend subjects checked below)
                      </p>
                      <button
                        type="button"
                        onClick={() => setStuFee(String(stuPaidSubjects.length * 100))}
                        className="text-xs font-semibold text-kb-emerald-text underline underline-offset-4 cursor-pointer"
                      >
                        Apply {formatCurrency(stuPaidSubjects.length * 100)}/mo fee ({stuPaidSubjects.length} × K100)
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {AVAILABLE_SUBJECTS.map((subj) => {
                        const selected = stuPaidSubjects.includes(subj);
                        return (
                          <button
                            key={subj}
                            type="button"
                            onClick={() => setStuPaidSubjects((prev) => toggleSubjectInList(prev, subj))}
                            className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer transition-colors ${
                              selected
                                ? 'bg-[#0F4C3A] text-white border-kb-emerald-border'
                                : 'bg-kb-surface text-kb-muted border-kb-border hover:border-kb-emerald-border'
                            }`}
                          >
                            {selected ? '✓ ' : ''}{subj}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <input value={stuNotes} onChange={(e) => setStuNotes(e.target.value)} placeholder="Learning notes (optional)" className="sm:col-span-3 px-3 py-2 text-sm border border-kb-border rounded-md" />

                  <div className="sm:col-span-3 border-t border-kb-border pt-4 space-y-3">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-kb-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={stuCreateLogin}
                        onChange={(e) => {
                          setStuCreateLogin(e.target.checked);
                          setStuError('');
                        }}
                        className="accent-[#0F4C3A]"
                      />
                      Also create learner portal login (Email &amp; Password)
                    </label>
                    <p className="text-[11px] text-kb-muted">
                      Optional — leave unchecked if the learner will sign in with Google or shares an existing parent email.
                    </p>
                    {stuCreateLogin && (
                      <div className="grid sm:grid-cols-3 gap-3">
                        <input
                          type="email"
                          value={stuLoginEmail}
                          onChange={(e) => setStuLoginEmail(e.target.value)}
                          placeholder="Learner email (defaults to parent email)"
                          className="px-3 py-2 text-sm border border-kb-border rounded-md"
                        />
                        <input
                          type="text"
                          value={stuLoginPassword}
                          onChange={(e) => setStuLoginPassword(e.target.value)}
                          placeholder="Temporary password (min 8 chars)"
                          minLength={8}
                          required={stuCreateLogin}
                          className="px-3 py-2 text-sm font-mono border border-kb-border rounded-md"
                        />
                        <button
                          type="button"
                          onClick={generateTempPassword}
                          className="px-3 py-2 text-xs font-medium border border-kb-emerald-border text-kb-emerald-text rounded-md hover:bg-kb-emerald-soft cursor-pointer"
                        >
                          Generate Password
                        </button>
                      </div>
                    )}
                  </div>

                  {stuError && (
                    <div className="sm:col-span-3 p-3.5 rounded-md bg-kb-danger-soft border border-[#B42318]/25 space-y-2">
                      <p className="text-xs font-medium text-kb-danger-text">{stuError}</p>
                      {stuCreateLogin && (
                        <button
                          type="button"
                          disabled={stuSaving}
                          onClick={() => {
                            setStuCreateLogin(false);
                            void saveStudentRecord(false);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] cursor-pointer disabled:opacity-60"
                        >
                          Save Learner Without Creating Login
                        </button>
                      )}
                    </div>
                  )}

                  <div className="sm:col-span-3 flex items-center gap-2 justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        setShowStudentForm(false);
                        setStuError('');
                      }}
                      className="px-3 py-2 text-xs font-medium text-kb-muted cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button type="submit" disabled={stuSaving} className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer disabled:opacity-60">
                      {stuSaving ? 'Saving...' : stuCreateLogin ? 'Enroll & Create Login' : 'Save Learner'}
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-kb-surface border border-kb-border rounded-lg overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-kb-canvas border-b border-kb-border text-xs font-medium text-kb-muted">
                    <tr>
                      <th className="px-4 py-3">Learner</th>
                      <th className="px-4 py-3">Grade / Course</th>
                      <th className="px-4 py-3">Parent</th>
                      <th className="px-4 py-3 text-right">Fee</th>
                      <th className="px-4 py-3">Payment / Expiry Dates</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5DE]">
                    {filteredStudents.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-8 text-center text-kb-muted">
                          No learner records found.
                        </td>
                      </tr>
                    ) : (
                      filteredStudents.map((s) => {
                        const info = getExpiryInfo(s);
                        const isEditingProfile = editingStudentId === s.id;
                        const isEditingDates = editingDatesId === s.id;
                        const isEditingSubjects = editingSubjectsId === s.id;
                        const paidList = getStudentPaidSubjects(s);
                        const statusBadge =
                          info.state === 'disabled' || info.state === 'expired'
                            ? 'text-kb-danger-text bg-kb-danger-soft border-[#B42318]/20'
                            : info.state === 'soon'
                              ? 'text-kb-brass-text bg-kb-brass-soft border-[#9C7125]/25'
                              : info.state === 'active'
                                ? 'text-kb-emerald-text bg-kb-emerald-soft border-kb-emerald-border/15'
                                : 'text-kb-muted bg-kb-canvas border-kb-border';
                        return (
                          <React.Fragment key={s.id}>
                            <tr className={`hover:bg-kb-canvas ${s.status === 'Disabled' ? 'bg-kb-danger-soft/40' : ''}`}>
                              <td className="px-4 py-3 whitespace-nowrap">
                                <div className="font-medium text-kb-ink">{s.fullName}</div>
                                <div className="text-[11px] font-mono text-kb-muted">{s.attendanceRate}% attendance</div>
                              </td>
                              <td className="px-4 py-3">
                                <div className="text-xs font-medium text-kb-ink">{s.primaryCourse}</div>
                                <div className="text-[11px] text-kb-muted mb-1">{s.gradeLevel}</div>
                                <div className="flex flex-wrap gap-1">
                                  {paidList.length === 0 ? (
                                    <span className="px-1.5 py-0.5 text-[10px] font-medium bg-kb-brass-soft text-kb-brass-text border border-[#9C7125]/25 rounded">
                                      No paid subjects
                                    </span>
                                  ) : (
                                    paidList.map((subj) => (
                                      <span
                                        key={subj}
                                        className="px-1.5 py-0.5 text-[10px] font-medium bg-kb-emerald-soft text-kb-emerald-text rounded"
                                      >
                                        {subj}
                                      </span>
                                    ))
                                  )}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-xs text-kb-muted">{s.parentName}</td>
                              <td className="px-4 py-3 text-right font-mono tabular-nums text-xs">{formatCurrency(s.monthlyFeeDue)}</td>
                              <td className="px-4 py-3 text-xs whitespace-nowrap">
                                <div className="space-y-0.5">
                                  <div className="text-kb-muted font-mono">
                                    Paid: <span className="text-kb-ink">{s.paymentDate || '—'}</span>
                                  </div>
                                  <div className="text-kb-muted font-mono">
                                    Exp: <span className="text-kb-ink">{s.expiryDate || '—'}</span>
                                  </div>
                                  <span className={`inline-block mt-0.5 px-1.5 py-0.5 text-[10px] font-semibold border rounded ${statusBadge}`}>
                                    {info.label}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-3">
                                <div className="space-y-1.5">
                                  {isAdmin ? (
                                    <select
                                      value={s.feeStatus}
                                      onChange={async (e) => {
                                        await updateStudentFeeStatus(s.id, e.target.value as FeeStatus);
                                        await onRefresh();
                                        notify('Fee status updated.');
                                      }}
                                      className="text-xs border border-kb-border rounded px-2 py-1 bg-kb-surface block"
                                    >
                                      <option value="Paid">Paid</option>
                                      <option value="Pending">Pending</option>
                                      <option value="Overdue">Overdue</option>
                                    </select>
                                  ) : (
                                    <span className="text-xs font-medium text-kb-ink block">{s.feeStatus}</span>
                                  )}
                                  <span className={`text-[11px] font-medium block ${s.status === 'Disabled' ? 'text-kb-danger-text' : 'text-kb-muted'}`}>
                                    {s.status}
                                  </span>
                                </div>
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                                  {isAdmin && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={actionBusy}
                                        onClick={() => void handleRenewStudent30Days(s)}
                                        className="px-2 py-1 text-[11px] font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] cursor-pointer whitespace-nowrap"
                                      >
                                        +30d
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenEditStudent(s)}
                                        className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border rounded cursor-pointer whitespace-nowrap ${
                                          isEditingProfile
                                            ? 'bg-[#0F4C3A] text-white border-kb-emerald-border'
                                            : 'border-kb-border text-kb-ink hover:bg-kb-subtle'
                                        }`}
                                      >
                                        <Pencil className="w-3 h-3" />
                                        Edit
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (isEditingSubjects) {
                                            setEditingSubjectsId(null);
                                          } else {
                                            setEditingStudentId(null);
                                            setEditingDatesId(null);
                                            setEditingSubjectsId(s.id);
                                            setEditSubjects(getStudentPaidSubjects(s));
                                            setEditSyncFee(true);
                                          }
                                        }}
                                        className="px-2 py-1 text-[11px] font-medium border border-kb-emerald-border/35 text-kb-emerald-text rounded hover:bg-kb-emerald-soft cursor-pointer whitespace-nowrap"
                                      >
                                        Subjects
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          if (isEditingDates) {
                                            setEditingDatesId(null);
                                          } else {
                                            setEditingStudentId(null);
                                            setEditingSubjectsId(null);
                                            setEditingDatesId(s.id);
                                            setEditPayDate(s.paymentDate || todayIso());
                                            setEditExpDate(s.expiryDate || addDaysIso(todayIso(), 30));
                                          }
                                        }}
                                        className="px-2 py-1 text-[11px] font-medium border border-kb-border text-kb-ink rounded hover:bg-kb-subtle cursor-pointer whitespace-nowrap"
                                      >
                                        Dates
                                      </button>
                                      <button
                                        type="button"
                                        disabled={actionBusy}
                                        onClick={() => void handleToggleStudentDisabled(s)}
                                        className={`px-2 py-1 text-[11px] font-medium border rounded cursor-pointer whitespace-nowrap ${
                                          s.status === 'Disabled'
                                            ? 'border-kb-emerald-border text-kb-emerald-text hover:bg-kb-emerald-soft'
                                            : 'border-[#B42318]/40 text-kb-danger-text hover:bg-kb-danger-soft'
                                        }`}
                                      >
                                        {s.status === 'Disabled' ? 'Enable' : 'Disable'}
                                      </button>
                                    </>
                                  )}
                                  <button
                                    type="button"
                                    title="Printable Report Card"
                                    onClick={() => setReportStudent(s)}
                                    className="inline-flex items-center gap-1 text-xs font-medium text-kb-emerald-text hover:underline cursor-pointer whitespace-nowrap px-1"
                                  >
                                    <Printer className="w-3.5 h-3.5" />
                                    Report
                                  </button>
                                  {isAdmin && (
                                    <button
                                      type="button"
                                      disabled={actionBusy}
                                      aria-label={`Remove ${s.fullName}`}
                                      title="Remove learner from roster"
                                      onClick={async () => {
                                        setActionBusy(true);
                                        try {
                                          const hasSiblingWithSameLogin = Boolean(
                                            s.parentUid &&
                                              students.some(
                                                (other) => other.id !== s.id && other.parentUid === s.parentUid,
                                              ),
                                          );
                                          const uidToDelete =
                                            s.parentUid && !hasSiblingWithSameLogin ? s.parentUid : undefined;
                                          await deleteStudentRecord(s.id, uidToDelete);
                                          await onRefresh();
                                          notify(
                                            uidToDelete
                                              ? `${s.fullName} removed. Note: to stop their email/password login from signing back in, disable or delete it in Firebase Console → Authentication → Users (or use Disable instead).`
                                              : `${s.fullName} removed from roster.`,
                                          );
                                        } catch {
                                          notify('Could not remove learner. Please check permissions and try again.');
                                        } finally {
                                          setActionBusy(false);
                                        }
                                      }}
                                      className="text-kb-muted hover:text-kb-danger-text disabled:opacity-50 p-1 cursor-pointer"
                                    >
                                      <Trash2 className="w-4 h-4" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                            {isEditingProfile && isAdmin && (
                              <tr className="bg-kb-canvas">
                                <td colSpan={7} className="px-4 py-4">
                                  <div className="space-y-3">
                                    <p className="text-xs font-semibold text-kb-ink">
                                      Edit Learner Details — {s.fullName}
                                    </p>
                                    <div className="grid sm:grid-cols-3 gap-3">
                                      <label className="space-y-1 text-xs text-kb-muted">
                                        <span className="block font-medium">Learner Full Name</span>
                                        <input
                                          value={editStuName}
                                          onChange={(e) => setEditStuName(e.target.value)}
                                          className="w-full px-2.5 py-1.5 text-xs text-kb-ink border border-kb-border rounded bg-kb-surface"
                                        />
                                      </label>
                                      <label className="space-y-1 text-xs text-kb-muted">
                                        <span className="block font-medium">Grade / Level</span>
                                        <select
                                          value={editStuGrade}
                                          onChange={(e) => setEditStuGrade(e.target.value)}
                                          className="w-full px-2.5 py-1.5 text-xs text-kb-ink border border-kb-border rounded bg-kb-surface"
                                        >
                                          {!LEARNER_LEVELS.includes(editStuGrade as (typeof LEARNER_LEVELS)[number]) && (
                                            <option value={editStuGrade}>{editStuGrade}</option>
                                          )}
                                          {LEARNER_LEVELS.map((lvl) => (
                                            <option key={lvl} value={lvl}>{lvl}</option>
                                          ))}
                                        </select>
                                      </label>
                                      <label className="space-y-1 text-xs text-kb-muted">
                                        <span className="block font-medium">Primary Course</span>
                                        <input
                                          value={editStuCourse}
                                          onChange={(e) => setEditStuCourse(e.target.value)}
                                          className="w-full px-2.5 py-1.5 text-xs text-kb-ink border border-kb-border rounded bg-kb-surface"
                                        />
                                      </label>
                                      <label className="space-y-1 text-xs text-kb-muted">
                                        <span className="block font-medium">Parent / Guardian Name</span>
                                        <input
                                          value={editStuParentName}
                                          onChange={(e) => setEditStuParentName(e.target.value)}
                                          className="w-full px-2.5 py-1.5 text-xs text-kb-ink border border-kb-border rounded bg-kb-surface"
                                        />
                                      </label>
                                      <label className="space-y-1 text-xs text-kb-muted">
                                        <span className="block font-medium">Parent / Learner Email</span>
                                        <input
                                          type="email"
                                          value={editStuParentEmail}
                                          onChange={(e) => setEditStuParentEmail(e.target.value)}
                                          className="w-full px-2.5 py-1.5 text-xs text-kb-ink border border-kb-border rounded bg-kb-surface"
                                        />
                                      </label>
                                      <label className="space-y-1 text-xs text-kb-muted">
                                        <span className="block font-medium">Monthly Fee (K / ZMW)</span>
                                        <input
                                          type="number"
                                          min={0}
                                          value={editStuFee}
                                          onChange={(e) => setEditStuFee(e.target.value)}
                                          className="w-full px-2.5 py-1.5 text-xs text-kb-ink border border-kb-border rounded bg-kb-surface"
                                        />
                                      </label>
                                      <label className="space-y-1 text-xs text-kb-muted">
                                        <span className="block font-medium">Fee Status</span>
                                        <select
                                          value={editStuFeeStatus}
                                          onChange={(e) => setEditStuFeeStatus(e.target.value as FeeStatus)}
                                          className="w-full px-2.5 py-1.5 text-xs text-kb-ink border border-kb-border rounded bg-kb-surface"
                                        >
                                          <option value="Paid">Paid</option>
                                          <option value="Pending">Pending</option>
                                          <option value="Overdue">Overdue</option>
                                        </select>
                                      </label>
                                      <label className="space-y-1 text-xs text-kb-muted">
                                        <span className="block font-medium">Account Status</span>
                                        <select
                                          value={editStuStatus}
                                          onChange={(e) => setEditStuStatus(e.target.value as StudentStatus)}
                                          className="w-full px-2.5 py-1.5 text-xs text-kb-ink border border-kb-border rounded bg-kb-surface"
                                        >
                                          <option value="Active">Active</option>
                                          <option value="Trial">Trial</option>
                                          <option value="Paused">Paused</option>
                                          <option value="Disabled">Disabled</option>
                                        </select>
                                      </label>
                                      <label className="space-y-1 text-xs text-kb-muted">
                                        <span className="block font-medium">Notes / Remarks</span>
                                        <input
                                          value={editStuNotes}
                                          onChange={(e) => setEditStuNotes(e.target.value)}
                                          placeholder="Optional learner notes"
                                          className="w-full px-2.5 py-1.5 text-xs text-kb-ink border border-kb-border rounded bg-kb-surface"
                                        />
                                      </label>
                                    </div>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={actionBusy}
                                        onClick={() => void handleSaveStudentProfile(s.id)}
                                        className="px-3.5 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
                                      >
                                        {actionBusy ? 'Saving...' : 'Save Changes'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingStudentId(null)}
                                        className="px-2 py-1.5 text-xs text-kb-muted cursor-pointer"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  </div>
                                </td>
                              </tr>
                            )}
                            {isEditingSubjects && isAdmin && (
                              <tr className="bg-kb-canvas">
                                <td colSpan={7} className="px-4 py-3 space-y-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="text-xs font-semibold text-kb-ink">
                                      Paid Subjects for {s.fullName} (learner can only attend checked subjects)
                                    </span>
                                    <label className="inline-flex items-center gap-1.5 text-xs text-kb-muted cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={editSyncFee}
                                        onChange={(e) => setEditSyncFee(e.target.checked)}
                                        className="accent-[#0F4C3A]"
                                      />
                                      Auto-set monthly fee to {formatCurrency(editSubjects.length * 100)} ({editSubjects.length} × K100)
                                    </label>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {AVAILABLE_SUBJECTS.map((subj) => {
                                      const selected = editSubjects.some((x) => x.toLowerCase() === subj.toLowerCase());
                                      return (
                                        <button
                                          key={subj}
                                          type="button"
                                          onClick={() => setEditSubjects((prev) => toggleSubjectInList(prev, subj))}
                                          className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                                            selected
                                              ? 'bg-[#0F4C3A] text-white border-kb-emerald-border'
                                              : 'bg-kb-surface text-kb-muted border-kb-border hover:border-kb-emerald-border'
                                          }`}
                                        >
                                          {selected ? '✓ ' : ''}{subj}
                                        </button>
                                      );
                                    })}
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      disabled={actionBusy}
                                      onClick={() => void handleSaveStudentSubjects(s.id)}
                                      className="px-3 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] cursor-pointer"
                                    >
                                      Save Paid Subjects
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingSubjectsId(null)}
                                      className="px-2 py-1.5 text-xs text-kb-muted cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            )}
                            {isEditingDates && isAdmin && (
                              <tr className="bg-kb-canvas">
                                <td colSpan={7} className="px-4 py-3">
                                  <div className="flex flex-wrap items-end gap-3">
                                    <label className="text-xs text-kb-muted space-y-1">
                                      <span className="block font-medium">Payment Date</span>
                                      <input
                                        type="date"
                                        value={editPayDate}
                                        onChange={(e) => setEditPayDate(e.target.value)}
                                        className="px-2.5 py-1.5 text-xs text-kb-ink border border-kb-border rounded bg-kb-surface"
                                      />
                                    </label>
                                    <label className="text-xs text-kb-muted space-y-1">
                                      <span className="block font-medium">Expiry Date</span>
                                      <input
                                        type="date"
                                        value={editExpDate}
                                        onChange={(e) => setEditExpDate(e.target.value)}
                                        className="px-2.5 py-1.5 text-xs text-kb-ink border border-kb-border rounded bg-kb-surface"
                                      />
                                    </label>
                                    <button
                                      type="button"
                                      onClick={() => setEditExpDate(addDaysIso(editPayDate || todayIso(), 30))}
                                      className="px-2.5 py-1.5 text-xs font-medium border border-kb-emerald-border text-kb-emerald-text rounded bg-kb-surface hover:bg-kb-emerald-soft cursor-pointer"
                                    >
                                      +30 Days from Payment
                                    </button>
                                    <button
                                      type="button"
                                      disabled={actionBusy}
                                      onClick={() => void handleSaveStudentDates(s.id)}
                                      className="px-3 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] cursor-pointer"
                                    >
                                      Save Dates
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingDatesId(null)}
                                      className="px-2 py-1.5 text-xs text-kb-muted cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* COURSES & SCHEDULE TAB */}
          {activeTab === 'schedule' && (
            <div className="space-y-8">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-serif text-xl font-semibold text-kb-ink">Class Sessions</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowTimetableModal(true)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-kb-emerald-border/35 text-kb-emerald-text bg-kb-emerald-soft rounded-md hover:bg-kb-emerald-soft-hover cursor-pointer whitespace-nowrap"
                    >
                      <Calendar className="w-4 h-4" />
                      Timetable
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadTimetablePdf(visibleSessions, visibleCourses)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer whitespace-nowrap"
                    >
                      <Download className="w-4 h-4 text-kb-emerald-text" />
                      Download PDF
                    </button>
                    {isStaff && (
                      <button
                        type="button"
                        onClick={() => setShowSessionForm((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-4 h-4" />
                        Schedule Class
                      </button>
                    )}
                  </div>
                </div>

                {showSessionForm && isStaff && (
                  isRestrictedTutor && allowedLiveSubjects.length === 0 ? (
                    <div className="bg-kb-brass-soft border border-[#9C7125]/30 rounded-lg p-4 text-xs text-kb-brass-dark">
                      No subjects are assigned to your tutor account yet. Ask an admin to assign your subjects before scheduling classes.
                    </div>
                  ) : (
                  <form onSubmit={handleCreateSession} className="bg-kb-surface border border-kb-border rounded-lg p-6 grid sm:grid-cols-3 gap-4">
                    <input required value={sessTitle} onChange={(e) => setSessTitle(e.target.value)} placeholder="Course title" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                    <select value={allowedLiveSubjects.includes(sessSubject) ? sessSubject : allowedLiveSubjects[0]} onChange={(e) => setSessSubject(e.target.value)} className="px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface">
                      {allowedLiveSubjects.map((subj) => (
                        <option key={subj} value={subj}>{subj}</option>
                      ))}
                    </select>
                    <input value={sessTutor} onChange={(e) => setSessTutor(e.target.value)} placeholder="Tutor name" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                    <input value={sessDate} onChange={(e) => setSessDate(e.target.value)} placeholder="Day / Date (e.g. Friday)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                    <input value={sessStart} onChange={(e) => setSessStart(e.target.value)} placeholder="Start (16:30)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                    <input value={sessEnd} onChange={(e) => setSessEnd(e.target.value)} placeholder="End (18:00)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                    <select value={sessMode} onChange={(e) => setSessMode(e.target.value as ClassFormat)} className="px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface">
                      <option value="Online Live">Online Live</option>
                      <option value="Hybrid">Hybrid</option>
                      <option value="In-Center">In-Center</option>
                    </select>
                    <select value={sessProvider} onChange={(e) => setSessProvider(e.target.value as MeetingProvider)} className="px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface">
                      <option value="Jitsi Built-In">Built-In Live Video</option>
                      <option value="Zoom">Zoom</option>
                      <option value="Google Meet">Google Meet</option>
                    </select>
                    <input value={sessUrl} onChange={(e) => setSessUrl(e.target.value)} placeholder="Optional Zoom/Meet URL" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                    <div className="sm:col-span-3 flex justify-end gap-2">
                      <button type="button" onClick={() => setShowSessionForm(false)} className="px-3 py-2 text-xs text-kb-muted cursor-pointer">Cancel</button>
                      <button type="submit" disabled={actionBusy} className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer">Create Session</button>
                    </div>
                  </form>
                  )
                )}

                <div className="bg-kb-surface border border-kb-border rounded-lg divide-y divide-[#E2E5DE]">
                  {visibleSessions.length === 0 ? (
                    <p className="p-6 text-sm text-kb-muted">
                      {isRestrictedTutor && myAssignedSubjects.length === 0
                        ? 'No subjects assigned yet — ask an admin to assign your subjects.'
                        : 'No sessions scheduled for your subjects yet.'}
                    </p>
                  ) : (
                    visibleSessions.map((sess) => {
                      const allowed = canLearnerAttendSession(sess, students, isStaff);
                      const lockReason = !isStaff && !allowed ? getSessionLockReason(sess, students) : 'Not Paid';
                      const assignedToTutor = isTutorAssignedToSession(sess, myAssignedSubjects, isAdmin);
                      return (
                        <div key={sess.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-kb-ink">{sess.courseTitle}</p>
                              {!isAdmin && isStaff && myAssignedSubjects.length > 0 && assignedToTutor && (
                                <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-kb-emerald-soft text-kb-emerald-text rounded">
                                  Assigned
                                </span>
                              )}
                              {!isStaff && !allowed && (
                                <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-kb-brass-soft text-kb-brass-text border border-[#9C7125]/25 rounded">
                                  <Lock className="w-2.5 h-2.5" />
                                  {lockReason}
                                </span>
                              )}
                            </div>
                            <p className="text-xs text-kb-muted">
                              {sess.subject} · {sess.dateLabel} · {sess.startTime}–{sess.endTime} CAT · {sess.tutorName} · {sess.mode} · {sess.meetingProvider}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            {isStaff && (
                              <select
                                value={sess.status}
                                onChange={async (e) => {
                                  await updateSessionStatus(sess.id, e.target.value as SessionStatus);
                                  await onRefresh();
                                }}
                                className="text-xs border border-kb-border rounded px-2 py-1.5 bg-kb-surface"
                              >
                                <option value="Scheduled">Scheduled</option>
                                <option value="Live">Live</option>
                                <option value="Completed">Completed</option>
                                <option value="Cancelled">Cancelled</option>
                              </select>
                            )}
                            {isStaff || allowed ? (
                              <button
                                type="button"
                                onClick={() => onOpenClassroom(sess)}
                                className="px-3 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded cursor-pointer"
                              >
                                Launch Room
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openPayForSubject(sess.subject)}
                                className="px-3 py-1.5 text-xs font-semibold border border-[#9C7125]/40 text-kb-brass-text bg-kb-brass-soft rounded cursor-pointer"
                              >
                                Pay K100
                              </button>
                            )}
                            {isAdmin && !sess.id.startsWith('instant-') && sess.id !== 'preview-session' && (
                              <button
                                type="button"
                                disabled={actionBusy}
                                title="Delete session"
                                onClick={async () => {
                                  setActionBusy(true);
                                  try {
                                    await deleteClassSession(sess.id);
                                    notify(`Removed "${sess.courseTitle}".`);
                                    await onRefresh();
                                  } catch (err) {
                                    const msg = err instanceof Error ? err.message : 'Try again.';
                                    notify(`Could not delete session: ${msg}`);
                                  } finally {
                                    setActionBusy(false);
                                  }
                                }}
                                className="p-1.5 text-kb-danger-text border border-[#B42318]/25 bg-kb-danger-soft hover:bg-kb-danger-soft-alt rounded disabled:opacity-60 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <h2 className="font-serif text-xl font-semibold text-kb-ink flex items-center gap-2">
                    <BookOpen className="w-4 h-4 text-kb-emerald-text" />
                    Programs Catalog
                  </h2>
                  {isAdmin && (
                    <div className="flex items-center gap-2">
                      {courses.some((c) => c.monthlyFee !== 100) && (
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={async () => {
                            setActionBusy(true);
                            try {
                              await updateAllCourseFees(courses.map((c) => c.id), 100);
                              await onRefresh();
                              notify('All program fees updated to K100 / month.');
                            } catch {
                              notify('Could not update course fees right now.');
                            } finally {
                              setActionBusy(false);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-kb-emerald-border text-kb-emerald-text bg-kb-surface rounded-md hover:bg-kb-emerald-soft cursor-pointer whitespace-nowrap"
                        >
                          Set All to K100
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowCourseForm((v) => !v)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-4 h-4" />
                        Add Program
                      </button>
                    </div>
                  )}
                </div>

                {showCourseForm && isAdmin && (
                  <form onSubmit={handleCreateCourse} className="bg-kb-surface border border-kb-border rounded-lg p-6 grid sm:grid-cols-3 gap-4">
                    <input required value={courseTitle} onChange={(e) => setCourseTitle(e.target.value)} placeholder="Program title" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                    <select value={courseSubject} onChange={(e) => setCourseSubject(e.target.value as SubjectCategory)} className="px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface">
                      <option value="Mathematics">Mathematics</option>
                      <option value="Sciences">Sciences</option>
                      <option value="English">English</option>
                      <option value="Exam Prep">Exam Prep</option>
                      <option value="Languages">Languages</option>
                    </select>
                    <input value={courseLevel} onChange={(e) => setCourseLevel(e.target.value)} placeholder="Level (e.g. Forms 1–6, Grades 10–12 & GCE)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                    <select value={courseFormat} onChange={(e) => setCourseFormat(e.target.value as ClassFormat)} className="px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface">
                      <option value="Hybrid">Hybrid</option>
                      <option value="Online Live">Online Live</option>
                      <option value="In-Center">In-Center</option>
                    </select>
                    <input value={courseTutor} onChange={(e) => setCourseTutor(e.target.value)} placeholder="Lead tutor" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                    <input value={courseSchedule} onChange={(e) => setCourseSchedule(e.target.value)} placeholder="Weekly schedule (CAT)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                    <input type="number" min={0} value={courseFee} onChange={(e) => setCourseFee(e.target.value)} placeholder="Monthly fee (K / ZMW)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                    <input value={courseDesc} onChange={(e) => setCourseDesc(e.target.value)} placeholder="Short program summary" className="sm:col-span-2 px-3 py-2 text-sm border border-kb-border rounded-md" />
                    <div className="sm:col-span-3 flex justify-end gap-2">
                      <button type="button" onClick={() => setShowCourseForm(false)} className="px-3 py-2 text-xs text-kb-muted cursor-pointer">Cancel</button>
                      <button type="submit" disabled={actionBusy} className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer">Save Program</button>
                    </div>
                  </form>
                )}

                <div className="grid md:grid-cols-2 gap-4">
                  {visibleCourses.length === 0 ? (
                    <p className="md:col-span-2 bg-kb-surface border border-kb-border rounded-lg p-6 text-sm text-kb-muted">
                      {isRestrictedTutor && myAssignedSubjects.length === 0
                        ? 'No subjects assigned yet — ask Mr. Lovewell Moonze or Levas Kamwajo to assign your subjects.'
                        : 'No programs matched your assigned subjects.'}
                    </p>
                  ) : (
                    visibleCourses.map((c) => (
                      <div key={c.id} className="bg-kb-surface border border-kb-border rounded-lg p-5 space-y-2">
                        <p className="text-xs text-kb-muted">{c.subject} · {c.level} · {c.format}</p>
                        <h3 className="font-serif text-lg font-semibold text-kb-ink">{c.title}</h3>
                        <p className="text-xs text-kb-muted">{c.schedule} · {c.tutorName}</p>
                        <p className="font-mono text-sm font-semibold text-kb-ink tabular-nums pt-1">{formatCurrency(c.monthlyFee)} / month</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ATTENDANCE TAB */}
          {activeTab === 'attendance' && (
            <div className="space-y-6">
              {isStaff && visibleStudents.length > 0 && visibleSessions.length > 0 && (
                <section className="bg-kb-surface border border-kb-border rounded-lg p-6 space-y-4">
                  <h2 className="font-serif text-lg font-semibold text-kb-ink">Quick Roll Call ({visibleSessions[0].courseTitle})</h2>
                  <div className="divide-y divide-[#E2E5DE]">
                    {visibleStudents.map((stu) => (
                      <div key={stu.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium text-kb-ink">{stu.fullName}</p>
                          <p className="text-xs text-kb-muted">{stu.gradeLevel} · {stu.primaryCourse}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          {(['Present', 'Late', 'Absent'] as AttendanceStatus[]).map((status) => (
                            <button
                              key={status}
                              type="button"
                              disabled={actionBusy}
                              onClick={() => handleMarkAttendance(stu, visibleSessions[0], status)}
                              className="px-3 py-1 text-xs font-medium border border-kb-border rounded hover:bg-kb-emerald-soft hover:text-kb-emerald-text cursor-pointer"
                            >
                              {status}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <div className="bg-kb-surface border border-kb-border rounded-lg overflow-x-auto">
                <div className="px-5 py-3.5 border-b border-kb-border flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-serif text-base font-semibold text-kb-ink">Attendance Register</h3>
                  <button
                    type="button"
                    onClick={() => downloadAttendancePdf(visibleAttendance)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-kb-emerald-text" />
                    Download PDF
                  </button>
                </div>
                <table className="w-full text-sm text-left">
                  <thead className="bg-kb-canvas border-b border-kb-border text-xs font-medium text-kb-muted">
                    <tr>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Learner</th>
                      <th className="px-4 py-3">Class</th>
                      <th className="px-4 py-3">Source</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5DE]">
                    {visibleAttendance.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-kb-muted">
                          No attendance logs recorded yet. Online classroom check-ins and roll calls appear here.
                        </td>
                      </tr>
                    ) : (
                      visibleAttendance.map((rec) => (
                        <tr key={rec.id}>
                          <td className="px-4 py-3 font-mono text-xs text-kb-muted">{rec.dateLabel}</td>
                          <td className="px-4 py-3 font-medium text-kb-ink">{rec.studentName}</td>
                          <td className="px-4 py-3 text-kb-muted">{rec.courseTitle}</td>
                          <td className="px-4 py-3 text-kb-muted">{rec.joinedVia}</td>
                          <td className="px-4 py-3 font-medium text-kb-ink">{rec.status}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* GRADES TAB */}
          {activeTab === 'grades' && (
            <div className="space-y-5">
              <ClassReportCardsPanel
                students={visibleStudents}
                assessments={visibleAssessments}
                attendance={attendance}
                courses={courses}
                sessions={sessions}
                isStaff={isStaff}
                isAdmin={isAdmin}
                currentUserId={profile.uid}
                schools={schools}
                onAddSchool={onAddSchool}
                onOpenSchool={onOpenSchool}
                onOpenReport={(student, rankInfo, filteredGrades) => {
                  setReportRankInfo(rankInfo);
                  setReportGradesOverride(filteredGrades);
                  setReportStudent(student);
                }}
                onSaved={async (msg) => {
                  await onRefresh();
                  notify(msg);
                }}
                onError={(msg) => notify(msg)}
              />

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <h3 className="text-sm font-semibold text-kb-ink">Individual Assessment Log</h3>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => downloadGradesPdf(visibleAssessments)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-kb-emerald-text" />
                    Download PDF
                  </button>
                  {isStaff && (
                    <button
                      type="button"
                      onClick={() => setShowGradeForm((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer"
                    >
                      <Plus className="w-4 h-4" />
                      Record Assessment
                    </button>
                  )}
                </div>
              </div>

              {showGradeForm && isStaff && (
                <form onSubmit={handleCreateGrade} className="bg-kb-surface border border-kb-border rounded-lg p-6 grid sm:grid-cols-3 gap-4">
                  <select value={gradeStudentId} onChange={(e) => setGradeStudentId(e.target.value)} className="px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface">
                    {visibleStudents.map((s) => (
                      <option key={s.id} value={s.id}>{s.fullName}</option>
                    ))}
                  </select>
                  <input required value={gradeTitle} onChange={(e) => setGradeTitle(e.target.value)} placeholder="Assessment title" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input value={gradeLabel} onChange={(e) => setGradeLabel(e.target.value)} placeholder="ECZ Grade (e.g. 1 – Distinction)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input type="number" min={0} value={gradeScore} onChange={(e) => setGradeScore(e.target.value)} placeholder="Score" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input type="number" min={1} value={gradeMax} onChange={(e) => setGradeMax(e.target.value)} placeholder="Max score" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input value={gradeFeedback} onChange={(e) => setGradeFeedback(e.target.value)} placeholder="Tutor feedback note" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <div className="sm:col-span-3 flex justify-end gap-2">
                    <button type="button" onClick={() => setShowGradeForm(false)} className="px-3 py-2 text-xs text-kb-muted cursor-pointer">Cancel</button>
                    <button type="submit" disabled={actionBusy} className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer">Save Grade</button>
                  </div>
                </form>
              )}

              <div className="bg-kb-surface border border-kb-border rounded-lg divide-y divide-[#E2E5DE]">
                {visibleAssessments.length === 0 ? (
                  <p className="p-6 text-sm text-kb-muted">No assessment scores logged for your subjects yet.</p>
                ) : (
                  visibleAssessments.map((a) => (
                    <div key={a.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-xs text-kb-muted">{a.studentName} · {a.courseTitle} · {a.gradeLabel}</p>
                        <h3 className="text-sm font-semibold text-kb-ink">{a.title}</h3>
                        <p className="text-xs text-kb-muted">{a.feedback}</p>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <div className="font-mono text-lg font-semibold text-kb-emerald-text tabular-nums">
                          {a.score} / {a.maxScore}
                        </div>
                        {(isAdmin || (isStaff && a.authorUid === profile.uid)) &&
                          (confirmDeleteAssessmentId === a.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={async () => {
                                  setActionBusy(true);
                                  try {
                                    await deleteAssessment(a.id);
                                    setConfirmDeleteAssessmentId(null);
                                    await onRefresh();
                                    notify(`Deleted result "${a.title}" for ${a.studentName}.`);
                                  } catch {
                                    notify('Could not delete result.');
                                  } finally {
                                    setActionBusy(false);
                                  }
                                }}
                                className="px-2.5 py-1 text-xs font-semibold rounded bg-[#B42318] text-white hover:bg-[#912018] disabled:opacity-60 cursor-pointer"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteAssessmentId(null)}
                                className="px-2 py-1 text-xs text-kb-muted hover:text-kb-ink cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteAssessmentId(a.id)}
                              aria-label={`Delete ${a.title} for ${a.studentName}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium border border-[#B42318]/30 rounded bg-kb-danger-soft-alt text-kb-danger-text hover:opacity-90 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              Delete
                            </button>
                          ))}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* FEES & MOBILE MONEY TAB */}
          {activeTab === 'fees' && (
            <div className="space-y-6">
              {/* Mobile Money Payment Instructions */}
              <section className="bg-kb-surface border border-kb-border rounded-lg p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-kb-emerald-text">Zambia Mobile Money Payments</p>
                    <h2 className="font-serif text-xl font-semibold text-kb-ink">
                      Pay tuition via MTN MoMo, Airtel Money, or Zamtel Kwacha
                    </h2>
                    <p className="text-sm text-kb-muted">
                      Send fees to <strong className="text-kb-ink">{CENTER_CONTACT.founderFullName}</strong> on{' '}
                      <span className="font-mono font-semibold text-kb-ink">{CENTER_CONTACT.phoneDisplay}</span>{' '}
                      (KingsBridge Tuition Center — Monze), then submit your transaction ID below to receive an official receipt.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPayForm((v) => !v)}
                    className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Submit Payment Ref
                  </button>
                </div>

                <div className="grid sm:grid-cols-3 gap-4 pt-2 border-t border-kb-border text-xs text-kb-muted">
                  <div>
                    <p className="font-semibold text-kb-ink">MTN MoMo (*115#)</p>
                    <p className="mt-1">Send Money → Mobile Number → <span className="font-mono">{CENTER_CONTACT.phoneDisplay}</span> · Reference: Learner&apos;s name</p>
                  </div>
                  <div>
                    <p className="font-semibold text-kb-ink">Airtel Money (*115#)</p>
                    <p className="mt-1">Send Money → <span className="font-mono">{CENTER_CONTACT.phoneDisplay}</span> · Confirm name: Lovewell Moonze</p>
                  </div>
                  <div>
                    <p className="font-semibold text-kb-ink">Confirm on WhatsApp</p>
                    <p className="mt-1">
                      <a
                        href={
                          lastPaymentWaUrl ||
                          buildWhatsAppUrl(
                            `Hello ${CENTER_CONTACT.founderFullName}, I have sent tuition fees (K100/month) for KingsBridge Tuition Center via Mobile Money. Here is my payment reference:`,
                          )
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-kb-emerald-text underline underline-offset-4"
                      >
                        {lastPaymentWaUrl ? 'Open Last Proof on WhatsApp' : 'Send Proof via WhatsApp'}
                      </a>
                    </p>
                  </div>
                </div>
              </section>

              {showPayForm && (
                <form onSubmit={handleSubmitPayment} className="bg-kb-surface border border-kb-border rounded-lg p-6 grid sm:grid-cols-3 gap-4">
                  <select
                    value={payInvoiceId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setPayInvoiceId(nextId);
                      const matched = invoices.find((i) => i.id === nextId);
                      if (matched) setPayAmount(String(matched.amount));
                    }}
                    className="px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface"
                  >
                    {invoices.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.studentName} — {i.periodLabel} ({formatCurrency(i.amount)})
                      </option>
                    ))}
                    <option value="invoice-manual">General Tuition Deposit</option>
                  </select>
                  <select
                    value={paySubject}
                    onChange={(e) => setPaySubject(e.target.value)}
                    className="px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface"
                  >
                    <option value="">Subject (optional)</option>
                    {AVAILABLE_SUBJECTS.map((subj) => (
                      <option key={subj} value={subj}>{subj}</option>
                    ))}
                  </select>
                  <select value={payNetwork} onChange={(e) => setPayNetwork(e.target.value as MobileMoneyNetwork)} className="px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface">
                    <option value="MTN MoMo">MTN MoMo</option>
                    <option value="Airtel Money">Airtel Money</option>
                    <option value="Zamtel Kwacha">Zamtel Kwacha</option>
                  </select>
                  <input required value={payPhone} onChange={(e) => setPayPhone(e.target.value)} placeholder="Sender number (+260...)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input required value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="SMS Transaction ID / Ref" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input type="number" min={1} required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} placeholder="Amount (K)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <div className="sm:col-span-3 flex justify-end gap-2">
                    <button type="button" onClick={() => setShowPayForm(false)} className="px-3 py-2 text-xs text-kb-muted cursor-pointer">Cancel</button>
                    <button type="submit" disabled={actionBusy} className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer">Submit Receipt</button>
                  </div>
                </form>
              )}

              {isAdmin && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowInvoiceForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Issue Invoice
                  </button>
                </div>
              )}

              {showInvoiceForm && isAdmin && (
                <form onSubmit={handleCreateInvoice} className="bg-kb-surface border border-kb-border rounded-lg p-6 grid sm:grid-cols-4 gap-4">
                  <select value={invStudentId} onChange={(e) => setInvStudentId(e.target.value)} className="px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface">
                    {students.map((s) => (
                      <option key={s.id} value={s.id}>{s.fullName}</option>
                    ))}
                  </select>
                  <input required value={invPeriod} onChange={(e) => setInvPeriod(e.target.value)} placeholder="Term / Month" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input type="number" min={0} value={invAmount} onChange={(e) => setInvAmount(e.target.value)} placeholder="Amount (K / ZMW)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input type="date" value={invDueDate} onChange={(e) => setInvDueDate(e.target.value)} className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <div className="sm:col-span-4 flex justify-end gap-2">
                    <button type="button" onClick={() => setShowInvoiceForm(false)} className="px-3 py-2 text-xs text-kb-muted cursor-pointer">Cancel</button>
                    <button type="submit" disabled={actionBusy} className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer">Create Invoice</button>
                  </div>
                </form>
              )}

              {/* Invoices Table */}
              <div className="bg-kb-surface border border-kb-border rounded-lg overflow-x-auto">
                <div className="px-5 py-3.5 border-b border-kb-border flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-serif text-base font-semibold text-kb-ink">Tuition Invoices</h3>
                  <button
                    type="button"
                    onClick={() => downloadInvoicesPdf(invoices)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-kb-emerald-text" />
                    Download PDF
                  </button>
                </div>
                <table className="w-full text-sm text-left">
                  <thead className="bg-kb-canvas border-b border-kb-border text-xs font-medium text-kb-muted">
                    <tr>
                      <th className="px-4 py-3">Learner</th>
                      <th className="px-4 py-3">Period</th>
                      <th className="px-4 py-3">Due Date</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5DE]">
                    {invoices.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-kb-muted">No invoices issued yet.</td>
                      </tr>
                    ) : (
                      invoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-4 py-3 font-medium text-kb-ink">{inv.studentName}</td>
                          <td className="px-4 py-3 text-kb-muted">{inv.periodLabel}</td>
                          <td className="px-4 py-3 font-mono text-xs text-kb-muted tabular-nums">{inv.dueDate}</td>
                          <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">{formatCurrency(inv.amount)}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              {isAdmin ? (
                                <select
                                  value={inv.status}
                                  onChange={async (e) => {
                                    await updateInvoiceStatus(inv.id, e.target.value as FeeStatus);
                                    await onRefresh();
                                    notify('Invoice status updated.');
                                  }}
                                  className="text-xs border border-kb-border rounded px-2 py-1 bg-kb-surface"
                                >
                                  <option value="Paid">Paid</option>
                                  <option value="Pending">Pending</option>
                                  <option value="Overdue">Overdue</option>
                                </select>
                              ) : (
                                <span className="text-xs font-medium text-kb-ink">{inv.status}</span>
                              )}
                              {isAdmin && inv.status !== 'Paid' && (
                                <a
                                  href={`https://wa.me/?text=${encodeURIComponent(
                                    `Friendly reminder from KingsBridge Tuition Center (Monze): Tuition for ${inv.studentName} (${inv.periodLabel}) is ${formatCurrency(inv.amount)} due ${inv.dueDate}. Pay via MTN MoMo / Airtel Money to ${CENTER_CONTACT.phoneDisplay}.`,
                                  )}`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-xs font-medium text-kb-emerald-text hover:underline whitespace-nowrap"
                                >
                                  Remind
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Submitted Mobile Money Receipts */}
              <div className="bg-kb-surface border border-kb-border rounded-lg overflow-x-auto">
                <div className="px-5 py-4 border-b border-kb-border flex flex-wrap items-center justify-between gap-3">
                  <h3 className="font-serif text-base font-semibold text-kb-ink">Mobile Money Payment Receipts</h3>
                  <button
                    type="button"
                    onClick={() => downloadReceiptsPdf(payments)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-kb-emerald-text" />
                    Download PDF
                  </button>
                </div>
                <table className="w-full text-sm text-left">
                  <thead className="bg-kb-canvas border-b border-kb-border text-xs font-medium text-kb-muted">
                    <tr>
                      <th className="px-4 py-3">Receipt No.</th>
                      <th className="px-4 py-3">Learner</th>
                      <th className="px-4 py-3">Network</th>
                      <th className="px-4 py-3">Reference</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Receipt</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5DE]">
                    {payments.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-6 text-center text-kb-muted text-xs">
                          No Mobile Money references submitted yet.
                        </td>
                      </tr>
                    ) : (
                      payments.map((p) => (
                        <tr key={p.id}>
                          <td className="px-4 py-3 font-mono text-xs text-kb-ink">{p.receiptNumber}</td>
                          <td className="px-4 py-3 font-medium text-kb-ink">{p.studentName}</td>
                          <td className="px-4 py-3 text-kb-muted">{p.network}</td>
                          <td className="px-4 py-3 font-mono text-xs text-kb-muted">{p.reference}</td>
                          <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">{formatCurrency(p.amount)}</td>
                          <td className="px-4 py-3">
                            {isAdmin && p.status === 'Submitted' ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      const matchedStudent = findStudentForPayment(p);
                                      const unlock = matchedStudent
                                        ? buildStudentUnlockForPayment(p, matchedStudent)
                                        : undefined;
                                      const res = await verifyMobileMoneyPayment(
                                        p.id,
                                        p.invoiceId,
                                        'Verified',
                                        unlock,
                                      );
                                      await onRefresh();
                                      if (res.studentUpdated && matchedStudent && unlock) {
                                        const subjNote =
                                          unlock.paidSubjects.length > 0
                                            ? ` (${unlock.paidSubjects.join(', ')})`
                                            : '';
                                        notify(
                                          `Payment verified and ${matchedStudent.fullName} unlocked${subjNote}.`,
                                        );
                                      } else {
                                        notify(
                                          'Payment verified and invoice marked Paid. Check the Students tab to confirm paid subjects.',
                                        );
                                      }
                                    } catch {
                                      notify('Could not verify payment right now.');
                                    }
                                  }}
                                  className="px-2 py-1 text-xs font-semibold bg-[#0F4C3A] text-white rounded cursor-pointer"
                                >
                                  Verify
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      await verifyMobileMoneyPayment(p.id, p.invoiceId, 'Rejected');
                                      await onRefresh();
                                      notify('Payment marked Rejected.');
                                    } catch {
                                      notify('Could not reject payment right now.');
                                    }
                                  }}
                                  className="px-2 py-1 text-xs border border-kb-border text-kb-danger-text rounded cursor-pointer"
                                >
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`text-xs font-medium ${
                                    p.status === 'Rejected' ? 'text-kb-danger-text' : 'text-kb-emerald-text'
                                  }`}
                                >
                                  {p.status}
                                </span>
                                {isAdmin && p.status === 'Verified' && (() => {
                                  const syncInfo = paymentNeedsAccessSync(p);
                                  if (!syncInfo) return null;
                                  return (
                                    <button
                                      type="button"
                                      disabled={actionBusy}
                                      onClick={async () => {
                                        setActionBusy(true);
                                        try {
                                          const unlock = buildStudentUnlockForPayment(p, syncInfo.student);
                                          await verifyMobileMoneyPayment(p.id, p.invoiceId, 'Verified', unlock);
                                          await onRefresh();
                                          const subjNote =
                                            unlock.paidSubjects.length > 0
                                              ? ` (${unlock.paidSubjects.join(', ')})`
                                              : '';
                                          notify(`Access synced for ${syncInfo.student.fullName}${subjNote}.`);
                                        } catch {
                                          notify('Could not sync student access right now.');
                                        } finally {
                                          setActionBusy(false);
                                        }
                                      }}
                                      className="px-2 py-0.5 text-[10px] font-semibold bg-kb-brass-soft text-kb-brass-text border border-[#9C7125]/35 rounded hover:bg-kb-brass-soft-hover cursor-pointer whitespace-nowrap"
                                    >
                                      Sync Access
                                    </button>
                                  );
                                })()}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() => setActiveReceipt(p)}
                              className="inline-flex items-center gap-1 text-xs font-medium text-kb-emerald-text hover:underline cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Print
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* RESOURCES TAB */}
          {activeTab === 'resources' && (
            <div className="space-y-5">
              {isStaff && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowResourceForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    Add Resource
                  </button>
                </div>
              )}

              {showResourceForm && isStaff && (
                <form onSubmit={handleCreateResource} className="bg-kb-surface border border-kb-border rounded-lg p-6 grid sm:grid-cols-2 gap-4">
                  <input required value={resTitle} onChange={(e) => setResTitle(e.target.value)} placeholder="Resource title" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input value={resCourse} onChange={(e) => setResCourse(e.target.value)} placeholder="Course title" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <select value={resKind} onChange={(e) => setResKind(e.target.value as ResourceKind)} className="px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface">
                    <option value="Worksheet">Worksheet</option>
                    <option value="Lesson Notes">Lesson Notes</option>
                    <option value="Recording">Recording</option>
                    <option value="Past Paper">Past Paper</option>
                  </select>
                  <input value={resUrl} onChange={(e) => setResUrl(e.target.value)} placeholder="External URL (optional)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input value={resSummary} onChange={(e) => setResSummary(e.target.value)} placeholder="Short summary" className="sm:col-span-2 px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <div className="sm:col-span-2 flex justify-end gap-2">
                    <button type="button" onClick={() => setShowResourceForm(false)} className="px-3 py-2 text-xs text-kb-muted cursor-pointer">Cancel</button>
                    <button type="submit" disabled={actionBusy} className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer">Publish</button>
                  </div>
                </form>
              )}

              <div className="grid md:grid-cols-2 gap-4">
                {visibleResources.length === 0 ? (
                  <p className="text-sm text-kb-muted">
                    {isRestrictedTutor && myAssignedSubjects.length === 0
                      ? 'No subjects assigned yet — ask Mr. Lovewell Moonze or Levas Kamwajo to assign your subjects.'
                      : 'No handouts or recordings published for your subjects yet.'}
                  </p>
                ) : (
                  visibleResources.map((res) => (
                    <div key={res.id} className="bg-kb-surface border border-kb-border rounded-lg p-5 flex items-start justify-between gap-4">
                      <div className="space-y-1">
                        <p className="text-xs text-kb-muted">{res.kind} · {res.courseTitle}</p>
                        <h3 className="text-sm font-semibold text-kb-ink">{res.title}</h3>
                        <p className="text-xs text-kb-muted leading-relaxed">{res.summary}</p>
                        {res.url && (
                          <a href={res.url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-kb-emerald-text underline underline-offset-4 inline-block pt-1">
                            Open Resource
                          </a>
                        )}
                      </div>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteResource(res.id);
                            await onRefresh();
                          }}
                          className="text-kb-muted hover:text-kb-danger-text p-1 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* TUTOR OVERSIGHT TAB (Directors, Coordinators, HoDs & Senior Tutors with oversight_tutors) */}
          {activeTab === 'oversight' && isStaff && hasPerm('oversight_tutors') && (
            <div className="space-y-6">
              <div className="bg-kb-surface border border-kb-border rounded-lg p-6 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="font-serif text-lg font-semibold text-kb-ink">
                    Tutor Work Oversight
                  </h2>
                  <p className="text-sm text-kb-muted">
                    Monitor classes, attendance logs, assessments, and published resources across all tutors. Available to your position ({roleLabel}).
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-kb-emerald-text">
                  <span>{sessions.length} classes</span>
                  <span>·</span>
                  <span>{attendance.length} attendance</span>
                  <span>·</span>
                  <span>{assessments.length} grades</span>
                  <span>·</span>
                  <span>{resources.length} resources</span>
                </div>
              </div>

              {oversightGroups.length === 0 ? (
                <div className="bg-kb-surface border border-kb-border rounded-lg p-6 text-sm text-kb-muted">
                  No tutor classes or resources have been logged yet.
                </div>
              ) : (
                <div className="bg-kb-surface border border-kb-border rounded-lg divide-y divide-[#E2E5DE]">
                  {oversightGroups.map((grp) => {
                    const expanded = oversightTutorId === grp.id;
                    return (
                      <div key={grp.id} className="p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-kb-ink">{grp.name}</p>
                              <span className="px-2 py-0.5 text-[10px] font-semibold bg-kb-emerald-soft text-kb-emerald-text rounded">
                                {grp.position}
                              </span>
                            </div>
                            <p className="text-xs text-kb-muted font-mono tabular-nums">
                              {grp.sessions.length} classes · {grp.attendance.length} attendance · {grp.assessments.length} grades · {grp.resources.length} resources
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setOversightTutorId(expanded ? null : grp.id)}
                            className="px-3 py-1.5 text-xs font-semibold border border-kb-emerald-border text-kb-emerald-text rounded hover:bg-kb-emerald-soft cursor-pointer"
                          >
                            {expanded ? 'Hide Details' : 'Inspect Work'}
                          </button>
                        </div>

                        {expanded && (
                          <div className="grid md:grid-cols-3 gap-3 bg-kb-canvas border border-kb-border rounded-md p-3 text-xs">
                            <div className="space-y-2">
                              <p className="font-semibold text-kb-ink">Classes ({grp.sessions.length})</p>
                              {grp.sessions.length === 0 ? (
                                <p className="text-kb-muted">No classes scheduled yet.</p>
                              ) : (
                                grp.sessions.map((s) => (
                                  <div key={s.id} className="bg-kb-surface border border-kb-border rounded p-2 space-y-1">
                                    <p className="font-medium text-kb-ink">{s.courseTitle}</p>
                                    <p className="text-kb-muted">{s.dateLabel} · {s.startTime}–{s.endTime} · {s.status}</p>
                                    <button
                                      type="button"
                                      onClick={() => onOpenClassroom(s)}
                                      className="text-kb-emerald-text font-semibold underline cursor-pointer"
                                    >
                                      Join / Monitor Room
                                    </button>
                                  </div>
                                ))
                              )}
                            </div>
                            <div className="space-y-2">
                              <p className="font-semibold text-kb-ink">Grades Entered ({grp.assessments.length})</p>
                              {grp.assessments.length === 0 ? (
                                <p className="text-kb-muted">No tutor-linked assessments recorded yet.</p>
                              ) : (
                                grp.assessments.map((a) => (
                                  <div key={a.id} className="bg-kb-surface border border-kb-border rounded p-2">
                                    <p className="font-medium text-kb-ink">{a.studentName}: {a.score}/{a.maxScore}</p>
                                    <p className="text-kb-muted">{a.title} · {a.gradeLabel}</p>
                                  </div>
                                ))
                              )}
                            </div>
                            <div className="space-y-2">
                              <p className="font-semibold text-kb-ink">Resources ({grp.resources.length})</p>
                              {grp.resources.length === 0 ? (
                                <p className="text-kb-muted">No resources published yet.</p>
                              ) : (
                                grp.resources.map((r) => (
                                  <div key={r.id} className="bg-kb-surface border border-kb-border rounded p-2 flex items-start justify-between gap-2">
                                    <div>
                                      <p className="font-medium text-kb-ink">{r.title}</p>
                                      <p className="text-kb-muted">{r.kind} · {r.courseTitle}</p>
                                    </div>
                                    {isAdmin && (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await deleteResource(r.id);
                                          await onRefresh();
                                          notify('Resource removed.');
                                        }}
                                        className="text-kb-muted hover:text-kb-danger-text p-0.5 cursor-pointer"
                                        aria-label={`Delete ${r.title}`}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    )}
                                  </div>
                                ))
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* INQUIRIES TAB (Admin with manage_inquiries) */}
          {activeTab === 'inquiries' && isAdmin && hasPerm('manage_inquiries') && (
            <div className="bg-kb-surface border border-kb-border rounded-lg divide-y divide-[#E2E5DE]">
              {inquiries.length === 0 ? (
                <p className="p-6 text-sm text-kb-muted">No trial-class inquiries submitted yet.</p>
              ) : (
                inquiries.map((inq) => (
                  <div key={inq.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-xs text-kb-muted">
                        {inq.gradeLevel} · {inq.subjectInterest} · {inq.preferredMode}
                      </p>
                      <h3 className="text-sm font-semibold text-kb-ink">
                        {inq.parentName} (for {inq.studentName})
                      </h3>
                      <p className="text-xs text-kb-muted">
                        {inq.email}{inq.phone ? ` · ${inq.phone}` : ''}
                      </p>
                      {inq.message && <p className="text-sm text-kb-ink pt-1">{inq.message}</p>}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {inq.phone && (
                        <a
                          href={buildWhatsAppUrl(
                            `Hello ${inq.parentName}, thank you for contacting KingsBridge Tuition Center Monze regarding ${inq.studentName} (${inq.subjectInterest}). This is ${CENTER_CONTACT.founderFullName}.`,
                            inq.phone,
                          )}
                          target="_blank"
                          rel="noreferrer"
                          className="px-3 py-1.5 text-xs font-semibold border border-kb-emerald-border text-kb-emerald-text rounded hover:bg-kb-emerald-soft whitespace-nowrap"
                        >
                          WhatsApp
                        </a>
                      )}
                      <select
                        value={inq.status}
                        onChange={async (e) => {
                          await updateInquiryStatus(inq.id, e.target.value as InquiryStatus);
                          await onRefresh();
                          notify('Inquiry status updated.');
                        }}
                        className="text-xs border border-kb-border rounded px-2.5 py-1.5 bg-kb-surface"
                      >
                        <option value="New">New</option>
                        <option value="Contacted">Contacted</option>
                        <option value="Booked">Booked</option>
                        <option value="Enrolled">Enrolled</option>
                      </select>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {/* DIRECTORS, POSITIONS & TUTORS TAB (Admin with manage_staff) */}
          {activeTab === 'tutors' && isAdmin && hasPerm('manage_staff') && (
            <div className="space-y-6">
              {/* Quick Positions & Roles Guide */}
              <div className="bg-kb-surface border border-kb-border rounded-lg p-6 space-y-4">
                <div>
                  <h2 className="font-serif text-lg font-semibold text-kb-ink">
                    Positions &amp; Roles Directory
                  </h2>
                  <p className="text-sm text-kb-muted">
                    Select a leadership or tutor position below to add someone with that title and pre-filled role permissions—or customize the title and permissions inside the form.
                  </p>
                </div>
                <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-3">
                  {ADMIN_POSITION_PRESETS.slice(0, 4).map((preset) => (
                    <div key={preset.title} className="bg-kb-canvas border border-kb-border rounded-md p-3 flex flex-col justify-between gap-2">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-kb-emerald-text">{preset.title}</p>
                        <p className="text-[11px] text-kb-muted leading-relaxed">{preset.summary}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          handleSelectAdminPreset(preset.title);
                          setShowAdminForm(true);
                          setShowTutorForm(false);
                        }}
                        className="self-start text-[11px] font-semibold text-kb-emerald-text underline underline-offset-4 cursor-pointer"
                      >
                        + Add {preset.title}
                      </button>
                    </div>
                  ))}
                </div>
                <div className="grid sm:grid-cols-3 gap-3 pt-1">
                  {ADMIN_POSITION_PRESETS.slice(4).map((preset) => (
                    <div key={preset.title} className="bg-kb-canvas border border-kb-border rounded-md p-3 flex flex-col justify-between gap-2">
                      <div className="space-y-1">
                        <p className="text-xs font-semibold text-kb-ink">{preset.title}</p>
                        <p className="text-[11px] text-kb-muted leading-relaxed">{preset.summary}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          handleSelectAdminPreset(preset.title);
                          setShowAdminForm(true);
                          setShowTutorForm(false);
                        }}
                        className="self-start text-[11px] font-semibold text-kb-emerald-text underline underline-offset-4 cursor-pointer"
                      >
                        + Add {preset.title}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Directors & Administrators Section */}
              <div className="space-y-4">
                <div className="bg-kb-surface border border-kb-border rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h2 className="font-serif text-lg font-semibold text-kb-ink flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-kb-emerald-text" />
                      Directors, Admins &amp; Leadership Roles
                    </h2>
                    <p className="text-sm text-kb-muted">
                      Add a Director, Deputy Director, Academic Coordinator, Head of Department, Bursar, Registrar, or custom position—with customizable roles and optional Email &amp; Password login.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAdminForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    Add Director / Admin
                  </button>
                </div>

                {createdAdminLoginInfo && (
                  <div className="bg-kb-emerald-soft border border-kb-emerald-border/30 rounded-lg p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h3 className="font-serif text-base font-semibold text-kb-ink">
                          {createdAdminLoginInfo.position} Login Created for {createdAdminLoginInfo.fullName}
                        </h3>
                        <p className="text-xs text-kb-muted">
                          Share these credentials now—for security, the password is not saved anywhere after you close this box.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setCreatedAdminLoginInfo(null)}
                        className="text-xs font-medium text-kb-muted hover:text-kb-ink cursor-pointer"
                      >
                        Hide &amp; Clear
                      </button>
                    </div>
                    <div className="bg-kb-surface border border-kb-border rounded-md px-4 py-3 text-xs space-y-1 font-mono text-kb-ink">
                      <p><span className="text-kb-muted">Position:</span> {createdAdminLoginInfo.position}</p>
                      <p><span className="text-kb-muted">Email:</span> {createdAdminLoginInfo.email}</p>
                      <p><span className="text-kb-muted">Temporary Password:</span> {createdAdminLoginInfo.password}</p>
                      <p><span className="text-kb-muted">Roles:</span> {createdAdminLoginInfo.roles}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`https://wa.me/?text=${encodeURIComponent(
                          `KingsBridge Tuition Center ${createdAdminLoginInfo.position} Login for ${createdAdminLoginInfo.fullName}\nWebsite: ${window.location.origin}\nEmail: ${createdAdminLoginInfo.email}\nPassword: ${createdAdminLoginInfo.password}\nRoles: ${createdAdminLoginInfo.roles}\n\nTap Sign In / Portal and enter your email and password.`,
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3.5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C]"
                      >
                        Send Login on WhatsApp
                      </a>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(
                            `Position: ${createdAdminLoginInfo.position}\nEmail: ${createdAdminLoginInfo.email}\nPassword: ${createdAdminLoginInfo.password}\nRoles: ${createdAdminLoginInfo.roles}`,
                          );
                          notify('Login details copied.');
                        }}
                        className="px-3.5 py-2 text-xs font-medium border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-canvas cursor-pointer"
                      >
                        Copy Details
                      </button>
                    </div>
                  </div>
                )}

                {showAdminForm && (
                  <form onSubmit={handleInviteAdmin} className="bg-kb-surface border border-kb-border rounded-lg p-6 space-y-4">
                    <div className="grid sm:grid-cols-2 gap-4">
                      <input required value={adminName} onChange={(e) => setAdminName(e.target.value)} placeholder="Full name *" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                      <input required type="email" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} placeholder="Email address *" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                      <div className="space-y-1">
                        <label className="text-[11px] font-semibold text-kb-muted">Position *</label>
                        <select
                          value={adminPositionPreset}
                          onChange={(e) => handleSelectAdminPreset(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface"
                        >
                          {ADMIN_POSITION_PRESETS.map((preset) => (
                            <option key={preset.title} value={preset.title}>
                              {preset.title}
                            </option>
                          ))}
                          <option value="Custom">Custom Position...</option>
                        </select>
                      </div>
                      {adminPositionPreset === 'Custom' ? (
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-kb-muted">Custom Position Title *</label>
                          <input
                            required
                            value={adminCustomPosition}
                            onChange={(e) => setAdminCustomPosition(e.target.value)}
                            placeholder="e.g. Operations Manager, Exam Officer"
                            className="w-full px-3 py-2 text-sm border border-kb-border rounded-md"
                          />
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-kb-muted">Phone (+260...)</label>
                          <input value={adminPhone} onChange={(e) => setAdminPhone(e.target.value)} placeholder="Phone (+260...)" className="w-full px-3 py-2 text-sm border border-kb-border rounded-md" />
                        </div>
                      )}
                      {adminPositionPreset === 'Custom' && (
                        <input value={adminPhone} onChange={(e) => setAdminPhone(e.target.value)} placeholder="Phone (+260...)" className="sm:col-span-2 px-3 py-2 text-sm border border-kb-border rounded-md" />
                      )}
                    </div>

                    <div className="border-t border-kb-border pt-3 space-y-2">
                      <p className="text-xs font-semibold text-kb-ink">Assign Role &amp; Responsibilities</p>
                      <div className="grid sm:grid-cols-2 gap-2">
                        {STAFF_PERMISSION_OPTIONS.map((perm) => {
                          const checked = adminPermissions.includes(perm.id);
                          return (
                            <label
                              key={perm.id}
                              className={`flex items-start gap-2.5 p-2.5 rounded-md border text-xs cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-kb-emerald-soft border-kb-emerald-border/35 text-kb-ink'
                                  : 'bg-kb-canvas border-kb-border text-kb-muted'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => setAdminPermissions((prev) => togglePermissionInList(prev, perm.id))}
                                className="mt-0.5 accent-[#0F4C3A]"
                              />
                              <span>
                                <span className="font-semibold block">{perm.label}</span>
                                <span className="text-[11px] text-kb-muted">{perm.description}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>

                    <div className="border-t border-kb-border pt-3 space-y-3">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-kb-ink cursor-pointer">
                        <input
                          type="checkbox"
                          checked={adminCreateLogin}
                          onChange={(e) => setAdminCreateLogin(e.target.checked)}
                          className="accent-[#0F4C3A]"
                        />
                        Create portal login (Email &amp; Password)
                      </label>
                      {adminCreateLogin ? (
                        <div className="grid sm:grid-cols-3 gap-3">
                          <input
                            type="text"
                            value={adminLoginPassword}
                            onChange={(e) => setAdminLoginPassword(e.target.value)}
                            placeholder="Temporary password (min 8 chars)"
                            minLength={8}
                            required={adminCreateLogin}
                            className="sm:col-span-2 px-3 py-2 text-sm font-mono border border-kb-border rounded-md"
                          />
                          <button
                            type="button"
                            onClick={generateAdminTempPassword}
                            className="px-3 py-2 text-xs font-medium border border-kb-emerald-border text-kb-emerald-text rounded-md hover:bg-kb-emerald-soft cursor-pointer"
                          >
                            Generate Password
                          </button>
                        </div>
                      ) : (
                        <p className="text-xs text-kb-muted">
                          Leave unchecked if this person will sign in with their verified Google account.
                        </p>
                      )}
                    </div>

                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setShowAdminForm(false)} className="px-3 py-2 text-xs text-kb-muted cursor-pointer">Cancel</button>
                      <button type="submit" disabled={actionBusy} className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer">
                        {actionBusy
                          ? 'Saving...'
                          : adminCreateLogin
                            ? `Create ${adminPositionPreset === 'Custom' ? adminCustomPosition.trim() || 'Position' : adminPositionPreset} & Login`
                            : `Save ${adminPositionPreset === 'Custom' ? adminCustomPosition.trim() || 'Position' : adminPositionPreset}`}
                      </button>
                    </div>
                  </form>
                )}

                <div className="bg-kb-surface border border-kb-border rounded-lg divide-y divide-[#E2E5DE]">
                  <div className="px-5 py-3 bg-kb-canvas border-b border-kb-border">
                    <h3 className="text-xs font-semibold text-kb-muted">Authorized Directors &amp; Leadership Team</h3>
                  </div>
                  <div className="p-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-kb-ink">{CENTER_CONTACT.founderFullName}</p>
                        <span className="px-2 py-0.5 text-[10px] font-semibold bg-[#0F4C3A] text-white rounded">
                          Director / Super Admin
                        </span>
                      </div>
                      <p className="text-xs text-kb-muted">
                        {DIRECTOR_EMAIL} · {CENTER_CONTACT.phoneDisplay} · Full Super Admin access to every tutor&apos;s work, staff, learners, billing &amp; website
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-kb-emerald-text">Super Admin</span>
                  </div>
                  <div className="p-4 flex flex-wrap items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-kb-ink">Levas Kamwajo</p>
                        <span className="px-2 py-0.5 text-[10px] font-semibold bg-[#0F4C3A] text-white rounded">
                          Super Admin / Developer
                        </span>
                      </div>
                      <p className="text-xs text-kb-muted">
                        {ADMIN_EMAIL} · Full Super Admin access to every tutor&apos;s work, staff, learners, billing &amp; website
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-kb-emerald-text">Super Admin</span>
                  </div>
                  {adminInvites.map((a) => {
                    const isEditingAdmin = editingAdminRoleId === a.id;
                    const posLabel = a.position || 'Director / Admin';
                    const roleIds = a.permissions || ADMIN_POSITION_PRESETS[0].defaultPermissions;
                    return (
                      <div key={a.id} className="p-4 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-kb-ink">{a.fullName}</p>
                              <span className="px-2 py-0.5 text-[10px] font-semibold bg-kb-emerald-soft text-kb-emerald-text border border-kb-emerald-border/15 rounded">
                                {posLabel}
                              </span>
                              <span className="px-1.5 py-0.5 text-[10px] font-medium border border-kb-border bg-kb-canvas text-kb-muted rounded">
                                {a.linkedUid ? 'Password Login' : 'Google Sign-In'}
                              </span>
                            </div>
                            <p className="text-xs text-kb-muted">
                              {a.email}{a.phone ? ` · ${a.phone}` : ''}
                            </p>
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {roleIds.length === 0 ? (
                                <span className="text-[10px] text-kb-brass-text">No specific role permissions checked</span>
                              ) : (
                                roleIds.map((permId) => (
                                  <span key={permId} className="px-1.5 py-0.5 text-[10px] font-medium bg-kb-canvas border border-kb-border text-kb-muted rounded">
                                    {getPermissionLabel(permId)}
                                  </span>
                                ))
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingAdmin) {
                                  setEditingAdminRoleId(null);
                                } else {
                                  setEditingAdminRoleId(a.id);
                                  setEditAdminPosition(posLabel);
                                  setEditAdminPermissions([...roleIds]);
                                }
                              }}
                              className="px-2.5 py-1 text-xs font-medium border border-kb-emerald-border/35 text-kb-emerald-text rounded hover:bg-kb-emerald-soft cursor-pointer whitespace-nowrap"
                            >
                              {isEditingAdmin ? 'Close' : 'Edit Position & Roles'}
                            </button>
                            <span className="text-xs font-medium text-kb-emerald-text">{a.status}</span>
                            <button
                              type="button"
                              aria-label={`Remove ${a.fullName}`}
                              onClick={async () => {
                                await deleteAdminInvite(a.id);
                                await onRefresh();
                                notify(`${posLabel} removed.`);
                              }}
                              className="text-kb-muted hover:text-kb-danger-text p-1 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {isEditingAdmin && (
                          <div className="bg-kb-canvas border border-kb-border rounded-md p-3 space-y-3">
                            <div className="grid sm:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-kb-muted">Position Title</label>
                                <input
                                  value={editAdminPosition}
                                  onChange={(e) => setEditAdminPosition(e.target.value)}
                                  placeholder="e.g. Director, Deputy Director, Bursar"
                                  className="w-full px-2.5 py-1.5 text-xs bg-kb-surface border border-kb-border rounded"
                                />
                              </div>
                              <div className="flex flex-wrap items-end gap-1">
                                {ADMIN_POSITION_PRESETS.slice(0, 4).map((p) => (
                                  <button
                                    key={p.title}
                                    type="button"
                                    onClick={() => {
                                      setEditAdminPosition(p.title);
                                      setEditAdminPermissions([...p.defaultPermissions]);
                                    }}
                                    className="px-2 py-1 text-[10px] font-medium border border-kb-border bg-kb-surface rounded hover:border-kb-emerald-border cursor-pointer"
                                  >
                                    {p.title}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="grid sm:grid-cols-2 gap-1.5">
                              {STAFF_PERMISSION_OPTIONS.map((perm) => {
                                const checked = editAdminPermissions.includes(perm.id);
                                return (
                                  <label
                                    key={perm.id}
                                    className="flex items-center gap-2 text-xs text-kb-ink cursor-pointer"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setEditAdminPermissions((prev) => togglePermissionInList(prev, perm.id))
                                      }
                                      className="accent-[#0F4C3A]"
                                    />
                                    <span>{perm.label}</span>
                                  </label>
                                );
                              })}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleSaveAdminRole(a.id)}
                                className="px-3 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] cursor-pointer"
                              >
                                Save Position &amp; Roles
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingAdminRoleId(null)}
                                className="px-2 py-1.5 text-xs text-kb-muted cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Tutors Section */}
              <div className="bg-kb-surface border border-kb-border rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h2 className="font-serif text-lg font-semibold text-kb-ink">Tutor Accounts &amp; Logins</h2>
                  <p className="text-sm text-kb-muted">
                    Add a tutor with a position (Subject Tutor, Senior Tutor, Head of Department, etc.), role responsibilities, assigned subjects, and Email &amp; Password login. The Director / Admin can access every tutor&apos;s work.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowTutorForm((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  Add Tutor Login
                </button>
              </div>

              {createdTutorLoginInfo && (
                <div className="bg-kb-emerald-soft border border-kb-emerald-border/30 rounded-lg p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-serif text-base font-semibold text-kb-ink">
                        Tutor Login Created for {createdTutorLoginInfo.tutorName}
                      </h3>
                      <p className="text-xs text-kb-muted">
                        Share these credentials now—for security, the password is not saved anywhere after you close this box.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCreatedTutorLoginInfo(null)}
                      className="text-xs font-medium text-kb-muted hover:text-kb-ink cursor-pointer"
                    >
                      Hide &amp; Clear
                    </button>
                  </div>
                  <div className="bg-kb-surface border border-kb-border rounded-md px-4 py-3 text-xs space-y-1 font-mono text-kb-ink">
                    <p><span className="text-kb-muted">Email:</span> {createdTutorLoginInfo.email}</p>
                    <p><span className="text-kb-muted">Temporary Password:</span> {createdTutorLoginInfo.password}</p>
                    <p><span className="text-kb-muted">Assigned Subjects:</span> {createdTutorLoginInfo.subjects}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(
                        `KingsBridge Tuition Center Tutor Login for ${createdTutorLoginInfo.tutorName}\nWebsite: ${window.location.origin}\nEmail: ${createdTutorLoginInfo.email}\nPassword: ${createdTutorLoginInfo.password}\nAssigned Subjects: ${createdTutorLoginInfo.subjects}\n\nTap Sign In / Portal and enter your email and password.`,
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C]"
                    >
                      Send Login on WhatsApp
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(
                          `Email: ${createdTutorLoginInfo.email}\nPassword: ${createdTutorLoginInfo.password}\nSubjects: ${createdTutorLoginInfo.subjects}`,
                        );
                        notify('Tutor login details copied.');
                      }}
                      className="px-3.5 py-2 text-xs font-medium border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-canvas cursor-pointer"
                    >
                      Copy Details
                    </button>
                  </div>
                </div>
              )}

              {showTutorForm && (
                <form onSubmit={handleInviteTutor} className="bg-kb-surface border border-kb-border rounded-lg p-6 grid sm:grid-cols-2 gap-4">
                  <input required value={tutorName} onChange={(e) => setTutorName(e.target.value)} placeholder="Tutor full name *" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input required type="email" value={tutorEmail} onChange={(e) => setTutorEmail(e.target.value)} placeholder="Tutor email *" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-kb-muted">Tutor Position</label>
                    <select
                      value={tutorPositionPreset}
                      onChange={(e) => handleSelectTutorPreset(e.target.value)}
                      className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface"
                    >
                      {TUTOR_POSITION_PRESETS.map((preset) => (
                        <option key={preset.title} value={preset.title}>
                          {preset.title}
                        </option>
                      ))}
                      <option value="Custom">Custom Position...</option>
                    </select>
                  </div>
                  {tutorPositionPreset === 'Custom' ? (
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-kb-muted">Custom Position Title *</label>
                      <input
                        required
                        value={tutorCustomPosition}
                        onChange={(e) => setTutorCustomPosition(e.target.value)}
                        placeholder="e.g. Weekend Maths Specialist"
                        className="w-full px-3 py-2 text-sm border border-kb-border rounded-md"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-kb-muted">Phone (+260...)</label>
                      <input value={tutorPhone} onChange={(e) => setTutorPhone(e.target.value)} placeholder="Phone (+260...)" className="w-full px-3 py-2 text-sm border border-kb-border rounded-md" />
                    </div>
                  )}
                  {tutorPositionPreset === 'Custom' && (
                    <input value={tutorPhone} onChange={(e) => setTutorPhone(e.target.value)} placeholder="Phone (+260...)" className="sm:col-span-2 px-3 py-2 text-sm border border-kb-border rounded-md" />
                  )}

                  <div className="sm:col-span-2 space-y-2 border-t border-kb-border pt-3">
                    <p className="text-xs font-semibold text-kb-ink">Assign Subjects to this Tutor</p>
                    <div className="flex flex-wrap gap-1.5">
                      {AVAILABLE_SUBJECTS.map((subj) => {
                        const selected = tutorAssignedSubjects.includes(subj);
                        return (
                          <button
                            key={subj}
                            type="button"
                            onClick={() => setTutorAssignedSubjects((prev) => toggleSubjectInList(prev, subj))}
                            className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                              selected
                                ? 'bg-[#0F4C3A] text-white border-kb-emerald-border'
                                : 'bg-kb-surface text-kb-muted border-kb-border hover:border-kb-emerald-border'
                            }`}
                          >
                            {selected ? '✓ ' : ''}{subj}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="sm:col-span-2 space-y-2 border-t border-kb-border pt-3">
                    <p className="text-xs font-semibold text-kb-ink">Tutor Role &amp; Responsibilities</p>
                    <div className="grid sm:grid-cols-2 gap-1.5">
                      {STAFF_PERMISSION_OPTIONS.filter((p) =>
                        ['oversight_tutors', 'manage_schedule', 'manage_grades', 'manage_resources', 'manage_students'].includes(p.id),
                      ).map((perm) => {
                        const checked = tutorPermissions.includes(perm.id);
                        return (
                          <label
                            key={perm.id}
                            className={`flex items-start gap-2 p-2 rounded border text-xs cursor-pointer ${
                              checked
                                ? 'bg-kb-emerald-soft border-kb-emerald-border/35 text-kb-ink'
                                : 'bg-kb-canvas border-kb-border text-kb-muted'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => setTutorPermissions((prev) => togglePermissionInList(prev, perm.id))}
                              className="mt-0.5 accent-[#0F4C3A]"
                            />
                            <span>
                              <span className="font-semibold block">{perm.label}</span>
                              <span className="text-[11px] text-kb-muted">{perm.description}</span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <input value={tutorCredentials} onChange={(e) => setTutorCredentials(e.target.value)} placeholder="Qualification (e.g. BSc Ed, UNZA)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <input value={tutorPhotoUrl} onChange={(e) => setTutorPhotoUrl(e.target.value)} placeholder="Optional photo URL (https://...)" className="px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <textarea rows={2} value={tutorBio} onChange={(e) => setTutorBio(e.target.value)} placeholder="Short tutor bio shown on the public website" className="sm:col-span-2 px-3 py-2 text-sm border border-kb-border rounded-md" />
                  <div className="sm:col-span-2 border-t border-kb-border pt-3 space-y-3">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-kb-ink cursor-pointer">
                      <input
                        type="checkbox"
                        checked={tutorCreateLogin}
                        onChange={(e) => setTutorCreateLogin(e.target.checked)}
                        className="accent-[#0F4C3A]"
                      />
                      Create tutor portal login (Email &amp; Password)
                    </label>
                    {tutorCreateLogin && (
                      <div className="grid sm:grid-cols-3 gap-3">
                        <input
                          type="text"
                          value={tutorLoginPassword}
                          onChange={(e) => setTutorLoginPassword(e.target.value)}
                          placeholder="Temporary password (min 8 chars)"
                          minLength={8}
                          required={tutorCreateLogin}
                          className="sm:col-span-2 px-3 py-2 text-sm font-mono border border-kb-border rounded-md"
                        />
                        <button
                          type="button"
                          onClick={generateTutorTempPassword}
                          className="px-3 py-2 text-xs font-medium border border-kb-emerald-border text-kb-emerald-text rounded-md hover:bg-kb-emerald-soft cursor-pointer"
                        >
                          Generate Password
                        </button>
                      </div>
                    )}
                  </div>
                  <label className="sm:col-span-2 flex items-center gap-2 text-xs text-kb-ink">
                    <input
                      type="checkbox"
                      checked={tutorPublishPublic}
                      onChange={(e) => setTutorPublishPublic(e.target.checked)}
                    />
                    Also show this tutor&apos;s public profile (name, subjects, bio &amp; photo) on the main website
                  </label>
                  <div className="sm:col-span-2 flex justify-end gap-2">
                    <button type="button" onClick={() => setShowTutorForm(false)} className="px-3 py-2 text-xs text-kb-muted cursor-pointer">Cancel</button>
                    <button type="submit" disabled={actionBusy} className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md cursor-pointer">
                      {actionBusy ? 'Saving...' : tutorCreateLogin ? 'Create Tutor & Password' : 'Grant Access & Save'}
                    </button>
                  </div>
                </form>
              )}

              <div className="bg-kb-surface border border-kb-border rounded-lg divide-y divide-[#E2E5DE]">
                <div className="px-5 py-3 bg-kb-canvas border-b border-kb-border">
                  <h3 className="text-xs font-semibold text-kb-muted">Private Tutor Login Allowlist, Positions &amp; Assigned Subjects</h3>
                </div>
                {tutorInvites.length === 0 ? (
                  <p className="p-6 text-sm text-kb-muted">No additional tutor logins added yet. Add a tutor above.</p>
                ) : (
                  tutorInvites.map((t) => {
                    const assigned = t.assignedSubjects || parseSubjectsCsv(t.subjectArea);
                    const tutorPos = t.position || 'Subject Tutor';
                    const tutorPerms = t.permissions || TUTOR_POSITION_PRESETS[0].defaultPermissions;
                    const isEditing = editingTutorSubjectsId === t.id;
                    const isEditingRole = editingTutorRoleId === t.id;
                    return (
                      <div key={t.id} className="p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="text-sm font-semibold text-kb-ink">{t.fullName}</p>
                              <span className="px-2 py-0.5 text-[10px] font-semibold bg-kb-brass-soft text-kb-brass-text border border-[#9C7125]/25 rounded">
                                {tutorPos}
                              </span>
                              <span className="px-1.5 py-0.5 text-[10px] font-medium border border-kb-border bg-kb-canvas text-kb-muted rounded">
                                {t.linkedUid ? 'Password Login' : 'Google Sign-In'}
                              </span>
                            </div>
                            <p className="text-xs text-kb-muted">
                              {t.email}{t.phone ? ` · ${t.phone}` : ''}
                            </p>
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {assigned.length === 0 ? (
                                <span className="px-1.5 py-0.5 text-[10px] font-medium bg-kb-brass-soft text-kb-brass-text rounded">
                                  No subjects assigned
                                </span>
                              ) : (
                                assigned.map((subj) => (
                                  <span
                                    key={subj}
                                    className="px-2 py-0.5 text-[10px] font-semibold bg-kb-emerald-soft text-kb-emerald-text rounded"
                                  >
                                    {subj}
                                  </span>
                                ))
                              )}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setOversightTutorId(oversightTutorId === t.id ? null : t.id)}
                              className="px-2.5 py-1 text-xs font-medium border border-kb-border text-kb-ink rounded hover:bg-kb-subtle cursor-pointer whitespace-nowrap"
                            >
                              {oversightTutorId === t.id ? 'Hide Work' : 'View Work'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingRole) {
                                  setEditingTutorRoleId(null);
                                } else {
                                  setEditingTutorRoleId(t.id);
                                  setEditingTutorSubjectsId(null);
                                  setEditTutorPosition(tutorPos);
                                  setEditTutorPermissions([...tutorPerms]);
                                }
                              }}
                              className="px-2.5 py-1 text-xs font-medium border border-kb-border text-kb-ink rounded hover:bg-kb-subtle cursor-pointer whitespace-nowrap"
                            >
                              {isEditingRole ? 'Close Role' : 'Position & Roles'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditing) {
                                  setEditingTutorSubjectsId(null);
                                } else {
                                  setEditingTutorSubjectsId(t.id);
                                  setEditingTutorRoleId(null);
                                  setEditTutorSubjects(assigned);
                                }
                              }}
                              className="px-2.5 py-1 text-xs font-medium border border-kb-emerald-border/35 text-kb-emerald-text rounded hover:bg-kb-emerald-soft cursor-pointer whitespace-nowrap"
                            >
                              {isEditing ? 'Close' : 'Assign Subjects'}
                            </button>
                            <span className="text-xs font-medium text-kb-emerald-text">{t.status}</span>
                            <button
                              type="button"
                              onClick={async () => {
                                await deleteTutorInvite(t.id);
                                await onRefresh();
                                notify('Tutor invite removed.');
                              }}
                              className="text-kb-muted hover:text-kb-danger-text p-1 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        {isEditingRole && (
                          <div className="bg-kb-canvas border border-kb-border rounded-md p-3 space-y-3">
                            <div className="grid sm:grid-cols-2 gap-3">
                              <div className="space-y-1">
                                <label className="text-[11px] font-semibold text-kb-muted">Tutor Position</label>
                                <input
                                  value={editTutorPosition}
                                  onChange={(e) => setEditTutorPosition(e.target.value)}
                                  placeholder="e.g. Senior Tutor, Head of Department"
                                  className="w-full px-2.5 py-1.5 text-xs bg-kb-surface border border-kb-border rounded"
                                />
                              </div>
                              <div className="flex flex-wrap items-end gap-1">
                                {TUTOR_POSITION_PRESETS.slice(0, 4).map((p) => (
                                  <button
                                    key={p.title}
                                    type="button"
                                    onClick={() => {
                                      setEditTutorPosition(p.title);
                                      setEditTutorPermissions([...p.defaultPermissions]);
                                    }}
                                    className="px-2 py-1 text-[10px] font-medium border border-kb-border bg-kb-surface rounded hover:border-kb-emerald-border cursor-pointer"
                                  >
                                    {p.title}
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="grid sm:grid-cols-2 gap-1.5">
                              {STAFF_PERMISSION_OPTIONS.filter((p) =>
                                ['oversight_tutors', 'manage_schedule', 'manage_grades', 'manage_resources', 'manage_students'].includes(p.id),
                              ).map((perm) => {
                                const checked = editTutorPermissions.includes(perm.id);
                                return (
                                  <label key={perm.id} className="flex items-center gap-2 text-xs text-kb-ink cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() =>
                                        setEditTutorPermissions((prev) => togglePermissionInList(prev, perm.id))
                                      }
                                      className="accent-[#0F4C3A]"
                                    />
                                    <span>{perm.label}</span>
                                  </label>
                                );
                              })}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleSaveTutorRole(t.id)}
                                className="px-3 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] cursor-pointer"
                              >
                                Save Position &amp; Roles
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTutorRoleId(null)}
                                className="px-2 py-1.5 text-xs text-kb-muted cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}

                        {isEditing && (
                          <div className="bg-kb-canvas border border-kb-border rounded-md p-3 space-y-2.5">
                            <p className="text-xs font-semibold text-kb-ink">
                              Select subjects assigned to {t.fullName}
                            </p>
                            <div className="flex flex-wrap gap-1.5">
                              {AVAILABLE_SUBJECTS.map((subj) => {
                                const selected = editTutorSubjects.some((x) => x.toLowerCase() === subj.toLowerCase());
                                return (
                                  <button
                                    key={subj}
                                    type="button"
                                    onClick={() => setEditTutorSubjects((prev) => toggleSubjectInList(prev, subj))}
                                    className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                                      selected
                                        ? 'bg-[#0F4C3A] text-white border-kb-emerald-border'
                                        : 'bg-kb-surface text-kb-muted border-kb-border hover:border-kb-emerald-border'
                                    }`}
                                  >
                                    {selected ? '✓ ' : ''}{subj}
                                  </button>
                                );
                              })}
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={actionBusy}
                                onClick={() => void handleSaveTutorSubjects(t.id)}
                                className="px-3 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] cursor-pointer"
                              >
                                Save Subjects
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingTutorSubjectsId(null)}
                                className="px-2 py-1.5 text-xs text-kb-muted cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Director Oversight Panel */}
              <div className="bg-kb-surface border border-kb-border rounded-lg overflow-hidden">
                <div className="px-5 py-4 bg-kb-canvas border-b border-kb-border flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-serif text-base font-semibold text-kb-ink">
                      Director Oversight — Every Tutor&apos;s Work
                    </h3>
                    <p className="text-xs text-kb-muted">
                      As Director / Admin, you have full access to view, join, edit, and manage all classes, attendance logs, grades, and resources created by every tutor.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-xs font-mono text-kb-emerald-text">
                    <span>{sessions.length} classes</span>
                    <span>·</span>
                    <span>{attendance.length} logs</span>
                    <span>·</span>
                    <span>{assessments.length} grades</span>
                    <span>·</span>
                    <span>{resources.length} resources</span>
                  </div>
                </div>
                {tutorInvites.length === 0 ? (
                  <p className="p-5 text-sm text-kb-muted">
                    Add tutors above to track each tutor&apos;s classes, attendance logs, grades, and resources here.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E2E5DE]">
                    {tutorInvites.map((t) => {
                      const work = getTutorWorkSummary(t);
                      const expanded = oversightTutorId === t.id;
                      return (
                        <div key={`ov-${t.id}`} className="p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <p className="text-sm font-semibold text-kb-ink">{t.fullName}</p>
                              <p className="text-xs text-kb-muted font-mono tabular-nums">
                                {work.sessions.length} classes · {work.attendance.length} attendance · {work.assessments.length} grades · {work.resources.length} resources
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setOversightTutorId(expanded ? null : t.id)}
                              className="px-3 py-1.5 text-xs font-semibold border border-kb-emerald-border text-kb-emerald-text rounded hover:bg-kb-emerald-soft cursor-pointer"
                            >
                              {expanded ? 'Hide Details' : 'Inspect Work'}
                            </button>
                          </div>

                          {expanded && (
                            <div className="grid md:grid-cols-3 gap-3 bg-kb-canvas border border-kb-border rounded-md p-3 text-xs">
                              <div className="space-y-2">
                                <p className="font-semibold text-kb-ink">Classes ({work.sessions.length})</p>
                                {work.sessions.length === 0 ? (
                                  <p className="text-kb-muted">No classes scheduled yet.</p>
                                ) : (
                                  work.sessions.map((s) => (
                                    <div key={s.id} className="bg-kb-surface border border-kb-border rounded p-2 space-y-1">
                                      <p className="font-medium text-kb-ink">{s.courseTitle}</p>
                                      <p className="text-kb-muted">{s.dateLabel} · {s.startTime}–{s.endTime} · {s.status}</p>
                                      <button
                                        type="button"
                                        onClick={() => onOpenClassroom(s)}
                                        className="text-kb-emerald-text font-semibold underline cursor-pointer"
                                      >
                                        Join / Monitor Room
                                      </button>
                                    </div>
                                  ))
                                )}
                              </div>
                              <div className="space-y-2">
                                <p className="font-semibold text-kb-ink">Grades Entered ({work.assessments.length})</p>
                                {work.assessments.length === 0 ? (
                                  <p className="text-kb-muted">No assessments recorded yet.</p>
                                ) : (
                                  work.assessments.map((a) => (
                                    <div key={a.id} className="bg-kb-surface border border-kb-border rounded p-2">
                                      <p className="font-medium text-kb-ink">{a.studentName}: {a.score}/{a.maxScore}</p>
                                      <p className="text-kb-muted">{a.title} · {a.gradeLabel}</p>
                                    </div>
                                  ))
                                )}
                              </div>
                              <div className="space-y-2">
                                <p className="font-semibold text-kb-ink">Resources ({work.resources.length})</p>
                                {work.resources.length === 0 ? (
                                  <p className="text-kb-muted">No resources published yet.</p>
                                ) : (
                                  work.resources.map((r) => (
                                    <div key={r.id} className="bg-kb-surface border border-kb-border rounded p-2 flex items-start justify-between gap-2">
                                      <div>
                                        <p className="font-medium text-kb-ink">{r.title}</p>
                                        <p className="text-kb-muted">{r.kind} · {r.courseTitle}</p>
                                      </div>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          await deleteResource(r.id);
                                          await onRefresh();
                                          notify('Resource removed.');
                                        }}
                                        className="text-kb-muted hover:text-kb-danger-text p-0.5 cursor-pointer"
                                        aria-label={`Delete ${r.title}`}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  ))
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="bg-kb-surface border border-kb-border rounded-lg divide-y divide-[#E2E5DE]">
                <div className="px-5 py-3 bg-kb-canvas border-b border-kb-border">
                  <h3 className="text-xs font-semibold text-kb-muted">Synced Public Website Tutor Profiles</h3>
                </div>
                {publicTutors.length === 0 ? (
                  <p className="p-6 text-sm text-kb-muted">
                    Currently only Mr. Lovewell Moonze is displayed on the website. Check the publish box when adding a tutor above to show them live.
                  </p>
                ) : (
                  publicTutors.map((pt) => (
                    <div key={pt.id} className="p-4 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-semibold text-kb-ink">{pt.fullName}</p>
                        <p className="text-xs text-kb-muted">
                          {pt.roleTitle} · {pt.subjects}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <button
                          type="button"
                          onClick={async () => {
                            await upsertPublicTutor({...pt, isPublic: !pt.isPublic});
                            await onRefresh();
                            notify(pt.isPublic ? 'Hidden from public website.' : 'Published to public website.');
                          }}
                          className="px-2.5 py-1 text-xs font-medium border border-kb-border rounded hover:bg-kb-subtle cursor-pointer"
                        >
                          {pt.isPublic ? 'Visible' : 'Hidden'}
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deletePublicTutor(pt.id);
                            await onRefresh();
                            notify('Removed from public website.');
                          }}
                          className="text-kb-muted hover:text-kb-danger-text p-1 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </main>

        {/* Mobile Account Footer */}
        <div className="md:hidden border-t border-kb-border bg-kb-surface px-4 py-3 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-kb-ink truncate">{profile.displayName}</p>
            <p className="text-[11px] text-kb-muted truncate">
              {roleLabel} · {profile.email}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowPasswordModal(true)}
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-kb-emerald-text border border-kb-emerald-border/30 bg-kb-emerald-soft rounded-md hover:bg-kb-emerald-soft-hover whitespace-nowrap cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Password</span>
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-kb-danger-text border border-[#B42318]/30 bg-kb-danger-soft rounded-md hover:bg-kb-danger-soft-alt whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Log Out</span>
            </button>
          </div>
        </div>
      </div>

      {reportStudent && (
        <ReportCardModal
          student={reportStudent}
          assessments={reportGradesOverride ?? assessments}
          attendance={attendance}
          rankInfo={reportRankInfo}
          isStaff={isStaff}
          isAdmin={isAdmin}
          currentUserId={profile.uid}
          onSaved={async (msg) => {
            await onRefresh();
            notify(msg);
          }}
          onError={(msg) => notify(msg)}
          onClose={() => {
            setReportStudent(null);
            setReportRankInfo(undefined);
            setReportGradesOverride(undefined);
          }}
        />
      )}

      {activeReceipt && (
        <FeeReceiptModal receipt={activeReceipt} onClose={() => setActiveReceipt(null)} />
      )}

      {showTimetableModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="timetable-modal-title"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4 overflow-y-auto"
        >
          <div className="bg-kb-surface border border-kb-border rounded-xl max-w-4xl w-full p-6 space-y-5 shadow-xl my-8">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-kb-border pb-4">
              <div>
                <h2 id="timetable-modal-title" className="font-serif text-xl font-semibold text-kb-ink">
                  Weekly Class Timetable (CAT)
                </h2>
                <p className="text-xs text-kb-muted mt-0.5">
                  Grade 12 and GCE candidates attend combined subject classes together.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadTimetablePdf(visibleSessions, visibleCourses)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download PDF
                </button>
                <button
                  type="button"
                  aria-label="Close timetable"
                  onClick={() => setShowTimetableModal(false)}
                  className="p-1.5 text-kb-muted hover:text-kb-ink cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {visibleSessions.length === 0 ? (
              <p className="text-sm text-kb-muted py-8 text-center">
                No classes scheduled yet. Schedule a class to populate the timetable.
              </p>
            ) : (
              <div className="overflow-x-auto border border-kb-border rounded-lg">
                <table className="w-full text-sm text-left">
                  <thead className="bg-kb-canvas border-b border-kb-border text-xs font-medium text-kb-muted">
                    <tr>
                      <th className="px-4 py-2.5">Day / Date</th>
                      <th className="px-4 py-2.5">Time (CAT)</th>
                      <th className="px-4 py-2.5">Subject</th>
                      <th className="px-4 py-2.5">Class Title</th>
                      <th className="px-4 py-2.5">Tutor</th>
                      <th className="px-4 py-2.5">Format</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E5DE]">
                    {[...visibleSessions]
                      .sort((a, b) => {
                        const days = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
                        const ai = days.findIndex((d) => a.dateLabel.toLowerCase().includes(d));
                        const bi = days.findIndex((d) => b.dateLabel.toLowerCase().includes(d));
                        if (ai !== bi) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
                        return a.startTime.localeCompare(b.startTime);
                      })
                      .map((sess) => (
                        <tr key={sess.id} className="hover:bg-kb-canvas">
                          <td className="px-4 py-2.5 font-medium text-kb-ink whitespace-nowrap">{sess.dateLabel}</td>
                          <td className="px-4 py-2.5 font-mono text-xs text-kb-emerald-text whitespace-nowrap">
                            {sess.startTime}–{sess.endTime}
                          </td>
                          <td className="px-4 py-2.5 text-xs text-kb-muted whitespace-nowrap">{sess.subject}</td>
                          <td className="px-4 py-2.5 font-medium text-kb-ink">{sess.courseTitle}</td>
                          <td className="px-4 py-2.5 text-xs text-kb-muted">{sess.tutorName}</td>
                          <td className="px-4 py-2.5 text-xs text-kb-muted whitespace-nowrap">{sess.mode}</td>
                          <td className="px-4 py-2.5 text-xs font-semibold text-kb-emerald-text whitespace-nowrap">{sess.status}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {showPasswordModal && (
        <SetPasswordModal
          email={profile.email}
          displayName={profile.displayName}
          onClose={() => setShowPasswordModal(false)}
          onSaved={(msg) => notify(msg)}
        />
      )}
    </div>
  );
}
