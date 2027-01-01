import type {Assessment, Student} from '../types';

export interface StudentRankingRow {
  student: Student;
  grades: Assessment[];
  totalScore: number;
  totalMax: number;
  averagePct: number | null;
  eczGrade: string;
  position: number | null;
  totalRanked: number;
}

export interface RankBadgeInfo {
  position: number | null;
  totalRanked: number;
  averagePct: number | null;
  eczGrade: string;
}

export const TERM_OPTIONS = ['Term 1', 'Term 2', 'Term 3'] as const;

export function matchesTermFilter(title: string, termFilter: string): boolean {
  const cleanTerm = termFilter.trim();
  if (!cleanTerm) return true;
  const escaped = cleanTerm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(title);
}

/**
 * Zambian ECZ 9-point grade labels kept within 16 characters to match
 * both firestoreService clamping and firestore.rules constraints.
 */
export function computeEczGrade(pct: number): string {
  const rounded = Math.round(pct);
  if (rounded >= 75) return '1 – Distinction';
  if (rounded >= 70) return '2 – Distinction';
  if (rounded >= 65) return '3 – Merit';
  if (rounded >= 60) return '4 – Merit';
  if (rounded >= 55) return '5 – Credit';
  if (rounded >= 50) return '6 – Credit';
  if (rounded >= 45) return '7 – Pass';
  if (rounded >= 40) return '8 – Pass';
  return '9 – Fail';
}

export function formatOrdinal(n: number): string {
  const abs = Math.abs(Math.round(n));
  const mod100 = abs % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${abs}th`;
  switch (abs % 10) {
    case 1:
      return `${abs}st`;
    case 2:
      return `${abs}nd`;
    case 3:
      return `${abs}rd`;
    default:
      return `${abs}th`;
  }
}

export function buildStudentRankings(
  students: Student[],
  assessments: Assessment[],
  opts?: {
    termFilter?: string;
    gradeFilter?: string;
    subjectFilter?: string;
    titleFilter?: string;
  },
): StudentRankingRow[] {
  const termFilter = (opts?.termFilter || '').trim();
  const gradeFilter = (opts?.gradeFilter || '').trim();
  const subjectFilter = (opts?.subjectFilter || '').trim().toLowerCase();
  const titleFilter = (opts?.titleFilter || '').trim().toLowerCase();

  const filteredStudents = gradeFilter
    ? students.filter((s) => s.gradeLevel === gradeFilter)
    : students;

  const filteredAssessments = assessments.filter((a) => {
    if (termFilter && !matchesTermFilter(a.title, termFilter)) return false;
    if (subjectFilter && a.courseTitle.toLowerCase() !== subjectFilter) return false;
    if (titleFilter && a.title.toLowerCase() !== titleFilter) return false;
    return true;
  });

  const rows: StudentRankingRow[] = filteredStudents.map((student) => {
    const grades = filteredAssessments.filter(
      (a) => a.studentId === student.id || a.studentName === student.fullName,
    );
    const totalScore = grades.reduce((sum, g) => sum + (Number(g.score) || 0), 0);
    const totalMax = grades.reduce((sum, g) => sum + (Number(g.maxScore) || 0), 0);
    const averagePct =
      grades.length > 0
        ? Math.round(
            (grades.reduce(
              (sum, g) => sum + (g.maxScore > 0 ? (g.score / g.maxScore) * 100 : 0),
              0,
            ) /
              grades.length) *
              10,
          ) / 10
        : null;
    const eczGrade = averagePct !== null ? computeEczGrade(averagePct) : 'Pending';
    return {
      student,
      grades,
      totalScore,
      totalMax,
      averagePct,
      eczGrade,
      position: null,
      totalRanked: 0,
    };
  });

  // Sort ranked students descending by averagePct (ties broken alphabetically by fullName).
  rows.sort((a, b) => {
    if (a.averagePct === null && b.averagePct === null) {
      return a.student.fullName.localeCompare(b.student.fullName);
    }
    if (a.averagePct === null) return 1;
    if (b.averagePct === null) return -1;
    if (b.averagePct !== a.averagePct) return b.averagePct - a.averagePct;
    return a.student.fullName.localeCompare(b.student.fullName);
  });

  const totalRanked = rows.filter((r) => r.averagePct !== null).length;
  let lastPct: number | null = null;
  let lastRank = 0;

  rows.forEach((row, index) => {
    row.totalRanked = totalRanked;
    if (row.averagePct === null) {
      row.position = null;
      return;
    }
    if (lastPct !== null && row.averagePct === lastPct) {
      row.position = lastRank;
    } else {
      lastRank = index + 1;
      lastPct = row.averagePct;
      row.position = lastRank;
    }
  });

  return rows;
}
