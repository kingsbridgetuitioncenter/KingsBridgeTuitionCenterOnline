import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  LogOut,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  ASSETS,
  AVAILABLE_SUBJECTS,
  CENTER_CONTACT,
  getStudentPaidSubjects,
  isStudentExpired,
  isStudentPaidForSession,
  normalizeSubjectMatches,
} from '../lib/catalog';
import {
  ECZ_QUIZ_SETS,
  calculateEczGrade,
  type QuizQuestion,
  type QuizSet,
} from '../lib/eczQuizzes';
import {ThemeToggle} from './ThemeToggle';
import type {QuizAttempt, Student} from '../types';

interface QuizzesViewProps {
  attempts: QuizAttempt[];
  customQuizzes?: QuizSet[];
  isAuthenticated: boolean;
  isStaff?: boolean;
  isAdmin?: boolean;
  isOwner?: boolean;
  currentUserId?: string;
  currentUserName?: string;
  assignedSubjects?: string[];
  students?: Student[];
  onSaveAttempt?: (input: {
    subject: string;
    quizTitle: string;
    score: number;
    totalQuestions: number;
    eczGrade: string;
  }) => Promise<void>;
  onCreateQuiz?: (input: {
    subject: string;
    title: string;
    paperCode: string;
    level: string;
    durationMinutes: number;
    questions: QuizQuestion[];
    createdByName: string;
  }) => Promise<QuizSet>;
  onDeleteQuiz?: (quizId: string) => Promise<void>;
  onBack?: () => void;
  onSignOut?: () => void;
  standalone?: boolean;
}

interface DraftQuestion {
  id: string;
  prompt: string;
  options: [string, string, string, string];
  correctIndex: number;
  explanation: string;
}

