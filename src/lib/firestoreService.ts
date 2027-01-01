import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {auth, db, handleFirestoreError, OperationType, ADMIN_EMAIL, isDirectorOwnerEmail} from './firebase';
import {
  ADMIN_POSITION_PRESETS,
  PUBLIC_COURSES_FALLBACK,
  TUTOR_POSITION_PRESETS,
  formatSubjectsCsv,
  parseSubjectsCsv,
  sanitizeId,
} from './catalog';
import type {QuizQuestion, QuizSet} from './eczQuizzes';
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
  PaymentStatus,
  PublicTutor,
  QuizAttempt,
  ResourceItem,
  ResourceKind,
  SchoolRecord,
  SessionStatus,
  Student,
  StudentStatus,
  SubjectCategory,
  TutorInvite,
  UserProfile,
} from '../types';

export function emailInviteKey(email: string): string {
  return email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 128);
}

function makeDocId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function mapStudentDoc(id: string, raw: Record<string, unknown>): Student {
  const hasCsv = typeof raw.paidSubjectsCsv === 'string';
  return {
    ...(raw as Omit<Student, 'id' | 'paidSubjects'>),
    id,
    paidSubjects: hasCsv ? parseSubjectsCsv(raw.paidSubjectsCsv as string) : undefined,
  };
}

function mapTutorInviteDoc(id: string, raw: Record<string, unknown>): TutorInvite {
  const csv = typeof raw.assignedSubjectsCsv === 'string' && raw.assignedSubjectsCsv.trim()
    ? raw.assignedSubjectsCsv
    : typeof raw.subjectArea === 'string'
      ? raw.subjectArea
      : '';
  const permCsv = typeof raw.permissionsCsv === 'string' ? raw.permissionsCsv : '';
  return {
    ...(raw as Omit<TutorInvite, 'id' | 'assignedSubjects' | 'permissions'>),
    id,
    assignedSubjects: parseSubjectsCsv(csv),
    position: typeof raw.position === 'string' ? raw.position : undefined,
    permissions: permCsv ? parseSubjectsCsv(permCsv) : undefined,
  };
}

function mapAdminInviteDoc(id: string, raw: Record<string, unknown>): AdminInvite {
  const permCsv = typeof raw.permissionsCsv === 'string' ? raw.permissionsCsv : '';
  return {
    ...(raw as Omit<AdminInvite, 'id' | 'permissions'>),
    id,
    position: typeof raw.position === 'string' ? raw.position : undefined,
    permissions: permCsv ? parseSubjectsCsv(permCsv) : undefined,
  };
}

export async function ensureUserProfile(user: {
  uid: string;
  displayName: string | null;
  email: string | null;
  emailVerified: boolean;
}): Promise<UserProfile> {
  const email = (user.email || '').trim().slice(0, 160);
  const displayName = (user.displayName || email.split('@')[0] || 'KingsBridge Member').trim().slice(0, 100);
  const ref = doc(db, 'users', user.uid);
  const isOwnerAdmin = user.emailVerified && isDirectorOwnerEmail(email);

  try {
    let hasAdminRole = false;
    let hasTutorRole = false;
    let invitePosition = isOwnerAdmin
      ? email.toLowerCase() === ADMIN_EMAIL.toLowerCase()
        ? 'Super Admin / Developer'
        : 'Director / Super Admin'
      : '';
    if (email) {
      const inviteId = emailInviteKey(email);
      if (!isOwnerAdmin) {
        try {
          const admSnap = await getDoc(doc(db, 'adminInvites', inviteId));
          if (admSnap.exists()) {
            const admData = admSnap.data();
            const emailMatch = user.emailVerified && String(admData.email || '').toLowerCase() === email.toLowerCase();
            const uidMatch = Boolean(admData.linkedUid) && String(admData.linkedUid) === user.uid;
            if (emailMatch || uidMatch) {
              hasAdminRole = true;
              if (typeof admData.position === 'string' && admData.position.trim()) {
                invitePosition = admData.position.trim().slice(0, 80);
              } else {
                invitePosition = 'Director / Admin';
              }
            }
          }
        } catch {
          // No admin invite found
        }
      }
      if (!hasAdminRole && !isOwnerAdmin) {
        try {
          const invSnap = await getDoc(doc(db, 'tutorInvites', inviteId));
          if (invSnap.exists()) {
            const invData = invSnap.data();
            const emailMatch = user.emailVerified && String(invData.email || '').toLowerCase() === email.toLowerCase();
            const uidMatch = Boolean(invData.linkedUid) && String(invData.linkedUid) === user.uid;
            if (emailMatch || uidMatch) {
              hasTutorRole = true;
              if (typeof invData.position === 'string' && invData.position.trim()) {
                invitePosition = invData.position.trim().slice(0, 80);
              } else {
                invitePosition = 'Subject Tutor';
              }
            }
          }
        } catch {
          // No tutor invite found or not permitted; proceed as standard member
        }
      }
    }

    const ensureAdminRegistry = async () => {
      try {
        const admRef = doc(db, 'admins', user.uid);
        const admDoc = await getDoc(admRef);
        if (!admDoc.exists()) {
          await setDoc(admRef, {
            uid: user.uid,
            email,
            grantedAt: serverTimestamp(),
          });
        }
      } catch {
        // Ignore if already registered
      }
    };

    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      let role = isOwnerAdmin || hasAdminRole ? 'admin' : data.role;
      let position: string | undefined = typeof data.position === 'string' && data.position.trim() ? data.position : undefined;
      if ((isOwnerAdmin || hasAdminRole) && (data.role !== 'admin' || (invitePosition && invitePosition !== position))) {
        const updatePayload: Record<string, unknown> = {role: 'admin', updatedAt: serverTimestamp()};
        if (invitePosition) {
          updatePayload.position = invitePosition;
          position = invitePosition;
        }
        await updateDoc(ref, updatePayload);
        role = 'admin';
      } else if (!isOwnerAdmin && !hasAdminRole && hasTutorRole && (role !== 'tutor' || (invitePosition && invitePosition !== position))) {
        const updatePayload: Record<string, unknown> = {role: 'tutor', updatedAt: serverTimestamp()};
        if (invitePosition) {
          updatePayload.position = invitePosition;
          position = invitePosition;
        }
        await updateDoc(ref, updatePayload);
        role = 'tutor';
      }
      if (isOwnerAdmin || hasAdminRole) {
        await ensureAdminRegistry();
      }
      return {
        id: snap.id,
        uid: data.uid,
        displayName: data.displayName,
        email: data.email,
        role,
        position,
      };
    }

    const role = isOwnerAdmin || hasAdminRole ? 'admin' : hasTutorRole ? 'tutor' : 'parent';
    const newProfilePayload: Record<string, unknown> = {
      uid: user.uid,
      displayName,
      email,
      role,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (invitePosition) {
      newProfilePayload.position = invitePosition;
    }
    await setDoc(ref, newProfilePayload);
    if (isOwnerAdmin || hasAdminRole) {
      await ensureAdminRegistry();
    }
    return {
      id: user.uid,
      uid: user.uid,
      displayName,
      email,
      role,
      position: invitePosition || undefined,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}

const PUBLIC_CACHE_TTL_MS = 5 * 60 * 1000;

function readPublicCache<T>(key: string): T[] | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {ts?: number; items?: T[]};
    if (!parsed || typeof parsed.ts !== 'number' || !Array.isArray(parsed.items)) return null;
    if (Date.now() - parsed.ts > PUBLIC_CACHE_TTL_MS) return null;
    return parsed.items;
  } catch {
    return null;
  }
}

