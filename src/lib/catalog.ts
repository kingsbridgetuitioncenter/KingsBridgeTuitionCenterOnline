import type {Course, ClassSession, ResourceItem, StaffPermissionId, Student} from '../types';

const BASE = import.meta.env.BASE_URL || '/';

export const ASSETS = {
  heroCampus: `${BASE}src/assets/images/hero_zambian_tuition_1798268768587.jpg`,
  classroomDesk: `${BASE}src/assets/images/classroom_live_session_1798265858365.jpg`,
  founderMoonze: `${BASE}assets/aistudio/FB_IMG_17982677494309136_4febeb75.jpg`,
  tuitionPoster: `${BASE}assets/aistudio/FB_IMG_17982686246503912_56df878a.jpg`,
  logoMark: `${BASE}kt-mark.png`,
  logoFull: `${BASE}kingsbridge-logo.png`,
};

export const CENTER_CONTACT = {
  founderFullName: 'Mr. Lovewell Moonze',
  founderShortName: 'Mr. L. Moonze',
  phoneDisplay: '+260 979 197 369',
  whatsappDigits: '260979197369',
  directorEmail: 'moonzelovewell65@gmail.com',
  posterHours: '08:00–17:00 Mon–Sat',
  email: 'admissions@kingsbridgemonze.zm',
  location: 'Monze, Southern Province, Zambia',
};

export function buildWhatsAppUrl(text: string, customDigits?: string): string {
  const raw = (customDigits || CENTER_CONTACT.whatsappDigits).replace(/[^\d]/g, '');
  const normalized =
    raw.startsWith('0') && raw.length === 10
      ? `260${raw.slice(1)}`
      : raw || CENTER_CONTACT.whatsappDigits;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}

export const LEARNER_LEVELS = [
  'Grade 6',
  'Grade 7',
  'Grade 8',
  'Grade 9',
  'Grade 10',
  'Grade 11',
  'Grade 12',
  'Form 1',
  'Form 2',
  'Form 3',
  'Form 4',
  'Form 5',
  'Form 6',
  'GCE Candidate',
] as const;

export const TUTOR_PROFILES = [
  {
    name: 'Mr. Lovewell Moonze',
    role: 'Founder & Lead Biology & Chemistry Tutor',
    credentials: 'Bachelor of Science with Education — Biology and Chemistry',
    bio: 'Founded KingsBridge Tuition Center in Monze to give learners structured ECZ exam coaching in Biology, Chemistry, and GCE revision.',
    photo: ASSETS.founderMoonze,
    subjects: 'Biology (5090) · Chemistry (5070) · GCE',
  },
];

