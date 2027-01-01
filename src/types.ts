export type UserRole = 'admin' | 'tutor' | 'parent' | 'student';
export type SubjectCategory = 'Mathematics' | 'Sciences' | 'English' | 'Exam Prep' | 'Languages';
export type ClassFormat = 'In-Center' | 'Online Live' | 'Hybrid';
export type MeetingProvider = 'Jitsi Built-In' | 'Zoom' | 'Google Meet';
export type SessionStatus = 'Scheduled' | 'Live' | 'Completed' | 'Cancelled';
export type FeeStatus = 'Paid' | 'Pending' | 'Overdue';
export type StudentStatus = 'Active' | 'Trial' | 'Paused' | 'Disabled';
export type AttendanceStatus = 'Present' | 'Late' | 'Absent';
export type InquiryStatus = 'New' | 'Contacted' | 'Booked' | 'Enrolled';
export type ResourceKind = 'Worksheet' | 'Lesson Notes' | 'Recording' | 'Past Paper';
export type MobileMoneyNetwork = 'MTN MoMo' | 'Airtel Money' | 'Zamtel Kwacha';
export type PaymentStatus = 'Submitted' | 'Verified' | 'Rejected';

export type StaffPermissionId =
  | 'oversight_tutors'
  | 'manage_staff'
  | 'manage_students'
  | 'manage_billing'
  | 'manage_schedule'
  | 'manage_grades'
  | 'manage_resources'
  | 'manage_inquiries';

export interface UserProfile {
  id: string;
  uid: string;
  displayName: string;
  email: string;
  role: UserRole;
  position?: string;
}

export interface Course {
  id: string;
  title: string;
  subject: SubjectCategory;
  level: string;
  format: ClassFormat;
  tutorName: string;
  schedule: string;
  monthlyFee: number;
  capacity: number;
  enrolledCount: number;
  roomId: string;
  description: string;
  isPublic: boolean;
}

export interface Student {
  id: string;
  fullName: string;
  gradeLevel: string;
  parentUid: string;
  parentName: string;
  parentEmail: string;
  primaryCourse: string;
  attendanceRate: number;
  feeStatus: FeeStatus;
  monthlyFeeDue: number;
  status: StudentStatus;
  paymentDate?: string;
  expiryDate?: string;
  paidSubjects?: string[];
  notes: string;
}

export interface ClassSession {
  id: string;
  courseId: string;
  courseTitle: string;
  subject: string;
  tutorName: string;
  dateLabel: string;
  startTime: string;
  endTime: string;
  mode: ClassFormat;
  roomId: string;
  meetingProvider: MeetingProvider;
  meetingUrl: string;
  status: SessionStatus;
  visibility: 'enrolled';
  createdByUid?: string;
}

export interface AttendanceRecord {
  id: string;
  sessionId: string;
  courseTitle: string;
  studentId: string;
  studentName: string;
  parentUid: string;
  dateLabel: string;
  status: AttendanceStatus;
  joinedVia: 'In-Center' | 'Online Classroom' | 'Manual Log';
  recordedByUid?: string;
}

export interface Assessment {
  id: string;
  studentId: string;
  studentName: string;
  parentUid: string;
  courseTitle: string;
  title: string;
  score: number;
  maxScore: number;
  gradeLabel: string;
  feedback: string;
  authorUid?: string;
}

export interface Invoice {
  id: string;
  studentId: string;
  studentName: string;
  parentUid: string;
  periodLabel: string;
  amount: number;
  dueDate: string;
  status: FeeStatus;
}

export interface PaymentReceipt {
  id: string;
  invoiceId: string;
  studentName: string;
  parentUid: string;
  network: MobileMoneyNetwork;
  senderPhone: string;
  reference: string;
  amount: number;
  status: PaymentStatus;
  receiptNumber: string;
  periodLabel: string;
}

export interface QuizAttempt {
  id: string;
  studentUid: string;
  studentName: string;
  subject: string;
  quizTitle: string;
  score: number;
  totalQuestions: number;
  eczGrade: string;
}

export interface TutorInvite {
  id: string;
  email: string;
  fullName: string;
  subjectArea: string;
  assignedSubjects?: string[];
  position?: string;
  permissions?: string[];
  linkedUid?: string;
  phone: string;
  status: 'Active' | 'Invited';
}

export interface AdminInvite {
  id: string;
  email: string;
  fullName: string;
  position?: string;
  permissions?: string[];
  linkedUid?: string;
  phone: string;
  status: 'Active' | 'Invited';
}

export interface PublicTutor {
  id: string;
  fullName: string;
  roleTitle: string;
  credentials: string;
  subjects: string;
  bio: string;
  photoUrl: string;
  isPublic: boolean;
}

export interface ResourceItem {
  id: string;
  courseTitle: string;
  title: string;
  kind: ResourceKind;
  url: string;
  summary: string;
  visibility: 'enrolled';
  authorUid?: string;
  authorName: string;
}

export interface Inquiry {
  id: string;
  parentName: string;
  email: string;
  phone: string;
  studentName: string;
  gradeLevel: string;
  subjectInterest: string;
  preferredMode: ClassFormat;
  message: string;
  status: InquiryStatus;
}

export type PortalTab =
  | 'overview'
  | 'classroom'
  | 'quizzes'
  | 'students'
  | 'schedule'
  | 'attendance'
  | 'grades'
  | 'fees'
  | 'resources'
  | 'oversight'
  | 'inquiries'
  | 'tutors';

export interface SchoolBranding {
  name: string;
  location?: string;
  phone?: string;
  motto?: string;
  headTeacher?: string;
}

export interface SchoolRecord {
  id: string;
  name: string;
  location: string;
  phone: string;
  motto: string;
  headTeacher: string;
  adminEmail: string;
  linkedUid?: string;
}