function writePublicCache<T>(key: string, items: T[]): void {
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ts: Date.now(), items}));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchPublicCourses(): Promise<Course[]> {
  const cached = readPublicCache<Course>('kb_public_courses_v1');
  if (cached) return cached;
  try {
    const q = query(collection(db, 'courses'), where('isPublic', '==', true), limit(50));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Course, 'id'>)}));
    writePublicCache('kb_public_courses_v1', items);
    return items;
  } catch {
    return [];
  }
}

export async function fetchPublicTutors(): Promise<PublicTutor[]> {
  const cached = readPublicCache<PublicTutor>('kb_public_tutors_v1');
  if (cached) return cached;
  try {
    const q = query(collection(db, 'publicTutors'), where('isPublic', '==', true), limit(30));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<PublicTutor, 'id'>)}));
    writePublicCache('kb_public_tutors_v1', items);
    return items;
  } catch {
    return [];
  }
}

export async function submitPublicInquiry(input: {
  parentName: string;
  email: string;
  phone: string;
  studentName: string;
  gradeLevel: string;
  subjectInterest: string;
  preferredMode: ClassFormat;
  message: string;
}): Promise<void> {
  const id = makeDocId('inq');
  try {
    await setDoc(doc(db, 'inquiries', id), {
      parentName: input.parentName.trim().slice(0, 100),
      email: input.email.trim().toLowerCase().slice(0, 160),
      phone: input.phone.trim().slice(0, 40),
      studentName: input.studentName.trim().slice(0, 100),
      gradeLevel: input.gradeLevel.trim().slice(0, 40),
      subjectInterest: input.subjectInterest.trim().slice(0, 100),
      preferredMode: input.preferredMode,
      message: input.message.trim().slice(0, 800),
      status: 'New',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `inquiries/${id}`);
  }
}

export async function fetchPortalData(uid: string, isAdmin: boolean, isStaff: boolean, email?: string) {
  try {
    const coursesQ = isStaff
      ? query(collection(db, 'courses'), limit(50))
      : query(collection(db, 'courses'), where('isPublic', '==', true), limit(50));
    const sessionsQ = query(
      collection(db, 'sessions'),
      where('visibility', '==', 'enrolled'),
      limit(50),
    );
    const studentsQ = isStaff
      ? query(collection(db, 'students'), limit(80))
      : query(collection(db, 'students'), where('parentUid', '==', uid), limit(20));
    const attendanceQ = isStaff
      ? query(collection(db, 'attendance'), limit(100))
      : query(collection(db, 'attendance'), where('parentUid', '==', uid), limit(50));
    const assessmentsQ = isStaff
      ? query(collection(db, 'assessments'), limit(100))
      : query(collection(db, 'assessments'), where('parentUid', '==', uid), limit(50));
    const invoicesQ = isAdmin
      ? query(collection(db, 'invoices'), limit(100))
      : query(collection(db, 'invoices'), where('parentUid', '==', uid), limit(50));
    const paymentsQ = isAdmin
      ? query(collection(db, 'payments'), limit(100))
      : query(collection(db, 'payments'), where('parentUid', '==', uid), limit(50));
    const quizAttemptsQ = isStaff
      ? query(collection(db, 'quizAttempts'), limit(100))
      : query(collection(db, 'quizAttempts'), where('studentUid', '==', uid), limit(50));
    const resourcesQ = query(
      collection(db, 'resources'),
      where('visibility', '==', 'enrolled'),
      limit(60),
    );
    const eczQuizzesQ = query(collection(db, 'eczQuizzes'), limit(100));

    const [
      coursesSnap,
      sessionsSnap,
      studentsSnap,
      attendanceSnap,
      assessmentsSnap,
      invoicesSnap,
      paymentsSnap,
      quizAttemptsSnap,
      resourcesSnap,
      eczQuizzesSnap,
    ] = await Promise.all([
      getDocs(coursesQ),
      getDocs(sessionsQ),
      getDocs(studentsQ),
      getDocs(attendanceQ),
      getDocs(assessmentsQ),
      getDocs(invoicesQ),
      getDocs(paymentsQ),
      getDocs(quizAttemptsQ),
      getDocs(resourcesQ),
      getDocs(eczQuizzesQ),
    ]);

    let inquiries: Inquiry[] = [];
    let tutorInvites: TutorInvite[] = [];
    let adminInvites: AdminInvite[] = [];
    let publicTutors: PublicTutor[] = [];
    let myAssignedSubjects: string[] = [];
    let myPermissions: string[] = [];
    const isOwnerEmail = Boolean(email && isDirectorOwnerEmail(email));
    if (isAdmin) {
      const [inquiriesSnap, tutorsSnap, adminsSnap, pubTutorsSnap] = await Promise.all([
        getDocs(query(collection(db, 'inquiries'), limit(60))),
        getDocs(query(collection(db, 'tutorInvites'), limit(40))),
        getDocs(query(collection(db, 'adminInvites'), limit(30))),
        getDocs(query(collection(db, 'publicTutors'), limit(30))),
      ]);
      inquiries = inquiriesSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Inquiry, 'id'>)}));
      tutorInvites = tutorsSnap.docs.map((d) => mapTutorInviteDoc(d.id, d.data() as Record<string, unknown>));
      adminInvites = adminsSnap.docs.map((d) => mapAdminInviteDoc(d.id, d.data() as Record<string, unknown>));
      publicTutors = pubTutorsSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<PublicTutor, 'id'>)}));
      if (isOwnerEmail) {
        myPermissions = [...ADMIN_POSITION_PRESETS[0].defaultPermissions];
      } else if (email) {
        const myAdminInv = adminInvites.find(
          (a) => a.email.toLowerCase() === email.trim().toLowerCase() || (a.linkedUid && a.linkedUid === uid),
        );
        myPermissions =
          myAdminInv?.permissions && myAdminInv.permissions.length > 0
            ? [...myAdminInv.permissions]
            : [...ADMIN_POSITION_PRESETS[0].defaultPermissions];
      } else {
        myPermissions = [...ADMIN_POSITION_PRESETS[0].defaultPermissions];
      }
    } else if (isStaff && email) {
      try {
        const myInvSnap = await getDoc(doc(db, 'tutorInvites', emailInviteKey(email)));
        if (myInvSnap.exists()) {
          const invite = mapTutorInviteDoc(myInvSnap.id, myInvSnap.data() as Record<string, unknown>);
          myAssignedSubjects = invite.assignedSubjects || [];
          myPermissions =
            invite.permissions && invite.permissions.length > 0
              ? [...invite.permissions]
              : [...TUTOR_POSITION_PRESETS[0].defaultPermissions];
        } else {
          myPermissions = [...TUTOR_POSITION_PRESETS[0].defaultPermissions];
        }
      } catch {
        myAssignedSubjects = [];
        myPermissions = [...TUTOR_POSITION_PRESETS[0].defaultPermissions];
      }
    }

    return {
      courses: coursesSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Course, 'id'>)})),
      sessions: sessionsSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<ClassSession, 'id'>)})),
      students: studentsSnap.docs.map((d) => mapStudentDoc(d.id, d.data() as Record<string, unknown>)),
      attendance: attendanceSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<AttendanceRecord, 'id'>)})),
      assessments: assessmentsSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Assessment, 'id'>)})),
      invoices: invoicesSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<Invoice, 'id'>)})),
      payments: paymentsSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<PaymentReceipt, 'id'>)})),
      quizAttempts: quizAttemptsSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<QuizAttempt, 'id'>)})),
      customQuizzes: eczQuizzesSnap.docs
        .map((d) => mapEczQuizDoc(d.id, d.data() as Record<string, unknown>))
        .filter((q): q is QuizSet => q !== null)
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)),
      resources: resourcesSnap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<ResourceItem, 'id'>)})),
      inquiries,
      tutorInvites,
      adminInvites,
      publicTutors,
      myAssignedSubjects,
      myPermissions,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'portal');
  }
}