function makeBlankQuestion(idx: number): DraftQuestion {
  return {
    id: `draft-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    prompt: '',
    options: ['', '', '', ''],
    correctIndex: 0,
    explanation: '',
  };
}

export function QuizzesView({
  attempts,
  customQuizzes = [],
  isAuthenticated,
  isStaff = false,
  isAdmin = false,
  isOwner = false,
  currentUserId = '',
  currentUserName = 'Tutor',
  assignedSubjects = [],
  students = [],
  onSaveAttempt,
  onCreateQuiz,
  onDeleteQuiz,
  onBack,
  onSignOut,
  standalone = false,
}: QuizzesViewProps) {
  const isSuperOrAdmin = isAdmin || isOwner;
  const isRestrictedTutor = isAuthenticated && isStaff && !isSuperOrAdmin;
  const isStudentView = isAuthenticated && !isStaff;

  const creatableSubjects = useMemo(() => {
    if (isSuperOrAdmin) return [...AVAILABLE_SUBJECTS];
    if (isRestrictedTutor) return assignedSubjects;
    return [] as string[];
  }, [isSuperOrAdmin, isRestrictedTutor, assignedSubjects]);

  const activePaidSubjects = useMemo(() => {
    if (!isStudentView) return [] as string[];
    const set = new Set<string>();
    for (const s of students) {
      if (s.status === 'Disabled' || isStudentExpired(s)) continue;
      for (const subj of getStudentPaidSubjects(s)) {
        if (subj.trim()) set.add(subj.trim());
      }
    }
    return Array.from(set);
  }, [isStudentView, students]);

  const allQuizzes = useMemo<QuizSet[]>(
    () => [...customQuizzes, ...ECZ_QUIZ_SETS],
    [customQuizzes],
  );

  const visibleQuizzes = useMemo<QuizSet[]>(() => {
    if (!isAuthenticated) {
      return ECZ_QUIZ_SETS;
    }
    if (isSuperOrAdmin) {
      return allQuizzes;
    }
    if (isRestrictedTutor) {
      if (assignedSubjects.length === 0) return [];
      return allQuizzes.filter((q) =>
        normalizeSubjectMatches(assignedSubjects, {subject: q.subject, courseTitle: q.title}),
      );
    }
    // Student / parent: only show quizzes for subjects they have actively paid for.
    if (students.length === 0) return [];
    return allQuizzes.filter((q) =>
      students.some((stu) => isStudentPaidForSession(stu, {subject: q.subject, courseTitle: q.title})),
    );
  }, [isAuthenticated, isSuperOrAdmin, isRestrictedTutor, assignedSubjects, students, allQuizzes]);

  const visibleAttempts = useMemo<QuizAttempt[]>(() => {
    if (!isRestrictedTutor) return attempts;
    if (assignedSubjects.length === 0) return [];
    return attempts.filter((att) =>
      normalizeSubjectMatches(assignedSubjects, {subject: att.subject, courseTitle: att.quizTitle}),
    );
  }, [isRestrictedTutor, assignedSubjects, attempts]);

  const subjectTabs = useMemo(() => {
    const names = Array.from(new Set(visibleQuizzes.map((q) => q.subject)));
    return ['All', ...names];
  }, [visibleQuizzes]);

  const [subjectFilter, setSubjectFilter] = useState('All');
  const [selectedSet, setSelectedSet] = useState<QuizSet | null>(null);
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  // Quiz creator form state (staff only)
  const [showCreator, setShowCreator] = useState(false);
  const [quizSubject, setQuizSubject] = useState('');
  const [quizTitle, setQuizTitle] = useState('');
  const [quizPaperCode, setQuizPaperCode] = useState('');
  const [quizLevel, setQuizLevel] = useState('Grades 10–12 & GCE');
  const [quizDuration, setQuizDuration] = useState(15);
  const [draftQuestions, setDraftQuestions] = useState<DraftQuestion[]>([makeBlankQuestion(1)]);
  const [creatorBusy, setCreatorBusy] = useState(false);
  const [creatorError, setCreatorError] = useState('');
  const [creatorSuccess, setCreatorSuccess] = useState('');

  // Inline delete confirmation state
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState('');

  const effectiveFilter = subjectTabs.includes(subjectFilter) ? subjectFilter : 'All';
  const filteredSets = useMemo(
    () =>
      effectiveFilter === 'All'
        ? visibleQuizzes
        : visibleQuizzes.filter((q) => q.subject === effectiveFilter),
    [effectiveFilter, visibleQuizzes],
  );

  const resolvedQuizSubject =
    quizSubject && creatableSubjects.includes(quizSubject)
      ? quizSubject
      : creatableSubjects[0] || '';

  const quizHistoryPushedRef = useRef(false);

  const handleStart = (quiz: QuizSet) => {
    setSelectedSet(quiz);
    setAnswers({});
    setSubmitted(false);
    setSavedNotice(false);
    if (!quizHistoryPushedRef.current) {
      quizHistoryPushedRef.current = true;
      window.history.pushState(
        {...(window.history.state || {}), kbQuizOpen: true},
        '',
        window.location.href,
      );
    }
  };

  const handleCloseQuiz = () => {
    if (quizHistoryPushedRef.current) {
      quizHistoryPushedRef.current = false;
      window.history.back();
      return;
    }
    setSelectedSet(null);
  };

  useEffect(() => {
    const onPopState = () => {
      if (quizHistoryPushedRef.current) {
        quizHistoryPushedRef.current = false;
        setSelectedSet(null);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const handleSubmit = async () => {
    if (!selectedSet) return;
    setSubmitted(true);
    const score = selectedSet.questions.filter((q) => answers[q.id] === q.correctIndex).length;
    const eczGrade = calculateEczGrade(score, selectedSet.questions.length);

    if (isAuthenticated && onSaveAttempt) {
      setSaving(true);
      try {
        await onSaveAttempt({
          subject: selectedSet.subject,
          quizTitle: selectedSet.title,
          score,
          totalQuestions: selectedSet.questions.length,
          eczGrade,
        });
        setSavedNotice(true);
      } finally {
        setSaving(false);
      }
    }
  };

  const handleUpdateDraftQuestion = (id: string, patch: Partial<DraftQuestion>) => {
    setDraftQuestions((prev) => prev.map((q) => (q.id === id ? {...q, ...patch} : q)));
  };

  const handleUpdateDraftOption = (id: string, optIdx: number, val: string) => {
    setDraftQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== id) return q;
        const nextOpts: [string, string, string, string] = [...q.options] as [
          string,
          string,
          string,
          string,
        ];
        nextOpts[optIdx] = val;
        return {...q, options: nextOpts};
      }),
    );
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateQuiz || creatorBusy) return;
    setCreatorError('');
    setCreatorSuccess('');

    if (!resolvedQuizSubject) {
      setCreatorError('No subject is assigned to your account yet.');
      return;
    }
    if (quizTitle.trim().length < 2) {
      setCreatorError('Please enter a quiz title.');
      return;
    }

    const prepared: QuizQuestion[] = [];
    for (let i = 0; i < draftQuestions.length; i += 1) {
      const dq = draftQuestions[i];
      const prompt = dq.prompt.trim();
      const nonEmptyOptions = dq.options.map((o) => o.trim()).filter(Boolean);
      if (!prompt) {
        setCreatorError(`Question ${i + 1} is missing its question text.`);
        return;
      }
      if (nonEmptyOptions.length < 2) {
        setCreatorError(`Question ${i + 1} needs at least two answer choices.`);
        return;
      }
      const chosenRaw = dq.options[dq.correctIndex]?.trim() || '';
      const mappedCorrectIndex = chosenRaw ? nonEmptyOptions.indexOf(chosenRaw) : 0;
      prepared.push({
        id: `q${i + 1}`,
        prompt,
        options: nonEmptyOptions,
        correctIndex: mappedCorrectIndex >= 0 ? mappedCorrectIndex : 0,
        explanation: dq.explanation.trim(),
      });
    }

    setCreatorBusy(true);
    try {
      await onCreateQuiz({
        subject: resolvedQuizSubject,
        title: quizTitle.trim(),
        paperCode: quizPaperCode.trim() || 'Class Quiz',
        level: quizLevel.trim() || 'Grades 10–12 & GCE',
        durationMinutes: Math.max(1, Math.min(180, Number(quizDuration) || 15)),
        questions: prepared,
        createdByName: currentUserName || 'Tutor',
      });
      setQuizTitle('');
      setQuizPaperCode('');
      setDraftQuestions([makeBlankQuestion(1)]);
      setShowCreator(false);
      setCreatorSuccess(`Published "${quizTitle.trim()}" for ${resolvedQuizSubject}.`);
    } catch (err) {
      console.error('Could not publish quiz:', err);
      setCreatorError(err instanceof Error ? err.message : 'Could not publish quiz. Please try again.');
    } finally {
      setCreatorBusy(false);
    }
  };

  const handleConfirmDelete = async (quizId: string) => {
    if (!onDeleteQuiz || deletingId) return;
    setDeleteError('');
    setDeletingId(quizId);
    try {
      await onDeleteQuiz(quizId);
      setConfirmDeleteId(null);
      if (selectedSet?.id === quizId) {
        setSelectedSet(null);
      }
    } catch (err) {
      console.error('Could not delete quiz:', err);
      setDeleteError('Could not delete this quiz. Check permissions and try again.');
    } finally {
      setDeletingId(null);
    }
  };

  const canDeleteQuiz = (quiz: QuizSet): boolean => {
    if (!isAuthenticated || !quiz.isCustom || !onDeleteQuiz) return false;
    if (isSuperOrAdmin) return true;
    return isStaff && Boolean(currentUserId && quiz.createdByUid === currentUserId);
  };

  const content = (
    <div className="space-y-6">
      {!selectedSet ? (
        <>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 no-print">
            <div className="space-y-1">
              <p className="text-xs font-medium text-kb-emerald-text">ECZ &amp; Form 1–6 Past-Paper Practice</p>
              <h2 className="font-serif text-2xl font-semibold text-kb-ink">
                Interactive quizzes &amp; printable study sheets
              </h2>
              <p className="text-sm text-kb-muted">
                {isSuperOrAdmin
                  ? 'Super Admin view — showing all subjects. Create or delete quizzes for any subject.'
                  : isRestrictedTutor
                    ? assignedSubjects.length > 0
                      ? `Showing quizzes for your assigned subjects: ${assignedSubjects.join(', ')}.`
                      : 'No teaching subjects are assigned to your account yet.'
                    : isStudentView
                      ? activePaidSubjects.length > 0
                        ? `Showing quizzes for your paid subjects: ${activePaidSubjects.join(', ')}.`
                        : 'Quizzes unlock automatically for subjects with an active paid plan.'
                      : 'Practice Biology, Chemistry, Physics, Mathematics, English, and Form 1–2 papers graded on the ECZ 9-point scale.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {isAuthenticated && isStaff && onCreateQuiz && creatableSubjects.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setCreatorError('');
                    setCreatorSuccess('');
                    setShowCreator((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {showCreator ? 'Close Quiz Form' : 'Set ECZ Quiz'}
                </button>
              )}
              {standalone && onBack && (
                <button
                  type="button"
                  onClick={onBack}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-kb-muted hover:text-kb-ink cursor-pointer whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Back to Website
                </button>
              )}
            </div>
          </div>

          {creatorSuccess && (
            <div className="px-4 py-2.5 rounded-md bg-kb-emerald-soft border border-kb-emerald-border/25 text-xs font-medium text-kb-emerald-text no-print">
              {creatorSuccess}
            </div>
          )}

          {deleteError && (
            <div className="px-4 py-2.5 rounded-md bg-kb-danger-soft border border-[#B42318]/25 text-xs text-kb-danger-text no-print">
              {deleteError}
            </div>
          )}

          {/* Staff Quiz Creator Form */}
          {showCreator && isAuthenticated && isStaff && onCreateQuiz && (
            <form
              onSubmit={handleCreateSubmit}
              className="bg-kb-surface border border-kb-border-strong rounded-lg p-5 sm:p-6 space-y-5 no-print"
            >
              <div className="flex items-center justify-between gap-2 border-b border-kb-border pb-3">
                <div>
                  <h3 className="font-serif text-lg font-semibold text-kb-ink">Set New ECZ Quiz</h3>
                  <p className="text-xs text-kb-muted">
                    Published immediately for students enrolled and paid in the selected subject.
                  </p>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <label className="space-y-1 text-xs font-medium text-kb-ink">
                  <span>Subject</span>
                  <select
                    value={resolvedQuizSubject}
                    onChange={(e) => setQuizSubject(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-kb-border rounded-md bg-kb-surface focus:outline-none focus:border-kb-emerald-border"
                  >
                    {creatableSubjects.map((subj) => (
                      <option key={subj} value={subj}>
                        {subj}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs font-medium text-kb-ink sm:col-span-2">
                  <span>Quiz Title</span>
                  <input
                    type="text"
                    required
                    maxLength={140}
                    value={quizTitle}
                    onChange={(e) => setQuizTitle(e.target.value)}
                    placeholder="e.g., Grade 10 Biology — Cells & Osmosis Test"
                    className="w-full px-3 py-2 text-sm border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border"
                  />
                </label>

                <label className="space-y-1 text-xs font-medium text-kb-ink">
                  <span>Duration (min)</span>
                  <input
                    type="number"
                    min={1}
                    max={180}
                    value={quizDuration}
                    onChange={(e) => setQuizDuration(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border"
                  />
                </label>

                <label className="space-y-1 text-xs font-medium text-kb-ink">
                  <span>Paper Code / Tag</span>
                  <input
                    type="text"
                    maxLength={40}
                    value={quizPaperCode}
                    onChange={(e) => setQuizPaperCode(e.target.value)}
                    placeholder="e.g., 5090/1"
                    className="w-full px-3 py-2 text-sm border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border"
                  />
                </label>

                <label className="space-y-1 text-xs font-medium text-kb-ink sm:col-span-2">
                  <span>Level / Grade</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={quizLevel}
                    onChange={(e) => setQuizLevel(e.target.value)}
                    placeholder="e.g., Grade 10–12 · GCE"
                    className="w-full px-3 py-2 text-sm border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border"
                  />
                </label>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-kb-ink">
                    Questions ({draftQuestions.length})
                  </p>
                  {draftQuestions.length < 30 && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraftQuestions((prev) => [...prev, makeBlankQuestion(prev.length + 1)])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border border-kb-emerald-border/35 text-kb-emerald-text bg-kb-emerald-soft rounded hover:bg-[#D5E6DF] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Question
                    </button>
                  )}
                </div>

                {draftQuestions.map((dq, idx) => (
                  <div
                    key={dq.id}
                    className="rounded-md border border-kb-border bg-kb-canvas p-4 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-kb-emerald-text">
                        Question {idx + 1}
                      </span>
                      {draftQuestions.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftQuestions((prev) => prev.filter((item) => item.id !== dq.id))
                          }
                          className="text-xs font-medium text-kb-danger-text hover:underline cursor-pointer"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    <textarea
                      rows={2}
                      maxLength={500}
                      value={dq.prompt}
                      onChange={(e) => handleUpdateDraftQuestion(dq.id, {prompt: e.target.value})}
                      placeholder="Type the question..."
                      className="w-full px-3 py-2 text-sm bg-kb-surface border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border"
                    />

                    <div className="grid sm:grid-cols-2 gap-2">
                      {(['A', 'B', 'C', 'D'] as const).map((letter, optIdx) => (
                        <input
                          key={letter}
                          type="text"
                          maxLength={200}
                          value={dq.options[optIdx]}
                          onChange={(e) => handleUpdateDraftOption(dq.id, optIdx, e.target.value)}
                          placeholder={`Option ${letter}${optIdx < 2 ? ' (required)' : ' (optional)'}`}
                          className="px-3 py-1.5 text-sm bg-kb-surface border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border"
                        />
                      ))}
                    </div>

                    <div className="grid sm:grid-cols-3 gap-2">
                      <label className="space-y-1 text-xs font-medium text-kb-ink">
                        <span>Correct Answer</span>
                        <select
                          value={dq.correctIndex}
                          onChange={(e) =>
                            handleUpdateDraftQuestion(dq.id, {correctIndex: Number(e.target.value)})
                          }
                          className="w-full px-3 py-1.5 text-sm bg-kb-surface border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border"
                        >
                          <option value={0}>Option A</option>
                          <option value={1}>Option B</option>
                          <option value={2}>Option C</option>
                          <option value={3}>Option D</option>
                        </select>
                      </label>
                      <label className="space-y-1 text-xs font-medium text-kb-ink sm:col-span-2">
                        <span>Explanation (shown after marking)</span>
                        <input
                          type="text"
                          maxLength={400}
                          value={dq.explanation}
                          onChange={(e) =>
                            handleUpdateDraftQuestion(dq.id, {explanation: e.target.value})
                          }
                          placeholder="Optional working or short explanation..."
                          className="w-full px-3 py-1.5 text-sm bg-kb-surface border border-kb-border rounded-md focus:outline-none focus:border-kb-emerald-border"
                        />
                      </label>
                    </div>
                  </div>
                ))}
              </div>

              {creatorError && (
                <div className="px-3 py-2 rounded bg-kb-danger-soft border border-[#B42318]/25 text-xs text-kb-danger-text">
                  {creatorError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-kb-border">
                <button
                  type="button"
                  onClick={() => setShowCreator(false)}
                  className="px-4 py-2 text-xs font-medium border border-kb-border text-kb-ink rounded-md hover:bg-kb-canvas cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatorBusy}
                  className="px-5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-60 cursor-pointer"
                >
                  {creatorBusy ? 'Publishing...' : 'Publish ECZ Quiz'}
                </button>
              </div>
            </form>
          )}

          {subjectTabs.length > 1 && (
            <div className="flex items-center gap-1 p-1 bg-kb-subtle rounded-md overflow-x-auto no-print">
              {subjectTabs.map((subj) => (
                <button
                  key={subj}
                  type="button"
                  onClick={() => setSubjectFilter(subj)}
                  className={`px-3 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    effectiveFilter === subj
                      ? 'bg-kb-surface text-kb-ink shadow-xs'
                      : 'text-kb-muted hover:text-kb-ink'
                  }`}
                >
                  {subj}
                </button>
              ))}
            </div>
          )}

          {filteredSets.length === 0 ? (
            <div className="bg-kb-surface border border-kb-border rounded-lg p-6 text-sm text-kb-muted no-print">
              {isRestrictedTutor && assignedSubjects.length === 0
                ? 'No subjects are assigned to your tutor account yet. Ask Mr. Lovewell Moonze or Levas Kamwajo to assign your subjects so you can view and set quizzes.'
                : isStudentView && activePaidSubjects.length === 0
                  ? 'No active paid subjects found for your account yet. Once your tuition payment is verified for a subject, its ECZ quizzes will appear here automatically.'
                  : 'No quizzes are published for this subject yet.'}
            </div>
          ) : (
            <div className="grid md:grid-cols-2 gap-4 no-print">
              {filteredSets.map((quiz) => {
                const allowDelete = canDeleteQuiz(quiz);
                const confirming = confirmDeleteId === quiz.id;
                const deleting = deletingId === quiz.id;
                return (
                  <div
                    key={quiz.id}
                    className="bg-kb-surface border border-kb-border rounded-lg p-6 flex flex-col justify-between gap-5"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs text-kb-muted">
                          {quiz.subject} · {quiz.paperCode} · {quiz.level}
                        </p>
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-kb-subtle text-kb-muted whitespace-nowrap shrink-0">
                          {quiz.isCustom ? `Set by ${quiz.createdByName || 'Tutor'}` : 'Built-in'}
                        </span>
                      </div>
                      <h3 className="font-serif text-lg font-semibold text-kb-ink">{quiz.title}</h3>
                      <p className="text-xs text-kb-muted tabular-nums">
                        {quiz.questions.length} questions · ~{quiz.durationMinutes} min
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleStart(quiz)}
                          className="px-4 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] transition-colors cursor-pointer"
                        >
                          Start Quiz
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleStart(quiz);
                            window.setTimeout(() => window.print(), 180);
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-kb-border text-kb-ink bg-kb-surface rounded-md hover:bg-kb-canvas cursor-pointer"
                        >
                          <Printer className="w-3.5 h-3.5 text-kb-emerald-text" />
                          Print Sheet
                        </button>
                      </div>
                      {allowDelete && (
                        confirming ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={() => void handleConfirmDelete(quiz.id)}
                              className="px-2.5 py-1.5 text-[11px] font-semibold bg-[#B42318] text-white rounded hover:bg-[#912018] disabled:opacity-60 cursor-pointer"
                            >
                              {deleting ? 'Deleting...' : 'Confirm Delete'}
                            </button>
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1.5 text-[11px] text-kb-muted hover:text-kb-ink cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(quiz.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-kb-danger-text bg-kb-danger-soft border border-[#B42318]/25 rounded-md hover:bg-kb-danger-soft-alt cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        )
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {visibleAttempts.length > 0 && (
            <section className="bg-kb-surface border border-kb-border rounded-lg overflow-x-auto no-print">
              <div className="px-5 py-4 border-b border-kb-border">
                <h3 className="font-serif text-base font-semibold text-kb-ink">Recent Quiz Attempts</h3>
              </div>
              <table className="w-full text-sm text-left">
                <thead className="bg-kb-canvas border-b border-kb-border text-xs font-medium text-kb-muted">
                  <tr>
                    <th className="px-4 py-3">Learner</th>
                    <th className="px-4 py-3">Quiz</th>
                    <th className="px-4 py-3 text-right">Score</th>
                    <th className="px-4 py-3">ECZ Grade</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E5DE]">
                  {visibleAttempts.slice(0, 10).map((att) => (
                    <tr key={att.id}>
                      <td className="px-4 py-3 font-medium text-kb-ink">{att.studentName}</td>
                      <td className="px-4 py-3 text-kb-muted">{att.quizTitle}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {att.score}/{att.totalQuestions}
                      </td>
                      <td className="px-4 py-3 font-medium text-kb-emerald-text">{att.eczGrade}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      ) : (
        <div className="space-y-6 print-sheet">
          {/* Print-only worksheet header */}
          <div className="print-only border-b-2 border-kb-emerald-border pb-4 mb-6">
            <div className="flex items-center gap-3">
              <img
                src={ASSETS.logoMark}
                alt="KingsBridge Tuition Center logo"
                className="w-10 h-10 object-contain shrink-0"
              />
              <div>
                <h1 className="font-serif text-2xl font-semibold text-kb-ink">
                  KingsBridge Tuition Center — Monze, Zambia
                </h1>
                <p className="text-xs text-kb-muted">
                  Founder: {CENTER_CONTACT.founderFullName} · {CENTER_CONTACT.phoneDisplay} · {selectedSet.paperCode} ({selectedSet.level})
                </p>
              </div>
            </div>
            <h2 className="font-serif text-lg font-semibold text-kb-ink mt-2">{selectedSet.title}</h2>
            <div className="mt-4 grid grid-cols-3 gap-4 text-xs text-kb-ink">
              <p>Learner Name: ________________________</p>
              <p>Date: ______________</p>
              <p>Score: ______ / {selectedSet.questions.length}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-kb-border pb-4 no-print">
            <div>
              <button
                type="button"
                onClick={handleCloseQuiz}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-kb-muted hover:text-kb-ink mb-2 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                All ECZ Quizzes
              </button>
              <h2 className="font-serif text-2xl font-semibold text-kb-ink">{selectedSet.title}</h2>
              <p className="text-xs text-kb-muted">
                {selectedSet.paperCode} · {selectedSet.level} · {Object.keys(answers).length}/{selectedSet.questions.length} answered
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5 text-kb-emerald-text" />
                Print Practice Sheet
              </button>
              {submitted && (
                <button
                  type="button"
                  onClick={() => handleStart(selectedSet)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Retry Quiz
                </button>
              )}
            </div>
          </div>

          {submitted && (() => {
            const score = selectedSet.questions.filter((q) => answers[q.id] === q.correctIndex).length;
            const total = selectedSet.questions.length;
            const eczGrade = calculateEczGrade(score, total);
            return (
              <div className="bg-kb-emerald-soft border border-kb-emerald-border/20 rounded-lg p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 no-print">
                <div className="space-y-1">
                  <p className="text-xs font-medium text-kb-emerald-text">Result &amp; ECZ Grade</p>
                  <h3 className="font-serif text-2xl font-semibold text-kb-ink">{eczGrade}</h3>
                  <p className="text-xs text-kb-muted">
                    {saving
                      ? 'Saving score to your portal...'
                      : savedNotice
                        ? 'Score saved to your KingsBridge progress record.'
                        : isAuthenticated
                          ? 'Attempt recorded.'
                          : 'Sign in to save practice scores to your student portal.'}
                  </p>
                </div>
                <p className="font-mono text-3xl font-semibold text-kb-emerald-text tabular-nums">
                  {score} / {total}
                </p>
              </div>
            );
          })()}

          <div className="space-y-4">
            {selectedSet.questions.map((q, idx) => {
              const chosen = answers[q.id];
              const isCorrect = submitted && chosen === q.correctIndex;
              return (
                <div key={q.id} className="bg-kb-surface border border-kb-border rounded-lg p-5 space-y-4">
                  <p className="text-sm font-semibold text-kb-ink">
                    <span className="font-mono text-kb-brass-text mr-2">{idx + 1}.</span>
                    {q.prompt}
                  </p>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {q.options.map((opt, optIdx) => {
                      const active = chosen === optIdx;
                      const showRight = submitted && optIdx === q.correctIndex;
                      const showWrong = submitted && active && optIdx !== q.correctIndex;
                      return (
                        <button
                          key={`${q.id}-${optIdx}`}
                          type="button"
                          disabled={submitted}
                          onClick={() => setAnswers((prev) => ({...prev, [q.id]: optIdx}))}
                          className={`text-left px-3.5 py-2.5 text-sm rounded-md border transition-colors cursor-pointer disabled:cursor-default ${
                            showRight
                              ? 'border-kb-emerald-border bg-kb-emerald-soft text-kb-emerald-text font-medium'
                              : showWrong
                                ? 'border-[#B42318] bg-kb-danger-soft-alt text-kb-danger-text'
                                : active
                                  ? 'border-kb-emerald-border bg-kb-subtle text-kb-ink font-medium'
                                  : 'border-kb-border bg-kb-surface text-kb-ink hover:bg-kb-canvas'
                          }`}
                        >
                          {String.fromCharCode(65 + optIdx)}. {opt}
                        </button>
                      );
                    })}
                  </div>
                  <div className="print-only pt-2 border-t border-dashed border-kb-border text-[11px] text-kb-muted">
                    Working / Answer: ________________________________________________________________
                  </div>
                  {submitted && (
                    <div className="flex items-start gap-2 text-xs text-kb-muted pt-2 border-t border-kb-border no-print">
                      {isCorrect ? (
                        <CheckCircle2 className="w-4 h-4 text-kb-emerald-text shrink-0 mt-0.5" />
                      ) : (
                        <XCircle className="w-4 h-4 text-kb-danger-text shrink-0 mt-0.5" />
                      )}
                      <span>
                        <strong className="text-kb-ink">{isCorrect ? 'Correct.' : 'Explanation:'}</strong>{' '}
                        {q.explanation || 'Review this topic with your tutor.'}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {!submitted && (
            <div className="flex items-center justify-between pt-2 no-print">
              <p className="text-xs text-kb-muted">
                {Object.keys(answers).length < selectedSet.questions.length
                  ? 'You can submit once all questions are answered.'
                  : 'All questions answered — ready to mark.'}
              </p>
              <button
                type="button"
                onClick={handleSubmit}
                disabled={Object.keys(answers).length === 0}
                className="px-6 py-2.5 text-sm font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] disabled:opacity-50 cursor-pointer"
              >
                Mark Quiz &amp; Show ECZ Grade
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );

  if (standalone) {
    return (
      <div className="min-h-screen bg-kb-canvas text-kb-ink">
        <header className="sticky top-0 z-30 h-16 bg-kb-surface border-b border-kb-border px-4 sm:px-6 flex items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                if (selectedSet) {
                  handleCloseQuiz();
                } else {
                  onBack?.();
                }
              }}
              aria-label="Go back"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-kb-ink bg-kb-canvas border border-kb-border-strong rounded-md hover:bg-kb-emerald-soft hover:border-kb-emerald-border hover:text-kb-emerald-text transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span>Back</span>
            </button>
            <button
              type="button"
              onClick={() => onBack?.()}
              className="font-serif text-lg sm:text-xl font-semibold tracking-tight text-kb-ink cursor-pointer whitespace-nowrap"
            >
              KingsBridge
            </button>
          </div>
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <span className="hidden sm:inline text-xs text-kb-muted">Monze, Zambia · ECZ Practice Center</span>
            <ThemeToggle />
            {isAuthenticated && onSignOut && (
              <button
                type="button"
                onClick={onSignOut}
                aria-label="Log out"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-white bg-[#B42318] sm:text-kb-danger-text sm:bg-kb-danger-soft border border-[#B42318]/30 rounded-md hover:bg-[#912018] sm:hover:bg-kb-danger-soft-alt transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                <span>Log Out</span>
              </button>
            )}
          </div>
        </header>
        <main className="max-w-5xl mx-auto px-6 py-10">{content}</main>
      </div>
    );
  }

  return content;
}
