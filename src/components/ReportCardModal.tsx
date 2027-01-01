import React, {useEffect, useState} from 'react';
import {Check, Download, Edit3, Printer, Trash2, X} from 'lucide-react';
import {ASSETS, CENTER_CONTACT, formatCurrency} from '../lib/catalog';
import {deleteAssessment, updateAssessment, updateStudentNotes} from '../lib/firestoreService';
import {downloadFeeReceiptPdf, downloadReportCardPdf, type ReportCardRankInfo} from '../lib/pdfExport';
import {computeEczGrade, formatOrdinal} from '../lib/reportRanking';
import {useBackHandler} from '../lib/backStack';
import type {Assessment, AttendanceRecord, PaymentReceipt, SchoolBranding, Student} from '../types';

interface ReportCardModalProps {
  student: Student;
  assessments: Assessment[];
  attendance: AttendanceRecord[];
  rankInfo?: ReportCardRankInfo;
  isStaff?: boolean;
  isAdmin?: boolean;
  currentUserId?: string;
  branding?: SchoolBranding;
  onSaveNotes?: (studentId: string, notes: string) => Promise<void>;
  onUpdateResult?: (
    assessmentId: string,
    input: {title: string; score: number; maxScore: number; gradeLabel: string; feedback: string},
  ) => Promise<void>;
  onDeleteResult?: (assessmentId: string) => Promise<void>;
  onSaved?: (message: string) => Promise<void> | void;
  onError?: (message: string) => void;
  onClose: () => void;
}