export const PUBLIC_COURSES_FALLBACK: Course[] = [
  {
    id: 'course-ecz-maths-4024',
    title: 'ECZ Mathematics (4024) — SC & GCE',
    subject: 'Mathematics',
    level: 'Grades 10–12 · Forms 3–6 & GCE',
    format: 'Hybrid',
    tutorName: 'Mathematics Department Tutor',
    schedule: 'Tue & Thu · 16:30–18:00 CAT',
    monthlyFee: 100,
    capacity: 10,
    enrolledCount: 7,
    roomId: 'kb-monze-maths-4024',
    description: 'Complete ECZ Paper 1 & Paper 2 preparation covering algebra, trigonometry, matrices, circle theorems, and timed past papers.',
    isPublic: true,
  },
  {
    id: 'course-add-maths-4030',
    title: 'Additional Mathematics (4030)',
    subject: 'Mathematics',
    level: 'Grades 10–12 · Forms 3–6',
    format: 'Online Live',
    tutorName: 'Mathematics Department Tutor',
    schedule: 'Mon & Wed · 17:30–19:00 CAT',
    monthlyFee: 100,
    capacity: 8,
    enrolledCount: 5,
    roomId: 'kb-monze-add-maths',
    description: 'Rigorous coaching in calculus, coordinate geometry, logarithms, and vectors for Distinction-level ECZ performance.',
    isPublic: true,
  },
  {
    id: 'course-pure-sciences',
    title: 'Pure Physics & Chemistry (5054 / 5070)',
    subject: 'Sciences',
    level: 'Grades 10–12 · Forms 3–6 & GCE',
    format: 'Hybrid',
    tutorName: 'Mr. Lovewell Moonze',
    schedule: 'Wed & Fri · 16:00–17:30 CAT',
    monthlyFee: 100,
    capacity: 10,
    enrolledCount: 6,
    roomId: 'kb-monze-sciences',
    description: 'Structured theory, calculations, and practical alternative-to-practical drills aligned with ECZ Senior Secondary syllabi.',
    isPublic: true,
  },
  {
    id: 'course-biology-5090',
    title: 'Biology (5090) & Integrated Science',
    subject: 'Sciences',
    level: 'Grades 8–12 · Forms 1–6',
    format: 'Online Live',
    tutorName: 'Mr. Lovewell Moonze',
    schedule: 'Sat · 09:00–11:00 CAT',
    monthlyFee: 100,
    capacity: 10,
    enrolledCount: 5,
    roomId: 'kb-monze-biology',
    description: 'Clear diagram labeling, physiological processes, genetics, and structured short-answer exam technique.',
    isPublic: true,
  },
  {
    id: 'course-english-1121',
    title: 'English Language (1121) & Composition',
    subject: 'English',
    level: 'Grades 10–12 · Forms 1–6 & GCE',
    format: 'In-Center',
    tutorName: 'Mr. Lovewell Moonze',
    schedule: 'Tue · 15:00–16:30 CAT',
    monthlyFee: 100,
    capacity: 10,
    enrolledCount: 6,
    roomId: 'kb-monze-english',
    description: 'Focused training on summary writing, structure/transformations, comprehension passages, and formal essay writing.',
    isPublic: true,
  },
  {
    id: 'course-g9-g7-prep',
    title: 'Grade 9 & Grade 7 ECZ Exam Prep',
    subject: 'Exam Prep',
    level: 'Grades 7–10 · Forms 1–2',
    format: 'Hybrid',
    tutorName: 'Mr. Lovewell Moonze',
    schedule: 'Sat · 11:30–13:30 CAT',
    monthlyFee: 100,
    capacity: 10,
    enrolledCount: 8,
    roomId: 'kb-monze-junior-prep',
    description: 'Foundational numeracy, Integrated Science, English, and Special Paper revision for Grade 7, Grade 9, and Form 1–2 learners.',
    isPublic: true,
  },
];

export const PREVIEW_SESSION: ClassSession = {
  id: 'session-preview-maths',
  courseId: 'course-ecz-maths-4024',
  courseTitle: 'ECZ Mathematics (4024) — SC & GCE',
  subject: 'Mathematics',
  tutorName: 'Mathematics Department Tutor',
  dateLabel: 'Demo Room',
  startTime: '16:30',
  endTime: '18:00',
  mode: 'Online Live',
  roomId: 'kb-monze-maths-4024',
  meetingProvider: 'Jitsi Built-In',
  meetingUrl: '',
  status: 'Scheduled',
  visibility: 'enrolled',
};

export const PREVIEW_RESOURCES: ResourceItem[] = [
  {
    id: 'res-preview-1',
    courseTitle: 'ECZ Mathematics (4024) — SC & GCE',
    title: 'ECZ Paper 2: Matrices, Vectors & Circle Theorems',
    kind: 'Past Paper',
    url: '',
    summary: 'Worked past-paper questions from 2021–2025 ECZ Mathematics (4024) exams with step-by-step marking points.',
    visibility: 'enrolled',
    authorName: 'Mathematics Department Tutor',
  },
  {
    id: 'res-preview-2',
    courseTitle: 'ECZ Mathematics (4024) — SC & GCE',
    title: 'Quadratic Equations & Bearing Revision Notes',
    kind: 'Lesson Notes',
    url: '',
    summary: 'Clear formula guide and common pitfalls for Section B structured ECZ examination questions.',
    visibility: 'enrolled',
    authorName: 'Mathematics Department Tutor',
  },
];

export function formatCurrency(amount: number): string {
  return `K${amount.toLocaleString('en-ZM', {minimumFractionDigits: 0, maximumFractionDigits: 2})}`;
}