export async function createCourse(input: {
  title: string;
  subject: SubjectCategory;
  level: string;
  format: ClassFormat;
  tutorName: string;
  schedule: string;
  monthlyFee: number;
  capacity: number;
  description: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const id = makeDocId('course');
  const roomId = sanitizeId(`kb-${input.title}`) || id;
  try {
    await setDoc(doc(db, 'courses', id), {
      title: input.title.trim().slice(0, 120),
      subject: input.subject,
      level: input.level.trim().slice(0, 60),
      format: input.format,
      tutorName: input.tutorName.trim().slice(0, 100),
      schedule: input.schedule.trim().slice(0, 120),
      monthlyFee: Math.max(0, Math.min(10000, Number(input.monthlyFee) || 0)),
      capacity: Math.max(1, Math.min(100, Number(input.capacity) || 6)),
      enrolledCount: 0,
      roomId,
      description: input.description.trim().slice(0, 600),
      isPublic: true,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `courses/${id}`);
  }
}

export async function updateAllCourseFees(courseIds: string[], monthlyFee: number): Promise<void> {
  if (courseIds.length === 0) return;
  const batch = writeBatch(db);
  for (const id of courseIds) {
    batch.update(doc(db, 'courses', id), {
      monthlyFee: Math.max(0, Math.min(50000, Number(monthlyFee) || 0)),
      updatedAt: serverTimestamp(),
    });
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'courses');
  }
}

export async function createStudent(input: {
  fullName: string;
  gradeLevel: string;
  parentUid?: string;
  parentName: string;
  parentEmail: string;
  primaryCourse: string;
  monthlyFeeDue: number;
  status: StudentStatus;
  paymentDate?: string;
  expiryDate?: string;
  paidSubjects?: string[];
  feeStatus?: FeeStatus;
  notes: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const id = makeDocId('stu');
  const paidSubjectsCsv = formatSubjectsCsv(input.paidSubjects || []);
  const primaryCourseClean = (input.primaryCourse.trim() || 'General Tuition').slice(0, 120);
  try {
    await setDoc(doc(db, 'students', id), {
      fullName: input.fullName.trim().slice(0, 100),
      gradeLevel: (input.gradeLevel.trim() || 'Grade 12').slice(0, 40),
      parentUid: (input.parentUid || '').trim().slice(0, 128),
      parentName: input.parentName.trim().slice(0, 100),
      parentEmail: input.parentEmail.trim().toLowerCase().slice(0, 160),
      primaryCourse: primaryCourseClean.length >= 2 ? primaryCourseClean : 'General Tuition',
      attendanceRate: 100,
      feeStatus: input.feeStatus || (input.paymentDate || paidSubjectsCsv ? 'Paid' : 'Pending'),
      monthlyFeeDue: Math.max(0, Math.min(20000, Number(input.monthlyFeeDue) || 0)),
      status: input.status,
      paymentDate: (input.paymentDate || '').trim().slice(0, 20),
      expiryDate: (input.expiryDate || '').trim().slice(0, 20),
      paidSubjectsCsv,
      notes: input.notes.trim().slice(0, 500),
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `students/${id}`);
  }
}

export async function updateStudentFeeStatus(studentId: string, feeStatus: FeeStatus): Promise<void> {
  try {
    await updateDoc(doc(db, 'students', studentId), {
      feeStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${studentId}`);
  }
}

export async function updateStudentStatus(studentId: string, status: StudentStatus): Promise<void> {
  try {
    await updateDoc(doc(db, 'students', studentId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${studentId}`);
  }
}

export async function updateStudentBilling(
  studentId: string,
  updates: {
    paymentDate: string;
    expiryDate: string;
    feeStatus?: FeeStatus;
    status?: StudentStatus;
  },
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      paymentDate: updates.paymentDate.trim().slice(0, 20),
      expiryDate: updates.expiryDate.trim().slice(0, 20),
      updatedAt: serverTimestamp(),
    };
    if (updates.feeStatus) payload.feeStatus = updates.feeStatus;
    if (updates.status) payload.status = updates.status;
    await updateDoc(doc(db, 'students', studentId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${studentId}`);
  }
}

export async function updateStudentPaidSubjects(
  studentId: string,
  paidSubjects: string[],
  monthlyFeeDue?: number,
  syncFeeStatus = true,
): Promise<void> {
  try {
    const paidSubjectsCsv = formatSubjectsCsv(paidSubjects);
    const payload: Record<string, unknown> = {
      paidSubjectsCsv,
      updatedAt: serverTimestamp(),
    };
    if (syncFeeStatus) {
      payload.feeStatus = paidSubjects.length > 0 ? 'Paid' : 'Pending';
    }
    if (typeof monthlyFeeDue === 'number') {
      payload.monthlyFeeDue = Math.max(0, Math.min(20000, monthlyFeeDue));
    }
    await updateDoc(doc(db, 'students', studentId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${studentId}`);
  }
}

export async function updateStudentProfile(
  studentId: string,
  updates: {
    fullName: string;
    gradeLevel: string;
    parentName: string;
    parentEmail: string;
    primaryCourse: string;
    monthlyFeeDue: number;
    feeStatus: FeeStatus;
    status: StudentStatus;
    notes: string;
  },
): Promise<void> {
  try {
    const cleanName = updates.fullName.trim().slice(0, 100);
    const cleanGrade = (updates.gradeLevel.trim() || 'Grade 12').slice(0, 40);
    const cleanParentName = (updates.parentName.trim() || cleanName).slice(0, 100);
    const cleanParentEmail = updates.parentEmail.trim().toLowerCase().slice(0, 160);
    const cleanCourse = (updates.primaryCourse.trim() || 'General Tuition').slice(0, 120);
    await updateDoc(doc(db, 'students', studentId), {
      fullName: cleanName.length >= 2 ? cleanName : 'Learner',
      gradeLevel: cleanGrade,
      parentName: cleanParentName.length >= 2 ? cleanParentName : cleanName,
      parentEmail: cleanParentEmail,
      primaryCourse: cleanCourse.length >= 2 ? cleanCourse : 'General Tuition',
      monthlyFeeDue: Math.max(0, Math.min(50000, Number(updates.monthlyFeeDue) || 0)),
      feeStatus: updates.feeStatus,
      status: updates.status,
      notes: updates.notes.trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${studentId}`);
  }
}

export async function updateStudentNotes(studentId: string, notes: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'students', studentId), {
      notes: notes.trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `students/${studentId}`);
  }
}

export async function deleteStudentRecord(
  studentId: string,
  linkedUserUid?: string,
): Promise<{deletedUserProfile: boolean}> {
  try {
    await deleteDoc(doc(db, 'students', studentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `students/${studentId}`);
  }
  const cleanUid = (linkedUserUid || '').trim();
  const currentUid = auth.currentUser?.uid || '';
  if (cleanUid && cleanUid !== currentUid && /^[a-zA-Z0-9_-]{1,128}$/.test(cleanUid)) {
    try {
      await deleteDoc(doc(db, 'users', cleanUid));
      return {deletedUserProfile: true};
    } catch {
      // Student roster doc is already deleted; user profile cleanup is best-effort
      return {deletedUserProfile: false};
    }
  }
  return {deletedUserProfile: false};
}

export async function createClassSession(input: {
  courseId: string;
  courseTitle: string;
  subject: string;
  tutorName: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  mode: ClassFormat;
  meetingProvider: MeetingProvider;
  meetingUrl: string;
  status: SessionStatus;
  roomId?: string;
}): Promise<ClassSession> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const id = makeDocId('sess');
  const roomId = sanitizeId(input.roomId || `kb-${input.subject}-${input.courseTitle}-${id.slice(-4)}`) || id;
  const sessionData: ClassSession = {
    id,
    courseId: input.courseId.slice(0, 128),
    courseTitle: input.courseTitle.trim().slice(0, 120),
    subject: input.subject.trim().slice(0, 60),
    tutorName: input.tutorName.trim().slice(0, 100),
    dateLabel: input.dateLabel.trim().slice(0, 40),
    startTime: input.startTime.trim().slice(0, 20),
    endTime: input.endTime.trim().slice(0, 20),
    mode: input.mode,
    roomId,
    meetingProvider: input.meetingProvider,
    meetingUrl: input.meetingUrl.trim().slice(0, 300),
    status: input.status,
    visibility: 'enrolled',
    createdByUid: uid,
  };
  try {
    await setDoc(doc(db, 'sessions', id), {
      courseId: sessionData.courseId,
      courseTitle: sessionData.courseTitle,
      subject: sessionData.subject,
      tutorName: sessionData.tutorName,
      dateLabel: sessionData.dateLabel,
      startTime: sessionData.startTime,
      endTime: sessionData.endTime,
      mode: sessionData.mode,
      roomId: sessionData.roomId,
      meetingProvider: sessionData.meetingProvider,
      meetingUrl: sessionData.meetingUrl,
      status: sessionData.status,
      visibility: sessionData.visibility,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return sessionData;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `sessions/${id}`);
  }
}

export async function updateSessionStatus(sessionId: string, status: SessionStatus): Promise<void> {
  try {
    await updateDoc(doc(db, 'sessions', sessionId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sessions/${sessionId}`);
  }
}

export async function endAllLiveSessions(sessionIds: string[]): Promise<number> {
  const validIds = sessionIds.filter((id) => id && !id.startsWith('instant-') && id !== 'preview-session');
  if (validIds.length === 0) return 0;
  try {
    const batch = writeBatch(db);
    validIds.forEach((id) => {
      batch.update(doc(db, 'sessions', id), {
        status: 'Completed',
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    return validIds.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'sessions');
  }
}

export async function deleteClassSession(sessionId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'sessions', sessionId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `sessions/${sessionId}`);
  }
}

export async function logAttendance(input: {
  sessionId: string;
  courseTitle: string;
  studentId: string;
  studentName: string;
  parentUid: string;
  dateLabel: string;
  status: AttendanceStatus;
  joinedVia: 'In-Center' | 'Online Classroom' | 'Manual Log';
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const id = makeDocId('att');
  try {
    await setDoc(doc(db, 'attendance', id), {
      sessionId: sanitizeId(input.sessionId) || 'session-1',
      courseTitle: input.courseTitle.trim().slice(0, 120),
      studentId: sanitizeId(input.studentId) || uid,
      studentName: input.studentName.trim().slice(0, 100),
      parentUid: input.parentUid.slice(0, 128),
      dateLabel: input.dateLabel.trim().slice(0, 40),
      status: input.status,
      joinedVia: input.joinedVia,
      recordedByUid: uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `attendance/${id}`);
  }
}

export async function createAssessment(input: {
  studentId: string;
  studentName: string;
  parentUid: string;
  courseTitle: string;
  title: string;
  score: number;
  maxScore: number;
  gradeLabel: string;
  feedback: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const id = makeDocId('grade');
  const maxScore = Math.max(1, Math.min(1000, Number(input.maxScore) || 100));
  const score = Math.max(0, Math.min(maxScore, Number(input.score) || 0));
  try {
    await setDoc(doc(db, 'assessments', id), {
      studentId: input.studentId,
      studentName: input.studentName.trim().slice(0, 100),
      parentUid: input.parentUid.slice(0, 128),
      courseTitle: input.courseTitle.trim().slice(0, 120),
      title: input.title.trim().slice(0, 120),
      score,
      maxScore,
      gradeLabel: input.gradeLabel.trim().slice(0, 16),
      feedback: input.feedback.trim().slice(0, 600),
      authorUid: uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `assessments/${id}`);
  }
}

export async function updateAssessment(
  assessmentId: string,
  input: {
    title: string;
    score: number;
    maxScore: number;
    gradeLabel: string;
    feedback: string;
  },
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const maxScore = Math.max(1, Math.min(1000, Number(input.maxScore) || 100));
  const score = Math.max(0, Math.min(maxScore, Number(input.score) || 0));
  try {
    await updateDoc(doc(db, 'assessments', assessmentId), {
      title: input.title.trim().slice(0, 120),
      score,
      maxScore,
      gradeLabel: input.gradeLabel.trim().slice(0, 16),
      feedback: input.feedback.trim().slice(0, 600),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assessments/${assessmentId}`);
  }
}

export async function deleteAssessment(assessmentId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'assessments', assessmentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `assessments/${assessmentId}`);
  }
}

export interface BatchAssessmentEntry {
  existingId?: string;
  studentId: string;
  studentName: string;
  parentUid: string;
  courseTitle: string;
  title: string;
  score: number;
  maxScore: number;
  gradeLabel: string;
  feedback: string;
}

export async function batchSaveAssessments(entries: BatchAssessmentEntry[]): Promise<number> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  if (entries.length === 0) return 0;

  // Firestore writeBatch supports up to 500 operations; chunk safely at 400.
  let savedCount = 0;
  for (let i = 0; i < entries.length; i += 400) {
    const chunk = entries.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const entry of chunk) {
      const maxScore = Math.max(1, Math.min(1000, Number(entry.maxScore) || 100));
      const score = Math.max(0, Math.min(maxScore, Number(entry.score) || 0));
      const cleanTitle = entry.title.trim().slice(0, 120);
      const cleanGrade = entry.gradeLabel.trim().slice(0, 16);
      const cleanFeedback = entry.feedback.trim().slice(0, 600);
      if (entry.existingId) {
        batch.update(doc(db, 'assessments', entry.existingId), {
          title: cleanTitle,
          score,
          maxScore,
          gradeLabel: cleanGrade,
          feedback: cleanFeedback,
        });
      } else {
        const id = makeDocId('grade');
        batch.set(doc(db, 'assessments', id), {
          studentId: entry.studentId,
          studentName: entry.studentName.trim().slice(0, 100),
          parentUid: entry.parentUid.slice(0, 128),
          courseTitle: entry.courseTitle.trim().slice(0, 120),
          title: cleanTitle,
          score,
          maxScore,
          gradeLabel: cleanGrade,
          feedback: cleanFeedback,
          authorUid: uid,
          createdAt: serverTimestamp(),
        });
      }
      savedCount += 1;
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'assessments');
    }
  }
  return savedCount;
}

export async function createInvoice(input: {
  studentId: string;
  studentName: string;
  parentUid: string;
  periodLabel: string;
  amount: number;
  dueDate: string;
  status: FeeStatus;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const id = makeDocId('inv');
  try {
    await setDoc(doc(db, 'invoices', id), {
      studentId: input.studentId,
      studentName: input.studentName.trim().slice(0, 100),
      parentUid: input.parentUid.slice(0, 128),
      periodLabel: input.periodLabel.trim().slice(0, 60),
      amount: Math.max(0, Math.min(50000, Number(input.amount) || 0)),
      dueDate: input.dueDate.trim().slice(0, 30),
      status: input.status,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `invoices/${id}`);
  }
}

export async function updateInvoiceStatus(invoiceId: string, status: FeeStatus): Promise<void> {
  try {
    await updateDoc(doc(db, 'invoices', invoiceId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `invoices/${invoiceId}`);
  }
}

export async function createResource(input: {
  courseTitle: string;
  title: string;
  kind: ResourceKind;
  url: string;
  summary: string;
  authorName: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const id = makeDocId('res');
  try {
    await setDoc(doc(db, 'resources', id), {
      courseTitle: input.courseTitle.trim().slice(0, 120),
      title: input.title.trim().slice(0, 120),
      kind: input.kind,
      url: input.url.trim().slice(0, 300),
      summary: input.summary.trim().slice(0, 400),
      visibility: 'enrolled',
      authorUid: uid,
      authorName: input.authorName.trim().slice(0, 100),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `resources/${id}`);
  }
}

export async function deleteResource(resourceId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'resources', resourceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `resources/${resourceId}`);
  }
}

export async function updateInquiryStatus(inquiryId: string, status: InquiryStatus): Promise<void> {
  try {
    await updateDoc(doc(db, 'inquiries', inquiryId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `inquiries/${inquiryId}`);
  }
}

export async function submitMobileMoneyPayment(input: {
  invoiceId: string;
  studentName: string;
  periodLabel: string;
  network: MobileMoneyNetwork;
  senderPhone: string;
  reference: string;
  amount: number;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const id = makeDocId('pay');
  const receiptNumber = `KB-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
  try {
    await setDoc(doc(db, 'payments', id), {
      invoiceId: sanitizeId(input.invoiceId) || 'invoice-manual',
      studentName: input.studentName.trim().slice(0, 100),
      parentUid: uid,
      network: input.network,
      senderPhone: input.senderPhone.trim().slice(0, 30),
      reference: input.reference.trim().slice(0, 60),
      amount: Math.max(1, Math.min(50000, Number(input.amount) || 0)),
      status: 'Submitted' as PaymentStatus,
      receiptNumber,
      periodLabel: input.periodLabel.trim().slice(0, 60),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `payments/${id}`);
  }
}

export async function verifyMobileMoneyPayment(
  paymentId: string,
  invoiceId: string,
  status: PaymentStatus,
  studentUnlock?: {
    studentId: string;
    paidSubjects: string[];
    paymentDate: string;
    expiryDate: string;
  },
): Promise<{studentUpdated: boolean}> {
  let studentUpdated = false;
  try {
    await updateDoc(doc(db, 'payments', paymentId), {
      status,
      updatedAt: serverTimestamp(),
    });
    if (status === 'Verified' && invoiceId && invoiceId !== 'invoice-manual') {
      try {
        await updateDoc(doc(db, 'invoices', invoiceId), {
          status: 'Paid',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Invoice may have been deleted or removed separately; receipt stays Verified
      }
    }
    if (status === 'Verified' && studentUnlock?.studentId) {
      const paidSubjectsCsv = formatSubjectsCsv(studentUnlock.paidSubjects);
      const payload: Record<string, unknown> = {
        feeStatus: 'Paid',
        paymentDate: studentUnlock.paymentDate.trim().slice(0, 20),
        expiryDate: studentUnlock.expiryDate.trim().slice(0, 20),
        updatedAt: serverTimestamp(),
      };
      if (paidSubjectsCsv) {
        payload.paidSubjectsCsv = paidSubjectsCsv;
      }
      await updateDoc(doc(db, 'students', studentUnlock.studentId), payload);
      studentUpdated = true;
    }
    return {studentUpdated};
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payments/${paymentId}`);
  }
}

export async function saveQuizAttempt(input: {
  studentName: string;
  subject: string;
  quizTitle: string;
  score: number;
  totalQuestions: number;
  eczGrade: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const id = makeDocId('quiz');
  try {
    await setDoc(doc(db, 'quizAttempts', id), {
      studentUid: uid,
      studentName: input.studentName.trim().slice(0, 100),
      subject: input.subject.trim().slice(0, 60),
      quizTitle: input.quizTitle.trim().slice(0, 120),
      score: Math.max(0, Math.min(200, Math.round(input.score))),
      totalQuestions: Math.max(1, Math.min(200, Math.round(input.totalQuestions))),
      eczGrade: input.eczGrade.trim().slice(0, 30),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `quizAttempts/${id}`);
  }
}

function mapEczQuizDoc(id: string, raw: Record<string, unknown>): QuizSet | null {
  try {
    const rawJson = typeof raw.questionsJson === 'string' ? raw.questionsJson : '[]';
    const parsed = JSON.parse(rawJson) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const questions: QuizQuestion[] = parsed
      .filter(
        (item): item is Record<string, unknown> =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof (item as Record<string, unknown>).prompt === 'string' &&
          Array.isArray((item as Record<string, unknown>).options),
      )
      .map((q, idx) => ({
        id: String(q.id || `q-${idx + 1}`),
        prompt: String(q.prompt).trim(),
        options: (q.options as unknown[]).map((opt) => String(opt || '')).slice(0, 6),
        correctIndex: Math.max(0, Math.min(5, Math.round(Number(q.correctIndex) || 0))),
        explanation: String(q.explanation || '').trim(),
      }))
      .filter((q) => q.prompt.length > 0 && q.options.length >= 2);
    if (questions.length === 0) return null;
    const ts = raw.createdAt as {toMillis?: () => number} | undefined;
    return {
      id,
      subject: String(raw.subject || 'General').trim(),
      title: String(raw.title || 'ECZ Quiz').trim(),
      paperCode: String(raw.paperCode || 'Custom').trim(),
      level: String(raw.level || 'ECZ / GCE').trim(),
      durationMinutes: Math.max(1, Math.min(180, Math.round(Number(raw.durationMinutes) || 15))),
      questions,
      isCustom: true,
      createdByUid: String(raw.createdByUid || ''),
      createdByName: String(raw.createdByName || 'Tutor'),
      createdAt: ts && typeof ts.toMillis === 'function' ? ts.toMillis() : Date.now(),
    };
  } catch {
    return null;
  }
}

export async function createEczQuiz(input: {
  subject: string;
  title: string;
  paperCode: string;
  level: string;
  durationMinutes: number;
  questions: QuizQuestion[];
  createdByName: string;
}): Promise<QuizSet> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const cleanQuestions: QuizQuestion[] = input.questions
    .slice(0, 50)
    .map((q, idx) => {
      const options = q.options.map((opt) => opt.trim().slice(0, 200)).filter(Boolean).slice(0, 6);
      return {
        id: `q${idx + 1}`,
        prompt: q.prompt.trim().slice(0, 500),
        options,
        correctIndex: Math.max(0, Math.min(Math.max(0, options.length - 1), Math.round(q.correctIndex))),
        explanation: (q.explanation || '').trim().slice(0, 400),
      };
    })
    .filter((q) => q.prompt.length > 0 && q.options.length >= 2);

  if (cleanQuestions.length === 0) {
    throw new Error('Add at least one complete question with at least two answer choices.');
  }
  const questionsJson = JSON.stringify(cleanQuestions);
  if (questionsJson.length > 30000) {
    throw new Error('This quiz is too long. Shorten the questions or split into two quizzes.');
  }

  const subject = input.subject.trim().slice(0, 60);
  const title = input.title.trim().slice(0, 140);
  const paperCode = (input.paperCode.trim() || 'Practice Quiz').slice(0, 40);
  const level = (input.level.trim() || 'Grades 10–12 & GCE').slice(0, 80);
  const durationMinutes = Math.max(1, Math.min(180, Math.round(Number(input.durationMinutes) || 15)));
  const createdByName = (input.createdByName.trim() || 'Tutor').slice(0, 80);

  const id = makeDocId('eczquiz');
  try {
    await setDoc(doc(db, 'eczQuizzes', id), {
      subject,
      title,
      paperCode,
      level,
      durationMinutes,
      questionCount: cleanQuestions.length,
      questionsJson,
      createdByUid: uid,
      createdByName,
      createdAt: serverTimestamp(),
    });
    return {
      id,
      subject,
      title,
      paperCode,
      level,
      durationMinutes,
      questions: cleanQuestions,
      isCustom: true,
      createdByUid: uid,
      createdByName,
      createdAt: Date.now(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `eczQuizzes/${id}`);
  }
}

export async function deleteEczQuiz(quizId: string): Promise<void> {
  const cleanId = sanitizeId(quizId);
  if (!cleanId) return;
  try {
    await deleteDoc(doc(db, 'eczQuizzes', cleanId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `eczQuizzes/${cleanId}`);
  }
}

export async function createTutorInvite(input: {
  email: string;
  fullName: string;
  subjectArea: string;
  assignedSubjects?: string[];
  position?: string;
  permissions?: string[];
  linkedUid?: string;
  phone: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const cleanEmail = input.email.trim().toLowerCase().slice(0, 160);
  const id = emailInviteKey(cleanEmail);
  const assignedSubjectsCsv = formatSubjectsCsv(
    input.assignedSubjects && input.assignedSubjects.length > 0
      ? input.assignedSubjects
      : parseSubjectsCsv(input.subjectArea),
  );
  const subjectArea = (assignedSubjectsCsv || input.subjectArea.trim() || 'General Tuition').slice(0, 100);
  const payload: Record<string, unknown> = {
    email: cleanEmail,
    fullName: input.fullName.trim().slice(0, 100),
    subjectArea,
    assignedSubjectsCsv,
    position: (input.position || 'Subject Tutor').trim().slice(0, 80),
    permissionsCsv: formatSubjectsCsv(input.permissions || []),
    phone: input.phone.trim().slice(0, 40),
    status: input.linkedUid ? 'Active' : 'Invited',
    createdByUid: uid,
    createdAt: serverTimestamp(),
  };
  if (input.linkedUid) {
    payload.linkedUid = input.linkedUid.trim().slice(0, 128);
  }
  try {
    await setDoc(doc(db, 'tutorInvites', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tutorInvites/${id}`);
  }
}

export async function updateTutorSubjects(
  inviteId: string,
  assignedSubjects: string[],
): Promise<void> {
  const assignedSubjectsCsv = formatSubjectsCsv(assignedSubjects);
  const subjectArea = (assignedSubjectsCsv || 'Unassigned').slice(0, 100);
  try {
    await updateDoc(doc(db, 'tutorInvites', inviteId), {
      assignedSubjectsCsv,
      subjectArea,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tutorInvites/${inviteId}`);
  }
}

export async function updateTutorPositionAndRoles(
  inviteId: string,
  position: string,
  permissions: string[],
): Promise<void> {
  try {
    await updateDoc(doc(db, 'tutorInvites', inviteId), {
      position: (position.trim() || 'Subject Tutor').slice(0, 80),
      permissionsCsv: formatSubjectsCsv(permissions),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tutorInvites/${inviteId}`);
  }
}

export async function deleteTutorInvite(inviteId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'tutorInvites', inviteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tutorInvites/${inviteId}`);
  }
}

export async function createAdminInvite(input: {
  email: string;
  fullName: string;
  position?: string;
  permissions?: string[];
  linkedUid?: string;
  phone: string;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const cleanEmail = input.email.trim().toLowerCase().slice(0, 160);
  const id = emailInviteKey(cleanEmail);
  const payload: Record<string, unknown> = {
    email: cleanEmail,
    fullName: input.fullName.trim().slice(0, 100),
    position: (input.position || 'Director').trim().slice(0, 80),
    permissionsCsv: formatSubjectsCsv(input.permissions || []),
    phone: input.phone.trim().slice(0, 40),
    status: input.linkedUid ? 'Active' : 'Invited',
    createdByUid: uid,
    createdAt: serverTimestamp(),
  };
  if (input.linkedUid) {
    payload.linkedUid = input.linkedUid.trim().slice(0, 128);
  }
  try {
    await setDoc(doc(db, 'adminInvites', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `adminInvites/${id}`);
  }
}

export async function updateAdminInviteRole(
  inviteId: string,
  position: string,
  permissions: string[],
): Promise<void> {
  try {
    await updateDoc(doc(db, 'adminInvites', inviteId), {
      position: (position.trim() || 'Center Administrator').slice(0, 80),
      permissionsCsv: formatSubjectsCsv(permissions),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `adminInvites/${inviteId}`);
  }
}

export async function deleteAdminInvite(inviteId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'adminInvites', inviteId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `adminInvites/${inviteId}`);
  }
}

export async function upsertPublicTutor(input: {
  id: string;
  fullName: string;
  roleTitle: string;
  credentials: string;
  subjects: string;
  bio: string;
  photoUrl: string;
  isPublic: boolean;
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const cleanId = sanitizeId(input.id) || makeDocId('tutor');
  const rawPhoto = input.photoUrl.trim();
  const safePhoto = rawPhoto && /^https?:\/\//i.test(rawPhoto) ? rawPhoto.slice(0, 300) : '';
  const ref = doc(db, 'publicTutors', cleanId);
  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        fullName: input.fullName.trim().slice(0, 100),
        roleTitle: input.roleTitle.trim().slice(0, 100) || 'Subject Tutor',
        credentials: input.credentials.trim().slice(0, 140),
        subjects: input.subjects.trim().slice(0, 140),
        bio: input.bio.trim().slice(0, 400),
        photoUrl: safePhoto,
        isPublic: input.isPublic,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        fullName: input.fullName.trim().slice(0, 100),
        roleTitle: input.roleTitle.trim().slice(0, 100) || 'Subject Tutor',
        credentials: input.credentials.trim().slice(0, 140),
        subjects: input.subjects.trim().slice(0, 140),
        bio: input.bio.trim().slice(0, 400),
        photoUrl: safePhoto,
        isPublic: input.isPublic,
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `publicTutors/${cleanId}`);
  }
}

export async function deletePublicTutor(tutorId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'publicTutors', tutorId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `publicTutors/${tutorId}`);
  }
}

export async function seedSampleCenterData(): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const batch = writeBatch(db);

  for (const c of PUBLIC_COURSES_FALLBACK.slice(0, 4)) {
    batch.set(doc(db, 'courses', c.id), {
      title: c.title,
      subject: c.subject,
      level: c.level,
      format: c.format,
      tutorName: c.tutorName,
      schedule: c.schedule,
      monthlyFee: c.monthlyFee,
      capacity: c.capacity,
      enrolledCount: c.enrolledCount,
      roomId: c.roomId,
      description: c.description,
      isPublic: true,
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(doc(db, 'students', 'stu-chibesa-mulenga'), {
    fullName: 'Chibesa Mulenga',
    gradeLevel: 'Grade 12',
    parentUid: uid,
    parentName: 'Mrs. G. Mulenga',
    parentEmail: 'g.mulenga@example.zm',
    primaryCourse: 'ECZ Mathematics (4024) — SC & GCE',
    attendanceRate: 96,
    feeStatus: 'Paid',
    monthlyFeeDue: 100,
    status: 'Active',
    notes: 'Targeting Distinction (1) in ECZ Paper 1 & 2; strong on trigonometry.',
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'students', 'stu-mutinta-hachonda'), {
    fullName: 'Mutinta Hachonda',
    gradeLevel: 'Grade 11',
    parentUid: uid,
    parentName: 'Mr. C. Hachonda',
    parentEmail: 'c.hachonda@example.zm',
    primaryCourse: 'Pure Physics & Chemistry (5054 / 5070)',
    attendanceRate: 92,
    feeStatus: 'Pending',
    monthlyFeeDue: 100,
    status: 'Active',
    notes: 'Actively participates in online live whiteboard sessions from home.',
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'sessions', 'sess-ecz-maths-live'), {
    courseId: 'course-ecz-maths-4024',
    courseTitle: 'ECZ Mathematics (4024) — SC & GCE',
    subject: 'Mathematics',
    tutorName: 'Mathematics Department Tutor',
    dateLabel: 'Today',
    startTime: '16:30',
    endTime: '18:00',
    mode: 'Hybrid',
    roomId: 'kb-monze-maths-4024',
    meetingProvider: 'Jitsi Built-In',
    meetingUrl: '',
    status: 'Scheduled',
    visibility: 'enrolled',
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'sessions', 'sess-pure-sciences'), {
    courseId: 'course-pure-sciences',
    courseTitle: 'Pure Physics & Chemistry (5054 / 5070)',
    subject: 'Sciences',
    tutorName: 'Mr. Lovewell Moonze',
    dateLabel: 'Tomorrow',
    startTime: '16:00',
    endTime: '17:30',
    mode: 'Online Live',
    roomId: 'kb-monze-sciences',
    meetingProvider: 'Jitsi Built-In',
    meetingUrl: '',
    status: 'Scheduled',
    visibility: 'enrolled',
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'assessments', 'grade-chibesa-mock'), {
    studentId: 'stu-chibesa-mulenga',
    studentName: 'Chibesa Mulenga',
    parentUid: uid,
    courseTitle: 'ECZ Mathematics (4024) — SC & GCE',
    title: 'ECZ Mock Paper 2 — Trigonometry & Matrices',
    score: 86,
    maxScore: 100,
    gradeLabel: '1 – Distinction',
    feedback: 'Clear method marks across Section B. Double-check bearing angle rounding.',
    authorUid: uid,
    createdAt: serverTimestamp(),
  });

  batch.set(doc(db, 'invoices', 'inv-term1-chibesa'), {
    studentId: 'stu-chibesa-mulenga',
    studentName: 'Chibesa Mulenga',
    parentUid: uid,
    periodLabel: 'Term 1 — January',
    amount: 100,
    dueDate: '2027-01-12',
    status: 'Paid',
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'invoices', 'inv-term1-mutinta'), {
    studentId: 'stu-mutinta-hachonda',
    studentName: 'Mutinta Hachonda',
    parentUid: uid,
    periodLabel: 'Term 1 — January',
    amount: 100,
    dueDate: '2027-01-12',
    status: 'Pending',
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'resources', 'res-ecz-maths-pack'), {
    courseTitle: 'ECZ Mathematics (4024) — SC & GCE',
    title: 'ECZ Paper 2 Past Questions (2021–2025)',
    kind: 'Past Paper',
    url: '',
    summary: 'Graded ECZ past-paper practice pack covering matrices, vectors, linear programming, and circle theorems.',
    visibility: 'enrolled',
    authorUid: uid,
    authorName: 'Mathematics Department Tutor',
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'seed');
  }
}

/* -------------------------------------------------------------------------- */
/* Partner Schools (Report Cards Only mode)                                   */
/* -------------------------------------------------------------------------- */

function mapSchoolDoc(id: string, raw: Record<string, unknown>): SchoolRecord {
  return {
    id,
    name: String(raw.name || 'Partner School'),
    location: String(raw.location || ''),
    phone: String(raw.phone || ''),
    motto: String(raw.motto || ''),
    headTeacher: String(raw.headTeacher || 'Head Teacher'),
    adminEmail: String(raw.adminEmail || '').toLowerCase(),
    linkedUid: typeof raw.linkedUid === 'string' && raw.linkedUid ? raw.linkedUid : undefined,
  };
}

export async function fetchAllSchools(): Promise<SchoolRecord[]> {
  try {
    const snap = await getDocs(query(collection(db, 'schools'), limit(50)));
    return snap.docs
      .map((d) => mapSchoolDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    console.warn('Could not load schools list:', error);
    return [];
  }
}

export async function fetchMySchools(uid: string, email?: string): Promise<SchoolRecord[]> {
  const found = new Map<string, SchoolRecord>();
  const cleanEmail = (email || '').trim().toLowerCase();
  if (cleanEmail) {
    try {
      const snap = await getDocs(
        query(collection(db, 'schools'), where('adminEmail', '==', cleanEmail), limit(10)),
      );
      snap.docs.forEach((d) => found.set(d.id, mapSchoolDoc(d.id, d.data() as Record<string, unknown>)));
    } catch {
      // Not assigned to any school by email.
    }
  }
  if (found.size === 0 && uid) {
    try {
      const snap = await getDocs(
        query(collection(db, 'schools'), where('linkedUid', '==', uid), limit(10)),
      );
      snap.docs.forEach((d) => found.set(d.id, mapSchoolDoc(d.id, d.data() as Record<string, unknown>)));
    } catch {
      // Not linked to any school by UID.
    }
  }
  return Array.from(found.values()).sort((a, b) => a.name.localeCompare(b.name));
}

export async function createSchool(input: {
  name: string;
  location: string;
  phone: string;
  motto: string;
  headTeacher: string;
  adminEmail: string;
  linkedUid?: string;
}): Promise<SchoolRecord> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const id = `school-${sanitizeId(input.name).slice(0, 28)}-${Date.now().toString(36)}`;
  const name = input.name.trim().slice(0, 120);
  const location = input.location.trim().slice(0, 120);
  const phone = input.phone.trim().slice(0, 40);
  const motto = input.motto.trim().slice(0, 140);
  const headTeacher = (input.headTeacher.trim() || 'Head Teacher').slice(0, 100);
  const adminEmail = input.adminEmail.trim().toLowerCase().slice(0, 160);
  const linkedUid = input.linkedUid?.trim().slice(0, 128) || '';
  const payload: Record<string, unknown> = {
    name,
    location,
    phone,
    motto,
    headTeacher,
    adminEmail,
    createdByUid: uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (linkedUid) {
    payload.linkedUid = linkedUid;
  }
  try {
    await setDoc(doc(db, 'schools', id), payload);
    return {
      id,
      name,
      location,
      phone,
      motto,
      headTeacher,
      adminEmail,
      ...(linkedUid ? {linkedUid} : {}),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `schools/${id}`);
  }
}

export async function updateSchoolDetails(
  schoolId: string,
  input: {
    name: string;
    location: string;
    phone: string;
    motto: string;
    headTeacher: string;
    adminEmail?: string;
    linkedUid?: string;
  },
): Promise<void> {
  const payload: Record<string, unknown> = {
    name: input.name.trim().slice(0, 120),
    location: input.location.trim().slice(0, 120),
    phone: input.phone.trim().slice(0, 40),
    motto: input.motto.trim().slice(0, 140),
    headTeacher: (input.headTeacher.trim() || 'Head Teacher').slice(0, 100),
    updatedAt: serverTimestamp(),
  };
  if (typeof input.adminEmail === 'string' && input.adminEmail.trim()) {
    payload.adminEmail = input.adminEmail.trim().toLowerCase().slice(0, 160);
  }
  if (typeof input.linkedUid === 'string' && input.linkedUid.trim()) {
    payload.linkedUid = input.linkedUid.trim().slice(0, 128);
  }
  try {
    await updateDoc(doc(db, 'schools', schoolId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `schools/${schoolId}`);
  }
}

export async function deleteSchoolRecord(schoolId: string): Promise<void> {
  try {
    const [learnersSnap, resultsSnap] = await Promise.all([
      getDocs(query(collection(db, 'schools', schoolId, 'learners'), limit(500))),
      getDocs(query(collection(db, 'schools', schoolId, 'results'), limit(500))),
    ]);
    const refs = [
      ...learnersSnap.docs.map((d) => d.ref),
      ...resultsSnap.docs.map((d) => d.ref),
      doc(db, 'schools', schoolId),
    ];
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      refs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `schools/${schoolId}`);
  }
}

export async function fetchSchoolReportData(schoolId: string): Promise<{
  learners: Student[];
  results: Assessment[];
}> {
  try {
    const [learnersSnap, resultsSnap] = await Promise.all([
      getDocs(query(collection(db, 'schools', schoolId, 'learners'), limit(300))),
      getDocs(query(collection(db, 'schools', schoolId, 'results'), limit(500))),
    ]);
    const learners: Student[] = learnersSnap.docs
      .map((d) => {
        const raw = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          fullName: String(raw.fullName || 'Learner'),
          gradeLevel: String(raw.gradeLevel || 'Grade 12'),
          parentUid: '',
          parentName: '',
          parentEmail: '',
          primaryCourse: 'General Studies',
          attendanceRate: 100,
          feeStatus: 'Paid' as const,
          monthlyFeeDue: 0,
          status: 'Active' as const,
          notes: String(raw.notes || ''),
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));

    const results: Assessment[] = resultsSnap.docs.map((d) => {
      const raw = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        studentId: String(raw.learnerId || ''),
        studentName: String(raw.learnerName || ''),
        parentUid: '',
        courseTitle: String(raw.subject || ''),
        title: String(raw.title || ''),
        score: Number(raw.score) || 0,
        maxScore: Number(raw.maxScore) || 100,
        gradeLabel: String(raw.gradeLabel || ''),
        feedback: String(raw.feedback || ''),
        authorUid: typeof raw.authorUid === 'string' ? raw.authorUid : undefined,
      };
    });
    return {learners, results};
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `schools/${schoolId}`);
  }
}

export async function createSchoolLearner(
  schoolId: string,
  input: {fullName: string; gradeLevel: string; notes?: string},
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const id = `lrn-${sanitizeId(input.fullName).slice(0, 24)}-${Date.now().toString(36)}`;
  try {
    await setDoc(doc(db, 'schools', schoolId, 'learners', id), {
      fullName: input.fullName.trim().slice(0, 100),
      gradeLevel: (input.gradeLevel.trim() || 'Grade 12').slice(0, 40),
      notes: (input.notes || '').trim().slice(0, 500),
      createdByUid: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `schools/${schoolId}/learners/${id}`);
  }
}

export async function batchCreateSchoolLearners(
  schoolId: string,
  names: string[],
  gradeLevel: string,
): Promise<number> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  const cleanNames = names
    .map((n) => n.trim().slice(0, 100))
    .filter((n) => n.length >= 2);
  if (cleanNames.length === 0) return 0;

  let added = 0;
  for (let i = 0; i < cleanNames.length; i += 400) {
    const chunk = cleanNames.slice(i, i + 400);
    const batch = writeBatch(db);
    chunk.forEach((fullName, idx) => {
      const id = `lrn-${Date.now().toString(36)}-${i + idx}-${Math.random().toString(36).slice(2, 6)}`;
      batch.set(doc(db, 'schools', schoolId, 'learners', id), {
        fullName,
        gradeLevel: (gradeLevel.trim() || 'Grade 12').slice(0, 40),
        notes: '',
        createdByUid: uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      added += 1;
    });
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `schools/${schoolId}/learners`);
    }
  }
  return added;
}

export async function updateSchoolLearnerNotes(
  schoolId: string,
  learnerId: string,
  notes: string,
): Promise<void> {
  try {
    await updateDoc(doc(db, 'schools', schoolId, 'learners', learnerId), {
      notes: notes.trim().slice(0, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `schools/${schoolId}/learners/${learnerId}`);
  }
}

export async function deleteSchoolLearner(schoolId: string, learnerId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'schools', schoolId, 'learners', learnerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `schools/${schoolId}/learners/${learnerId}`);
  }
}

export async function batchSaveSchoolResults(
  schoolId: string,
  entries: BatchAssessmentEntry[],
): Promise<number> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Not signed in');
  if (entries.length === 0) return 0;

  let savedCount = 0;
  for (let i = 0; i < entries.length; i += 400) {
    const chunk = entries.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const entry of chunk) {
      const maxScore = Math.max(1, Math.min(1000, Number(entry.maxScore) || 100));
      const score = Math.max(0, Math.min(maxScore, Number(entry.score) || 0));
      const cleanTitle = entry.title.trim().slice(0, 120);
      const cleanGrade = entry.gradeLabel.trim().slice(0, 16);
      const cleanFeedback = entry.feedback.trim().slice(0, 600);
      if (entry.existingId) {
        batch.update(doc(db, 'schools', schoolId, 'results', entry.existingId), {
          title: cleanTitle,
          score,
          maxScore,
          gradeLabel: cleanGrade,
          feedback: cleanFeedback,
        });
      } else {
        const id = `res-${sanitizeId(entry.studentId).slice(0, 16)}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
        batch.set(doc(db, 'schools', schoolId, 'results', id), {
          learnerId: entry.studentId,
          learnerName: entry.studentName.trim().slice(0, 100),
          subject: entry.courseTitle.trim().slice(0, 120),
          title: cleanTitle,
          score,
          maxScore,
          gradeLabel: cleanGrade,
          feedback: cleanFeedback,
          authorUid: uid,
          createdAt: serverTimestamp(),
        });
      }
      savedCount += 1;
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `schools/${schoolId}/results`);
    }
  }
  return savedCount;
}

export async function updateSchoolResult(
  schoolId: string,
  resultId: string,
  input: {
    title: string;
    score: number;
    maxScore: number;
    gradeLabel: string;
    feedback: string;
  },
): Promise<void> {
  const maxScore = Math.max(1, Math.min(1000, Number(input.maxScore) || 100));
  const score = Math.max(0, Math.min(maxScore, Number(input.score) || 0));
  try {
    await updateDoc(doc(db, 'schools', schoolId, 'results', resultId), {
      title: input.title.trim().slice(0, 120),
      score,
      maxScore,
      gradeLabel: input.gradeLabel.trim().slice(0, 16),
      feedback: input.feedback.trim().slice(0, 600),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `schools/${schoolId}/results/${resultId}`);
  }
}

export async function deleteSchoolResult(schoolId: string, resultId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'schools', schoolId, 'results', resultId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `schools/${schoolId}/results/${resultId}`);
  }
}