export function ReportCardModal({
  student,
  assessments,
  attendance,
  rankInfo,
  isStaff = false,
  isAdmin = false,
  currentUserId = '',
  branding,
  onSaveNotes,
  onUpdateResult,
  onDeleteResult,
  onSaved,
  onError,
  onClose,
}: ReportCardModalProps) {
  useBackHandler(true, onClose);
  const [localNotes, setLocalNotes] = useState(student.notes || '');
  const [localAssessments, setLocalAssessments] = useState<Assessment[]>(assessments);
  const [editingComment, setEditingComment] = useState(false);
  const [commentDraft, setCommentDraft] = useState(student.notes || '');
  const [savingComment, setSavingComment] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editScore, setEditScore] = useState('');
  const [editMaxScore, setEditMaxScore] = useState('100');
  const [editFeedback, setEditFeedback] = useState('');
  const [savingResult, setSavingResult] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingResult, setDeletingResult] = useState(false);

  const canDeleteResult = (g: Assessment) =>
    isAdmin || (isStaff && Boolean(currentUserId) && g.authorUid === currentUserId);

  const handleDeleteRow = async (g: Assessment) => {
    setDeletingResult(true);
    try {
      if (onDeleteResult) {
        await onDeleteResult(g.id);
      } else {
        await deleteAssessment(g.id);
      }
      setLocalAssessments((prev) => prev.filter((item) => item.id !== g.id));
      setConfirmDeleteId(null);
      if (editingId === g.id) setEditingId(null);
      await onSaved?.(`Deleted result "${g.title}" for ${student.fullName}.`);
    } catch (err) {
      console.error('Failed to delete assessment:', err);
      onError?.('Could not delete result. You can only delete marks you entered (or ask an admin).');
    } finally {
      setDeletingResult(false);
    }
  };

  useEffect(() => {
    setLocalNotes(student.notes || '');
    setCommentDraft(student.notes || '');
  }, [student.id, student.notes]);

  useEffect(() => {
    setLocalAssessments(assessments);
  }, [assessments]);

  const effectiveStudent: Student = {...student, notes: localNotes};
  const studentGrades = localAssessments.filter(
    (a) => a.studentId === student.id || a.studentName === student.fullName,
  );
  const studentAtt = attendance.filter((r) => r.studentId === student.id || r.studentName === student.fullName);
  const presentCount = studentAtt.filter((r) => r.status === 'Present' || r.status === 'Late').length;
  const averagePct =
    studentGrades.length > 0
      ? Math.round(
          (studentGrades.reduce((sum, g) => sum + (g.maxScore > 0 ? (g.score / g.maxScore) * 100 : 0), 0) /
            studentGrades.length) *
            10,
        ) / 10
      : null;

  const handleSaveComment = async () => {
    const clean = commentDraft.trim().slice(0, 500);
    setSavingComment(true);
    try {
      if (onSaveNotes) {
        await onSaveNotes(student.id, clean);
      } else {
        await updateStudentNotes(student.id, clean);
      }
      setLocalNotes(clean);
      setEditingComment(false);
      await onSaved?.(`Updated report card comment for ${student.fullName}.`);
    } catch (err) {
      console.error('Failed to save report card comment:', err);
      onError?.('Could not save comment. Check your connection and try again.');
    } finally {
      setSavingComment(false);
    }
  };

  const startEditRow = (g: Assessment) => {
    setEditingId(g.id);
    setEditTitle(g.title);
    setEditScore(String(g.score));
    setEditMaxScore(String(g.maxScore));
    setEditFeedback(g.feedback || '');
  };

  const handleSaveRow = async (g: Assessment) => {
    const cleanTitle = editTitle.trim();
    const maxScore = Math.max(1, Math.min(1000, Number(editMaxScore) || 100));
    const numeric = Number(editScore);
    if (cleanTitle.length < 2) {
      onError?.('Enter an assessment title (at least 2 characters).');
      return;
    }
    if (!Number.isFinite(numeric) || numeric < 0 || numeric > maxScore) {
      onError?.(`Enter a valid mark between 0 and ${maxScore}.`);
      return;
    }
    const cleanFeedback = editFeedback.trim().slice(0, 600);
    const gradeLabel = computeEczGrade(maxScore > 0 ? (numeric / maxScore) * 100 : 0);
    setSavingResult(true);
    try {
      const payload = {
        title: cleanTitle,
        score: numeric,
        maxScore,
        gradeLabel,
        feedback: cleanFeedback,
      };
      if (onUpdateResult) {
        await onUpdateResult(g.id, payload);
      } else {
        await updateAssessment(g.id, payload);
      }
      setLocalAssessments((prev) =>
        prev.map((item) =>
          item.id === g.id
            ? {...item, title: cleanTitle, score: numeric, maxScore, gradeLabel, feedback: cleanFeedback}
            : item,
        ),
      );
      setEditingId(null);
      await onSaved?.(`Updated result for ${student.fullName} (${cleanTitle}).`);
    } catch (err) {
      console.error('Failed to update assessment:', err);
      onError?.('Could not update result. Check your connection and try again.');
    } finally {
      setSavingResult(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto print-sheet">
      <div className="bg-kb-surface border border-kb-border rounded-lg max-w-3xl w-full p-8 space-y-6 shadow-xl print-sheet">
        <div className="flex items-center justify-between gap-4 no-print border-b border-kb-border pb-4">
          <h2 className="font-serif text-lg font-semibold text-kb-ink">
            {rankInfo?.termLabel ? `Printable ${rankInfo.termLabel} Report Card` : 'Printable Term Report Card'}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() =>
                downloadReportCardPdf(effectiveStudent, localAssessments, attendance, {
                  position: rankInfo?.position ?? null,
                  totalRanked: rankInfo?.totalRanked ?? 0,
                  termLabel: rankInfo?.termLabel,
                  filterLabel: rankInfo?.filterLabel,
                  branding: branding || rankInfo?.branding,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print
            </button>
            <button
              type="button"
              aria-label="Close report card"
              onClick={onClose}
              className="p-2 text-kb-muted hover:text-kb-ink cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Official Report Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b-2 border-kb-emerald-border pb-5">
          <div className="flex items-start gap-3">
            {!branding && (
              <img
                src={ASSETS.logoMark}
                alt="KingsBridge Tuition Center logo"
                className="w-11 h-11 object-contain shrink-0 mt-0.5"
              />
            )}
            <div>
              <p className="font-serif text-2xl font-semibold text-kb-ink">
                {branding?.name || 'KingsBridge Tuition Center'}
              </p>
              <p className="text-xs text-kb-muted mt-1">
                {branding
                  ? [branding.location, branding.motto].filter(Boolean).join(' · ') || 'Official Academic Report Card'
                  : 'Monze, Southern Province, Zambia · ECZ Academic Tuition & Online Classes'}
              </p>
              <p className="text-xs text-kb-muted">
                {branding
                  ? branding.phone || ''
                  : 'admissions@kingsbridgemonze.zm · +260 979 197 369'}
              </p>
            </div>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-xs font-semibold text-kb-emerald-text">
              Official {rankInfo?.termLabel ? `${rankInfo.termLabel} ` : ''}Learner Progress Report
            </p>
            <p className="font-mono text-xs text-kb-muted mt-0.5">
              Issued: {new Date().toLocaleDateString('en-ZM')}
            </p>
          </div>
        </div>

        {/* Student Details */}
        <div className="grid sm:grid-cols-2 gap-4 text-sm bg-kb-canvas border border-kb-border rounded-md p-4">
          <div className="space-y-1">
            <p><span className="text-kb-muted">Learner Name:</span> <strong className="text-kb-ink">{student.fullName}</strong></p>
            <p><span className="text-kb-muted">Level / Grade:</span> <strong className="text-kb-ink">{student.gradeLevel}</strong></p>
            {!branding && (
              <p><span className="text-kb-muted">Program:</span> <strong className="text-kb-ink">{student.primaryCourse}</strong></p>
            )}
          </div>
          <div className="space-y-1">
            {rankInfo?.termLabel && (
              <p><span className="text-kb-muted">Term:</span> <strong className="text-kb-ink">{rankInfo.termLabel}</strong></p>
            )}
            {!branding && (
              <p><span className="text-kb-muted">Attendance Rate:</span> <strong className="font-mono text-kb-ink tabular-nums">{student.attendanceRate}%</strong> {studentAtt.length > 0 ? `(${presentCount}/${studentAtt.length} logged)` : ''}</p>
            )}
            <p>
              <span className="text-kb-muted">Average Score:</span>{' '}
              <strong className="font-mono text-kb-emerald-text tabular-nums">{averagePct !== null ? `${averagePct}%` : 'Pending'}</strong>
              {rankInfo?.position && rankInfo.totalRanked > 0 && (
                <span className="ml-2 text-xs font-semibold text-kb-ink">
                  · Position: <span className="font-mono tabular-nums">{formatOrdinal(rankInfo.position)}</span> of {rankInfo.totalRanked}
                </span>
              )}
            </p>
          </div>
        </div>

        {/* ECZ Grades Table */}
        <div className="border border-kb-border rounded-md overflow-hidden">
          <table className="w-full text-sm text-left">
            <thead className="bg-kb-canvas border-b border-kb-border text-xs font-medium text-kb-muted">
              <tr>
                <th className="px-4 py-2.5">Assessment / Paper</th>
                <th className="px-4 py-2.5 text-right">Score</th>
                <th className="px-4 py-2.5">ECZ Grade</th>
                <th className="px-4 py-2.5">Tutor Remarks</th>
                {isStaff && <th className="px-3 py-2.5 text-right no-print w-36">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E5DE]">
              {studentGrades.length === 0 ? (
                <tr>
                  <td colSpan={isStaff ? 5 : 4} className="px-4 py-6 text-center text-kb-muted text-xs">
                    No graded assessments recorded yet for this learner.
                  </td>
                </tr>
              ) : (
                studentGrades.map((g) => {
                  const isEditingRow = isStaff && editingId === g.id;
                  const maxNum = Math.max(1, Number(editMaxScore) || 100);
                  const editPct =
                    editScore.trim() !== '' && Number.isFinite(Number(editScore))
                      ? Math.round((Number(editScore) / maxNum) * 100)
                      : null;
                  if (isEditingRow) {
                    return (
                      <tr key={g.id} className="bg-kb-canvas no-print">
                        <td colSpan={5} className="px-4 py-3 space-y-2">
                          <div className="grid sm:grid-cols-4 gap-2">
                            <input
                              type="text"
                              value={editTitle}
                              onChange={(e) => setEditTitle(e.target.value)}
                              className="sm:col-span-2 px-2.5 py-1.5 text-xs border border-kb-border rounded bg-kb-surface text-kb-ink"
                            />
                            <input
                              type="number"
                              min={0}
                              max={maxNum}
                              step="any"
                              value={editScore}
                              onChange={(e) => setEditScore(e.target.value)}
                              className="px-2.5 py-1.5 text-xs font-mono tabular-nums border border-kb-border rounded bg-kb-surface text-kb-ink"
                            />
                            <input
                              type="number"
                              min={1}
                              max={1000}
                              value={editMaxScore}
                              onChange={(e) => setEditMaxScore(e.target.value)}
                              className="px-2.5 py-1.5 text-xs font-mono tabular-nums border border-kb-border rounded bg-kb-surface text-kb-ink"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={editFeedback}
                              onChange={(e) => setEditFeedback(e.target.value)}
                              placeholder="Tutor remark"
                              className="flex-1 min-w-[160px] px-2.5 py-1.5 text-xs border border-kb-border rounded bg-kb-surface text-kb-ink"
                            />
                            <span className="text-[11px] font-medium text-kb-emerald-text">
                              {editPct !== null && editPct >= 0 && editPct <= 100
                                ? `${editPct}% · ${computeEczGrade(editPct)}`
                                : '—'}
                            </span>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="px-2 py-1 text-xs text-kb-muted hover:text-kb-ink cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={savingResult}
                              onClick={() => handleSaveRow(g)}
                              className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold bg-[#0F4C3A] text-white rounded cursor-pointer disabled:opacity-60"
                            >
                              <Check className="w-3 h-3" />
                              {savingResult ? 'Saving...' : 'Save'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={g.id}>
                      <td className="px-4 py-3 font-medium text-kb-ink">
                        {g.title}
                        <span className="block text-[11px] font-normal text-kb-muted">{g.courseTitle}</span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {g.score}/{g.maxScore}
                      </td>
                      <td className="px-4 py-3 font-medium text-kb-emerald-text whitespace-nowrap">{g.gradeLabel}</td>
                      <td className="px-4 py-3 text-xs text-kb-muted">{g.feedback || 'Satisfactory progress.'}</td>
                      {isStaff && (
                        <td className="px-3 py-3 text-right no-print">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmDeleteId(null);
                                startEditRow(g);
                              }}
                              aria-label={`Edit result for ${g.title}`}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] border border-kb-border rounded text-kb-ink hover:bg-kb-subtle cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3 text-kb-brass-text" />
                              Edit
                            </button>
                            {canDeleteResult(g) &&
                              (confirmDeleteId === g.id ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={deletingResult}
                                    onClick={() => handleDeleteRow(g)}
                                    className="px-2 py-1 text-[11px] font-semibold rounded bg-[#B42318] text-white hover:bg-[#912018] disabled:opacity-60 cursor-pointer"
                                  >
                                    {deletingResult ? '...' : 'Confirm'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={deletingResult}
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-1.5 py-1 text-[11px] text-kb-muted hover:text-kb-ink cursor-pointer"
                                  >
                                    No
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(g.id)}
                                  aria-label={`Delete result for ${g.title}`}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] border border-[#B42318]/30 rounded bg-kb-danger-soft-alt text-kb-danger-text hover:opacity-90 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              ))}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Tutor Notes & Signatures */}
        <div className="space-y-4">
          <div className="text-xs text-kb-muted border-t border-kb-border pt-3 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div>
                <strong className="text-kb-ink">General Comment:</strong>{' '}
                {localNotes || 'Consistent attendance and participation encouraged ahead of ECZ examinations.'}
              </div>
              {isStaff && !editingComment && (
                <button
                  type="button"
                  onClick={() => {
                    setCommentDraft(localNotes);
                    setEditingComment(true);
                  }}
                  className="no-print inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border border-kb-border rounded bg-kb-canvas text-kb-ink hover:bg-kb-subtle shrink-0 cursor-pointer"
                >
                  <Edit3 className="w-3 h-3 text-kb-brass-text" />
                  {localNotes ? 'Edit Comment' : 'Add Comment'}
                </button>
              )}
            </div>
            {isStaff && editingComment && (
              <div className="no-print flex flex-col sm:flex-row gap-2 pt-1">
                <textarea
                  rows={2}
                  maxLength={500}
                  value={commentDraft}
                  onChange={(e) => setCommentDraft(e.target.value)}
                  placeholder="Enter a general report card comment..."
                  className="flex-1 px-3 py-2 text-xs border border-kb-border rounded-md bg-kb-canvas text-kb-ink focus:outline-none focus:border-kb-emerald-border"
                />
                <div className="flex sm:flex-col gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={savingComment}
                    onClick={handleSaveComment}
                    className="inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded cursor-pointer disabled:opacity-60"
                  >
                    <Check className="w-3 h-3" />
                    {savingComment ? 'Saving...' : 'Save'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingComment(false)}
                    className="px-3 py-1.5 text-xs text-kb-muted hover:text-kb-ink cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
          <div className="grid grid-cols-2 gap-8 pt-6 text-xs text-kb-muted">
            <div className="border-t border-kb-ink pt-2">
              <p className="font-semibold text-kb-ink">{branding?.headTeacher?.trim() || 'Mr. Lovewell Moonze'}</p>
              <p>
                {branding
                  ? [branding.location, branding.phone].filter(Boolean).join(' · ') || 'Head Teacher / Director'
                  : `Director · ${CENTER_CONTACT.phoneDisplay} · Monze, Zambia`}
              </p>
            </div>
            <div className="border-t border-kb-ink pt-2">
              <p className="font-semibold text-kb-ink">Class Tutor / Examiner</p>
              <p>Date: ____________________</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface FeeReceiptModalProps {
  receipt: PaymentReceipt;
  onClose: () => void;
}

export function FeeReceiptModal({receipt, onClose}: FeeReceiptModalProps) {
  useBackHandler(true, onClose);
  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto print-sheet">
      <div className="bg-kb-surface border border-kb-border rounded-lg max-w-lg w-full p-8 space-y-6 shadow-xl print-sheet">
        <div className="flex items-center justify-between gap-4 no-print border-b border-kb-border pb-3">
          <h2 className="font-serif text-lg font-semibold text-kb-ink">Official Fee Receipt</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadFeeReceiptPdf(receipt)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold border border-kb-border bg-kb-surface text-kb-ink rounded-md hover:bg-kb-subtle cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              aria-label="Close receipt"
              onClick={onClose}
              className="p-1.5 text-kb-muted hover:text-kb-ink cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="border-b-2 border-kb-emerald-border pb-4 flex items-center gap-3">
          <img
            src={ASSETS.logoMark}
            alt="KingsBridge Tuition Center logo"
            className="w-10 h-10 object-contain shrink-0"
          />
          <div className="space-y-0.5">
            <p className="font-serif text-xl font-semibold text-kb-ink">KingsBridge Tuition Center</p>
            <p className="text-xs text-kb-muted">Monze, Southern Province, Zambia · Official Mobile Money Receipt</p>
          </div>
        </div>

        <div className="space-y-2.5 text-sm divide-y divide-[#E2E5DE]">
          <div className="py-2 flex justify-between">
            <span className="text-kb-muted">Receipt No.</span>
            <span className="font-mono font-semibold text-kb-ink">{receipt.receiptNumber}</span>
          </div>
          <div className="py-2 flex justify-between">
            <span className="text-kb-muted">Learner</span>
            <span className="font-medium text-kb-ink">{receipt.studentName}</span>
          </div>
          <div className="py-2 flex justify-between">
            <span className="text-kb-muted">Term / Period</span>
            <span className="text-kb-ink">{receipt.periodLabel}</span>
          </div>
          <div className="py-2 flex justify-between">
            <span className="text-kb-muted">Network</span>
            <span className="text-kb-ink">{receipt.network}</span>
          </div>
          <div className="py-2 flex justify-between">
            <span className="text-kb-muted">Sender Phone</span>
            <span className="font-mono text-kb-ink">{receipt.senderPhone}</span>
          </div>
          <div className="py-2 flex justify-between">
            <span className="text-kb-muted">Transaction Ref</span>
            <span className="font-mono text-kb-ink">{receipt.reference}</span>
          </div>
          <div className="py-2 flex justify-between">
            <span className="text-kb-muted">Status</span>
            <span className="font-semibold text-kb-emerald-text">{receipt.status}</span>
          </div>
          <div className="pt-3 flex justify-between text-base">
            <span className="font-semibold text-kb-ink">Amount Paid</span>
            <span className="font-mono font-semibold text-kb-emerald-text tabular-nums">{formatCurrency(receipt.amount)}</span>
          </div>
        </div>

        <p className="text-[11px] text-kb-muted pt-4 border-t border-kb-border">
          Issued under KingsBridge Tuition Center, Monze (Director: Mr. Lovewell Moonze · +260 979 197 369). Thank you for investing in your learner&apos;s education.
        </p>
      </div>
    </div>
  );
}
