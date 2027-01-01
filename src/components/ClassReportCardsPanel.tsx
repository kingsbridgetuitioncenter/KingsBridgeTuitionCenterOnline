import React, {useEffect, useMemo, useState} from 'react';
import {Check, Download, Edit3, Eye, FileSpreadsheet, Trophy, X} from 'lucide-react';
import {LEARNER_LEVELS, PUBLIC_COURSES_FALLBACK, getStudentPaidSubjects} from '../lib/catalog';
import {batchSaveAssessments, type BatchAssessmentEntry} from '../lib/firestoreService';
import {
  downloadAllReportCardsPdf,
  downloadClassRankingPdf,
  downloadReportCardPdf,
  type ReportCardRankInfo,
} from '../lib/pdfExport';
import {
  buildStudentRankings,
  computeEczGrade,
  formatOrdinal,
  type StudentRankingRow,
} from '../lib/reportRanking';
import type {Assessment, AttendanceRecord, ClassSession, Course, Student} from '../types';

interface ClassReportCardsPanelProps {
  students: Student[];
  assessments: Assessment[];
  attendance: AttendanceRecord[];
  courses: Course[];
  sessions?: ClassSession[];
  isStaff: boolean;
  onOpenReport: (student: Student, rankInfo?: ReportCardRankInfo, filteredGrades?: Assessment[]) => void;
  onSaved: (message: string) => Promise<void> | void;
  onError: (message: string) => void;
}

interface DraftRow {
  score: string;
  feedback: string;
}