export const AVAILABLE_SUBJECTS = [
  'Mathematics',
  'Additional Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'Integrated Science',
  'English',
  'Civic Education',
  'Commerce',
  'Principles of Accounts',
  'Geography',
  'History',
  'Computer Studies',
  'Exam Prep',
  'Sciences',
] as const;

export function parseSubjectsCsv(csv?: string | null): string[] {
  if (!csv) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of csv.split(/[;,·]/)) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result;
}

export function formatSubjectsCsv(subjects: string[]): string {
  const unique = parseSubjectsCsv(subjects.join(', '));
  return unique.join(', ').slice(0, 500);
}

const SCIENCE_SUBJECTS = new Set([
  'physics',
  'chemistry',
  'biology',
  'integrated science',
  'science',
]);

function stripSyllabusCode(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\b\d{4}\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSubjectParts(raw: string): string[] {
  const cleaned = stripSyllabusCode(raw);
  if (!cleaned) return [];
  const parts = cleaned
    .split(/[&,/+·]|\band\b/i)
    .map((p) => p.trim())
    .filter((p) => p.length >= 2);
  return parts.length > 0 ? Array.from(new Set([cleaned, ...parts])) : [cleaned];
}

export function inferSubjectsFromText(text?: string | null): string[] {
  const raw = (text || '').trim();
  if (!raw) return [];
  const lower = raw.toLowerCase();
  const matched: string[] = [];
  for (const subj of AVAILABLE_SUBJECTS) {
    const subjLower = subj.toLowerCase();
    if (subjLower === 'mathematics' && lower.includes('additional mathematics')) {
      const stripped = lower.replace(/additional mathematics/g, '');
      if (!stripped.includes('mathematics') && !stripped.includes('maths')) continue;
    }
    if (subjLower === 'sciences' && matched.some((m) => SCIENCE_SUBJECTS.has(m.toLowerCase()))) {
      continue;
    }
    if (lower.includes(subjLower)) {
      matched.push(subj);
    }
  }
  if (matched.length === 0 && /\bmaths\b/i.test(lower)) {
    matched.push('Mathematics');
  }
  if (matched.length === 0 && /\bbio\b/i.test(lower)) {
    matched.push('Biology');
  }
  if (matched.length === 0 && /\bchem\b/i.test(lower)) {
    matched.push('Chemistry');
  }
  if (matched.length === 0 && /\bphys\b/i.test(lower)) {
    matched.push('Physics');
  }
  return matched;
}

export function normalizeSubjectMatches(
  allowedSubjects: string[],
  target: {subject?: string; courseTitle?: string},
): boolean {
  if (allowedSubjects.length === 0) return false;
  const sessSubj = (target.subject || '').trim().toLowerCase();
  const sessSubjClean = stripSyllabusCode(sessSubj);
  const sessTitle = (target.courseTitle || '').trim().toLowerCase();
  const sessTitleClean = stripSyllabusCode(sessTitle);
  const targetParts = Array.from(
    new Set([...splitSubjectParts(sessSubj), ...splitSubjectParts(sessTitle)]),
  );

  return allowedSubjects.some((raw) => {
    const s = raw.trim().toLowerCase();
    if (!s) return false;
    const sClean = stripSyllabusCode(s);
    const paidParts = splitSubjectParts(s);

    // Exact or direct substring match (keep guard so "Additional Mathematics" != "Mathematics")
    if (sessSubj && sessSubj === s) return true;
    if (sClean && sessSubjClean && sClean === sessSubjClean) return true;
    if (sessSubj && sessSubj.includes(s)) {
      if (!(s === 'mathematics' && sessSubj.includes('additional mathematics'))) return true;
    }
    if (sessTitle && sessTitle.includes(s)) {
      if (!(s === 'mathematics' && sessTitle.includes('additional mathematics') && !sessTitle.replace(/additional mathematics/g, '').includes('mathematics'))) {
        return true;
      }
    }

    // Compare split subject tokens (e.g., "Biology (5090) & Integrated Science" matches "Biology")
    for (const p of paidParts) {
      if (!p) continue;
      if (p === 'sciences' || p === 'science') {
        if (
          SCIENCE_SUBJECTS.has(sessSubjClean) ||
          targetParts.some((tp) => SCIENCE_SUBJECTS.has(tp))
        ) {
          return true;
        }
      }
      if (sessSubjClean === p || targetParts.includes(p)) {
        return true;
      }
      if (
        p.length >= 4 &&
        !(p === 'mathematics' && sessTitleClean.includes('additional mathematics')) &&
        (sessSubjClean.includes(p) || sessTitleClean.includes(p))
      ) {
        return true;
      }
    }

    // Broad Sciences match only when session is explicitly categorized as Sciences
    if (
      sessSubjClean === 'sciences' &&
      paidParts.some((p) => SCIENCE_SUBJECTS.has(p))
    ) {
      return sessTitleClean ? paidParts.some((p) => sessTitleClean.includes(p)) : false;
    }
    return false;
  });
}

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function isStudentExpired(student: Student): boolean {
  const exp = (student.expiryDate || '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(exp) && exp < getTodayIsoDate();
}

export function getStudentPaidSubjects(student: Student): string[] {
  if (student.paidSubjects && student.paidSubjects.length > 0) {
    return student.paidSubjects;
  }
  // If student is marked Paid (via Verify or Fee Status dropdown) without explicit subject tags yet,
  // infer subjects from their enrolled primaryCourse so they are not falsely locked out.
  if (student.feeStatus === 'Paid') {
    const inferred = inferSubjectsFromText(student.primaryCourse);
    if (inferred.length > 0) return inferred;
    if (student.primaryCourse.trim()) return [student.primaryCourse.trim()];
  }
  return [];
}

export function isStudentPaidForSession(
  student: Student,
  session: {subject?: string; courseTitle?: string},
): boolean {
  if (student.status === 'Disabled' || isStudentExpired(student)) return false;
  const paid = getStudentPaidSubjects(student);
  if (paid.length === 0) return false;
  return normalizeSubjectMatches(paid, session);
}

export function getSessionLockReason(
  session: {subject?: string; courseTitle?: string},
  students: Student[],
): 'Paused' | 'Expired' | 'Not Paid' {
  if (students.length === 0) return 'Not Paid';
  if (students.every((s) => s.status === 'Disabled')) return 'Paused';
  const hasExpiredPaidMatch = students.some((s) => {
    if (s.status === 'Disabled' || !isStudentExpired(s)) return false;
    const paid = getStudentPaidSubjects(s);
    return paid.length > 0 && normalizeSubjectMatches(paid, session);
  });
  if (hasExpiredPaidMatch) return 'Expired';
  return 'Not Paid';
}

export function canLearnerAttendSession(
  session: {subject?: string; courseTitle?: string},
  students: Student[],
  isStaff: boolean,
): boolean {
  if (isStaff) return true;
  if (students.length === 0) return false;
  return students.some((student) => isStudentPaidForSession(student, session));
}

export function isTutorAssignedToSession(
  session: {subject?: string; courseTitle?: string},
  assignedSubjects: string[],
  isAdmin: boolean,
): boolean {
  if (isAdmin) return true;
  if (assignedSubjects.length === 0) return false;
  return normalizeSubjectMatches(assignedSubjects, session);
}

export const STAFF_PERMISSION_OPTIONS: Array<{
  id: StaffPermissionId;
  label: string;
  description: string;
}> = [
  {
    id: 'oversight_tutors',
    label: "Access every tutor's work",
    description: 'View, join, and manage all tutors’ classes, attendance, grades & resources',
  },
  {
    id: 'manage_staff',
    label: 'Manage Directors, Admins & Tutors',
    description: 'Add staff accounts, positions, subjects, and role permissions',
  },
  {
    id: 'manage_students',
    label: 'Manage learners',
    description: 'Enroll students, create logins, edit subjects, and disable/enable access',
  },
  {
    id: 'manage_billing',
    label: 'Manage fees & payments',
    description: 'Invoices, MoMo verification, payment & expiry dates, and reminders',
  },
  {
    id: 'manage_schedule',
    label: 'Manage courses & schedule',
    description: 'Create programs, timetables, and live classroom sessions',
  },
  {
    id: 'manage_grades',
    label: 'Manage grades & reports',
    description: 'Record assessments, scores, feedback, and report cards',
  },
  {
    id: 'manage_resources',
    label: 'Manage resources',
    description: 'Publish or delete worksheets, lesson notes, and past papers',
  },
  {
    id: 'manage_inquiries',
    label: 'Manage trial inquiries',
    description: 'View and follow up parent booking requests',
  },
];

export interface PositionPreset {
  title: string;
  summary: string;
  defaultPermissions: StaffPermissionId[];
}

export const ADMIN_POSITION_PRESETS: PositionPreset[] = [
  {
    title: 'Director',
    summary: "Full leadership oversight of every tutor's work, staff, learners, and tuition.",
    defaultPermissions: [
      'oversight_tutors',
      'manage_staff',
      'manage_students',
      'manage_billing',
      'manage_schedule',
      'manage_grades',
      'manage_resources',
      'manage_inquiries',
    ],
  },
  {
    title: 'Deputy Director',
    summary: "Oversees all tutors' work, academics, schedules, and student welfare.",
    defaultPermissions: [
      'oversight_tutors',
      'manage_students',
      'manage_schedule',
      'manage_grades',
      'manage_resources',
      'manage_inquiries',
    ],
  },
  {
    title: 'Academic Coordinator',
    summary: 'Coordinates timetables, live classes, grades, and tutor quality.',
    defaultPermissions: [
      'oversight_tutors',
      'manage_schedule',
      'manage_grades',
      'manage_resources',
    ],
  },
  {
    title: 'Head of Department',
    summary: 'Supervises subject tutors, lessons, assessments, and exam prep packs.',
    defaultPermissions: [
      'oversight_tutors',
      'manage_schedule',
      'manage_grades',
      'manage_resources',
    ],
  },
  {
    title: 'Bursar / Finance Officer',
    summary: 'Tracks MoMo payments, payment/expiry dates, and unpaid learner locks.',
    defaultPermissions: ['manage_billing', 'manage_students'],
  },
  {
    title: 'Admissions / Registrar',
    summary: 'Enrolls learners, handles parent inquiries, and manages class rosters.',
    defaultPermissions: ['manage_students', 'manage_inquiries', 'manage_schedule'],
  },
  {
    title: 'Center Administrator',
    summary: 'Handles daily center administration, learners, billing, and communications.',
    defaultPermissions: [
      'oversight_tutors',
      'manage_students',
      'manage_billing',
      'manage_schedule',
      'manage_inquiries',
    ],
  },
];

export const TUTOR_POSITION_PRESETS: PositionPreset[] = [
  {
    title: 'Subject Tutor',
    summary: 'Teaches assigned subjects, logs attendance, enters grades, and shares notes.',
    defaultPermissions: ['manage_schedule', 'manage_grades', 'manage_resources'],
  },
  {
    title: 'Senior Tutor',
    summary: 'Leads assigned subjects and can review peer classes and lesson quality.',
    defaultPermissions: ['oversight_tutors', 'manage_schedule', 'manage_grades', 'manage_resources'],
  },
  {
    title: 'Head of Department',
    summary: 'Oversees subject department teaching, grades, resources, and mock exams.',
    defaultPermissions: ['oversight_tutors', 'manage_schedule', 'manage_grades', 'manage_resources'],
  },
  {
    title: 'ECZ Exam Prep Tutor',
    summary: 'Focuses on past-paper coaching, mock tests, and revision sessions.',
    defaultPermissions: ['manage_schedule', 'manage_grades', 'manage_resources'],
  },
  {
    title: 'Practical / Lab Tutor',
    summary: 'Runs alternative-to-practical and science experiment coaching.',
    defaultPermissions: ['manage_schedule', 'manage_resources'],
  },
  {
    title: 'Assistant Tutor',
    summary: 'Supports live classes, attendance tracking, and learner questions.',
    defaultPermissions: ['manage_resources'],
  },
];

export function getPermissionLabel(id: string): string {
  return STAFF_PERMISSION_OPTIONS.find((opt) => opt.id === id)?.label || id;
}

export function sanitizeId(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
}