export function ClassReportCardsPanel({
  students,
  assessments,
  attendance,
  courses,
  sessions = [],
  isStaff,
  onOpenReport,
  onSaved,
  onError,
}: ClassReportCardsPanelProps) {
  const [gradeFilter, setGradeFilter] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [titleFilter, setTitleFilter] = useState('');

  // Batch class mark entry state (staff only).
  const [showBatchEntry, setShowBatchEntry] = useState(false);
  const [entryCourse, setEntryCourse] = useState('');
  const [customCourse, setCustomCourse] = useState('');
  const [entryTitle, setEntryTitle] = useState('');
  const [entryMaxScore, setEntryMaxScore] = useState('100');
  const [drafts, setDrafts] = useState<Record<string, DraftRow>>({});
  const [saving, setSaving] = useState(false);

  const gradeOptions = useMemo(() => {
    const seen = new Set<string>();
    const ordered: string[] = [];
    const add = (val?: string) => {
      const clean = val?.trim();
      if (!clean || seen.has(clean)) return;
      seen.add(clean);
      ordered.push(clean);
    };
    LEARNER_LEVELS.forEach((lvl) => add(lvl));
    const extras: string[] = [];
    students.forEach((s) => {
      const clean = s.gradeLevel?.trim();
      if (clean && !seen.has(clean)) {
        seen.add(clean);
        extras.push(clean);
      }
    });
    extras.sort((a, b) => a.localeCompare(b));
    return [...ordered, ...extras];
  }, [students]);

  const subjectOptions = useMemo(() => {
    const set = new Set<string>();
    PUBLIC_COURSES_FALLBACK.forEach((c) => {
      if (c.title) set.add(c.title);
    });
    courses.forEach((c) => {
      if (c.title) set.add(c.title);
    });
    sessions.forEach((sess) => {
      if (sess.courseTitle) set.add(sess.courseTitle);
      if (sess.subject) set.add(sess.subject);
    });
    assessments.forEach((a) => {
      if (a.courseTitle) set.add(a.courseTitle);
    });
    students.forEach((s) => {
      if (s.primaryCourse) set.add(s.primaryCourse);
      getStudentPaidSubjects(s).forEach((ps) => {
        if (ps) set.add(ps);
      });
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [courses, sessions, assessments, students]);

  const resolvedEntryCourse = (entryCourse === '__custom__' ? customCourse : entryCourse).trim();

  const titleOptions = useMemo(() => {
    const set = new Set<string>();
    assessments.forEach((a) => {
      if (subjectFilter && a.courseTitle.toLowerCase() !== subjectFilter.toLowerCase()) return;
      if (a.title) set.add(a.title);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [assessments, subjectFilter]);

  useEffect(() => {
    if (!entryCourse && subjectOptions.length > 0) {
      setEntryCourse(subjectFilter || subjectOptions[0]);
    }
  }, [entryCourse, subjectFilter, subjectOptions]);

  const rankings = useMemo(
    () =>
      buildStudentRankings(students, assessments, {
        gradeFilter,
        subjectFilter,
        titleFilter,
      }),
    [students, assessments, gradeFilter, subjectFilter, titleFilter],
  );

  const filterLabel = useMemo(() => {
    const parts: string[] = [];
    if (gradeFilter) parts.push(gradeFilter);
    if (subjectFilter) parts.push(subjectFilter);
    if (titleFilter) parts.push(titleFilter);
    return parts.join(' · ');
  }, [gradeFilter, subjectFilter, titleFilter]);

  const entryStudents = useMemo(() => {
    return gradeFilter ? students.filter((s) => s.gradeLevel === gradeFilter) : students;
  }, [students, gradeFilter]);

  // Pre-fill existing marks when tutor edits the same Subject + Assessment title.
  const existingByStudentId = useMemo(() => {
    const map = new Map<string, Assessment>();
    const cleanCourse = resolvedEntryCourse.toLowerCase();
    const cleanTitle = entryTitle.trim().toLowerCase();
    if (!cleanCourse || !cleanTitle) return map;
    for (const a of assessments) {
      if (a.courseTitle.toLowerCase() === cleanCourse && a.title.toLowerCase() === cleanTitle) {
        map.set(a.studentId, a);
      }
    }
    return map;
  }, [assessments, resolvedEntryCourse, entryTitle]);

  const openBatchEntry = () => {
    setEntryCourse(subjectFilter || subjectOptions[0] || '');
    setEntryTitle(titleFilter || '');
    const initial: Record<string, DraftRow> = {};
    entryStudents.forEach((s) => {
      initial[s.id] = {score: '', feedback: ''};
    });
    setDrafts(initial);
    setShowBatchEntry(true);
  };

  useEffect(() => {
    if (!showBatchEntry) return;
    if (existingByStudentId.size === 0) return;
    setDrafts((prev) => {
      const next = {...prev};
      existingByStudentId.forEach((existing, studentId) => {
        if (!next[studentId] || next[studentId].score === '') {
          next[studentId] = {
            score: String(existing.score),
            feedback: existing.feedback || '',
          };
        }
      });
      return next;
    });
  }, [existingByStudentId, showBatchEntry]);

  const handleSaveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCourse = resolvedEntryCourse;
    const cleanTitle = entryTitle.trim();
    const maxScore = Math.max(1, Math.min(1000, Number(entryMaxScore) || 100));

    if (!cleanCourse) {
      onError('Please choose or type a subject / course first.');
      return;
    }
    if (cleanTitle.length < 2) {
      onError('Please enter an assessment or exam title (at least 2 characters).');
      return;
    }

    const entries: BatchAssessmentEntry[] = [];
    for (const s of entryStudents) {
      const draft = drafts[s.id];
      const rawScore = draft?.score.trim() ?? '';
      if (rawScore === '') continue;
      const numeric = Number(rawScore);
      if (!Number.isFinite(numeric) || numeric < 0 || numeric > maxScore) {
        onError(`Enter a valid mark between 0 and ${maxScore} for ${s.fullName}.`);
        return;
      }
      const existing = existingByStudentId.get(s.id);
      const cleanFeedback = (draft?.feedback ?? '').trim();
      // Skip unchanged rows to conserve daily Firestore writes.
      if (
        existing &&
        existing.score === numeric &&
        existing.maxScore === maxScore &&
        existing.feedback === cleanFeedback
      ) {
        continue;
      }
      const pct = maxScore > 0 ? (numeric / maxScore) * 100 : 0;
      entries.push({
        existingId: existing?.id,
        studentId: s.id,
        studentName: s.fullName,
        parentUid: s.parentUid || '',
        courseTitle: cleanCourse,
        title: cleanTitle,
        score: numeric,
        maxScore,
        gradeLabel: computeEczGrade(pct),
        feedback: cleanFeedback,
      });
    }

    if (entries.length === 0) {
      onError('Enter at least one new or updated mark before saving.');
      return;
    }

    setSaving(true);
    try {
      const saved = await batchSaveAssessments(entries);
      setShowBatchEntry(false);
      setSubjectFilter(cleanCourse);
      setTitleFilter(cleanTitle);
      await onSaved(`Saved ${saved} student ${saved === 1 ? 'mark' : 'marks'} for ${cleanTitle}.`);
    } catch (err) {
      console.error('Batch mark save failed:', err);
      onError('Could not save marks. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadAll = () => {
    if (rankings.length === 0) return;
    downloadAllReportCardsPdf(
      rankings.map((r) => ({
        student: r.student,
        grades: r.grades,
        position: r.position,
        totalRanked: r.totalRanked,
      })),
      attendance,
      {
        filterLabel: filterLabel || 'All Recorded Assessments',
        titleSuffix: filterLabel || 'class',
      },
    );
  };

  const handleDownloadSingle = (row: StudentRankingRow) => {
    downloadReportCardPdf(row.student, row.grades, attendance, {
      position: isStaff ? row.position : null,
      totalRanked: isStaff ? row.totalRanked : 0,
      filterLabel: filterLabel || undefined,
    });
  };

  const handleDownloadRankingList = () => {
    if (rankings.length === 0) return;
    downloadClassRankingPdf(rankings, {
      filterLabel: filterLabel || 'All Grades & Recorded Assessments',
    });
  };

  const topThree = isStaff ? rankings.filter((r) => r.position !== null && r.position <= 3) : [];
  const rankedCount = rankings.filter((r) => r.position !== null).length;
  const classAvg = useMemo(() => {
    const valid = rankings.filter((r) => r.averagePct !== null);
    if (valid.length === 0) return null;
    return Math.round((valid.reduce((s, r) => s + (r.averagePct || 0), 0) / valid.length) * 10) / 10;
  }, [rankings]);

  return (
    <section className="bg-kb-surface border border-kb-border rounded-lg p-4 sm:p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-serif text-lg sm:text-xl font-semibold text-kb-ink flex items-center gap-2">
            <Trophy className="w-5 h-5 text-kb-brass-text shrink-0" />
            {isStaff ? 'Class Report Cards & Rankings' : 'Your Report Cards'}
          </h2>
          <p className="text-xs text-kb-muted">
            {isStaff
              ? 'Enter marks for an entire class, automatically rank learners 1st, 2nd, 3rd, and download report cards one by one or all together as one PDF.'
              : 'View or download official PDF report cards for your enrolled learners.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isStaff && (
            <button
              type="button"
              onClick={showBatchEntry ? () => setShowBatchEntry(false) : openBatchEntry}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] cursor-pointer whitespace-nowrap"
            >
              {showBatchEntry ? <X className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
              {showBatchEntry ? 'Close Mark Sheet' : 'Enter Class Marks'}
            </button>
          )}
          {isStaff && (
            <button
              type="button"
              disabled={rankings.length === 0}
              onClick={handleDownloadRankingList}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-subtle disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-kb-emerald-text" />
              Ranking List PDF
            </button>
          )}
          <button
            type="button"
            disabled={rankings.length === 0}
            onClick={handleDownloadAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-kb-emerald-border text-kb-emerald-text bg-kb-emerald-soft rounded-md hover:bg-kb-emerald-soft-hover disabled:opacity-50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            {rankings.length > 1 ? `Download All (${rankings.length})` : 'Download Report PDF'}
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid sm:grid-cols-3 gap-3">
        {isStaff && (
          <select
            value={gradeFilter}
            onChange={(e) => setGradeFilter(e.target.value)}
            aria-label="Filter by grade level"
            className="px-3 py-2 text-xs border border-kb-border rounded-md bg-kb-canvas text-kb-ink"
          >
            <option value="">All Grades / Levels</option>
            {gradeOptions.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
        )}
        <select
          value={subjectFilter}
          onChange={(e) => {
            setSubjectFilter(e.target.value);
            setTitleFilter('');
          }}
          aria-label="Filter by subject"
          className="px-3 py-2 text-xs border border-kb-border rounded-md bg-kb-canvas text-kb-ink"
        >
          <option value="">All Subjects / Courses</option>
          {subjectOptions.map((sub) => (
            <option key={sub} value={sub}>{sub}</option>
          ))}
        </select>
        <select
          value={titleFilter}
          onChange={(e) => setTitleFilter(e.target.value)}
          aria-label="Filter by assessment or term"
          className="px-3 py-2 text-xs border border-kb-border rounded-md bg-kb-canvas text-kb-ink"
        >
          <option value="">All Assessments / Exams</option>
          {titleOptions.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </div>

      {/* Batch Class Mark Entry Form */}
      {isStaff && showBatchEntry && (
        <form
          onSubmit={handleSaveBatch}
          className="bg-kb-canvas border border-kb-border rounded-lg p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-kb-ink">Class Mark Entry Sheet</h3>
              <p className="text-[11px] text-kb-muted">
                Blank rows are skipped. Existing marks for the same subject and title load automatically so you can update them without duplicates.
              </p>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-3">
            <div className="space-y-2">
              <select
                required
                value={entryCourse}
                onChange={(e) => setEntryCourse(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-kb-border rounded-md bg-kb-surface text-kb-ink"
              >
                <option value="">Select subject / course...</option>
                {subjectOptions.map((sub) => (
                  <option key={sub} value={sub}>{sub}</option>
                ))}
                <option value="__custom__">+ Type another subject...</option>
              </select>
              {entryCourse === '__custom__' && (
                <input
                  required
                  value={customCourse}
                  onChange={(e) => setCustomCourse(e.target.value)}
                  placeholder="Type subject (e.g. Civic Education)"
                  className="w-full px-3 py-2 text-xs border border-kb-border rounded-md bg-kb-surface text-kb-ink"
                />
              )}
            </div>
            <input
              required
              value={entryTitle}
              onChange={(e) => setEntryTitle(e.target.value)}
              placeholder="Exam / Term title (e.g. Term 1 Test 1)"
              className="px-3 py-2 text-xs border border-kb-border rounded-md bg-kb-surface text-kb-ink"
            />
            <input
              type="number"
              min={1}
              max={1000}
              value={entryMaxScore}
              onChange={(e) => setEntryMaxScore(e.target.value)}
              placeholder="Max score (e.g. 100)"
              className="px-3 py-2 text-xs border border-kb-border rounded-md bg-kb-surface text-kb-ink font-mono tabular-nums"
            />
          </div>

          {entryStudents.length === 0 ? (
            <p className="text-xs text-kb-muted py-4">No learners found in this grade filter.</p>
          ) : (
            <div className="border border-kb-border rounded-md overflow-x-auto bg-kb-surface">
              <table className="w-full text-xs text-left min-w-[560px]">
                <thead className="bg-kb-subtle border-b border-kb-border text-kb-muted">
                  <tr>
                    <th className="px-3 py-2 font-medium">Learner</th>
                    <th className="px-3 py-2 font-medium">Grade</th>
                    <th className="px-3 py-2 font-medium w-28">Mark / {Math.max(1, Number(entryMaxScore) || 100)}</th>
                    <th className="px-3 py-2 font-medium w-32">Auto ECZ Grade</th>
                    <th className="px-3 py-2 font-medium">Remark (Optional)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-kb-border">
                  {entryStudents.map((s) => {
                    const draft = drafts[s.id] || {score: '', feedback: ''};
                    const maxNum = Math.max(1, Number(entryMaxScore) || 100);
                    const hasScore = draft.score.trim() !== '' && Number.isFinite(Number(draft.score));
                    const pct = hasScore ? Math.round((Number(draft.score) / maxNum) * 100) : null;
                    const autoGrade = pct !== null && pct >= 0 && pct <= 100 ? computeEczGrade(pct) : '—';
                    return (
                      <tr key={s.id}>
                        <td className="px-3 py-2 font-medium text-kb-ink">{s.fullName}</td>
                        <td className="px-3 py-2 text-kb-muted">{s.gradeLevel}</td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min={0}
                            max={maxNum}
                            step="any"
                            value={draft.score}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [s.id]: {score: e.target.value, feedback: draft.feedback},
                              }))
                            }
                            placeholder="e.g. 78"
                            className="w-24 px-2 py-1 text-xs font-mono tabular-nums border border-kb-border rounded bg-kb-canvas text-kb-ink focus:outline-none focus:border-kb-emerald-border"
                          />
                        </td>
                        <td className="px-3 py-2 font-medium text-kb-emerald-text whitespace-nowrap">
                          {pct !== null && pct >= 0 && pct <= 100 ? `${pct}% · ${autoGrade}` : '—'}
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="text"
                            value={draft.feedback}
                            onChange={(e) =>
                              setDrafts((prev) => ({
                                ...prev,
                                [s.id]: {score: draft.score, feedback: e.target.value},
                              }))
                            }
                            placeholder="Short remark..."
                            className="w-full px-2 py-1 text-xs border border-kb-border rounded bg-kb-canvas text-kb-ink focus:outline-none focus:border-kb-emerald-border"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowBatchEntry(false)}
              className="px-3 py-2 text-xs text-kb-muted hover:text-kb-ink cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || entryStudents.length === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              {saving ? 'Saving Marks...' : 'Save All Marks'}
            </button>
          </div>
        </form>
      )}

      {/* Top 3 Summary Line (Staff Only) */}
      {isStaff && rankedCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-kb-muted border-t border-kb-border pt-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {topThree.map((r) => (
              <span key={r.student.id} className="text-kb-ink">
                <strong className="font-mono text-kb-brass-text tabular-nums">
                  {formatOrdinal(r.position!)}
                </strong>{' '}
                {r.student.fullName}{' '}
                <span className="font-mono text-kb-muted tabular-nums">({r.averagePct}%)</span>
              </span>
            ))}
          </div>
          {classAvg !== null && (
            <span className="font-mono tabular-nums text-kb-muted">
              Class Avg: <strong className="text-kb-ink">{classAvg}%</strong> ({rankedCount} ranked)
            </span>
          )}
        </div>
      )}

      {/* Rankings & Report Cards Table */}
      <div className="border border-kb-border rounded-md overflow-x-auto">
        {rankings.length === 0 ? (
          <p className="p-6 text-sm text-kb-muted">No learners match the selected filter.</p>
        ) : (
          <table className="w-full text-sm text-left min-w-[620px]">
            <thead className="bg-kb-canvas border-b border-kb-border text-xs font-medium text-kb-muted">
              <tr>
                {isStaff && <th className="px-4 py-2.5 w-20">Pos.</th>}
                <th className="px-4 py-2.5">Learner</th>
                <th className="px-4 py-2.5">Grade</th>
                <th className="px-4 py-2.5 text-right">Tests</th>
                <th className="px-4 py-2.5 text-right">Avg %</th>
                <th className="px-4 py-2.5">ECZ Grade</th>
                <th className="px-4 py-2.5 text-right">Report Card</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-kb-border">
              {rankings.map((row) => (
                <tr key={row.student.id} className="hover:bg-kb-canvas/60">
                  {isStaff && (
                    <td className="px-4 py-3 font-mono font-semibold tabular-nums">
                      {row.position !== null ? (
                        <span className={row.position <= 3 ? 'text-kb-brass-text' : 'text-kb-ink'}>
                          {formatOrdinal(row.position)}
                        </span>
                      ) : (
                        <span className="text-kb-muted">—</span>
                      )}
                    </td>
                  )}
                  <td className="px-4 py-3 font-medium text-kb-ink">{row.student.fullName}</td>
                  <td className="px-4 py-3 text-xs text-kb-muted">{row.student.gradeLevel}</td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-kb-muted">
                    {row.grades.length}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-kb-emerald-text">
                    {row.averagePct !== null ? `${row.averagePct}%` : 'Pending'}
                  </td>
                  <td className="px-4 py-3 text-xs font-medium text-kb-ink whitespace-nowrap">
                    {row.eczGrade}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onOpenReport(
                            row.student,
                            {
                              position: isStaff ? row.position : null,
                              totalRanked: isStaff ? row.totalRanked : 0,
                              filterLabel: filterLabel || undefined,
                            },
                            row.grades,
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-kb-border bg-kb-surface text-kb-ink rounded hover:bg-kb-subtle cursor-pointer whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5 text-kb-emerald-text" />
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadSingle(row)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded hover:bg-[#0B3A2C] cursor-pointer whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
