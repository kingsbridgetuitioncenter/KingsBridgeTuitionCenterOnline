import React from 'react';
import {Download, Printer, X} from 'lucide-react';
import {ASSETS, CENTER_CONTACT, formatCurrency} from '../lib/catalog';
import {downloadFeeReceiptPdf, downloadReportCardPdf, type ReportCardRankInfo} from '../lib/pdfExport';
import {formatOrdinal} from '../lib/reportRanking';
import type {Assessment, AttendanceRecord, PaymentReceipt, Student} from '../types';

interface ReportCardModalProps {
  student: Student;
  assessments: Assessment[];
  attendance: AttendanceRecord[];
  rankInfo?: ReportCardRankInfo;
  onClose: () => void;
}

export function ReportCardModal({student, assessments, attendance, rankInfo, onClose}: ReportCardModalProps) {
  const studentGrades = assessments.filter((a) => a.studentId === student.id || a.studentName === student.fullName);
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

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto print-sheet">
      <div className="bg-kb-surface border border-kb-border rounded-lg max-w-3xl w-full p-8 space-y-6 shadow-xl print-sheet">
        <div className="flex items-center justify-between gap-4 no-print border-b border-kb-border pb-4">
          <h2 className="font-serif text-lg font-semibold text-kb-ink">Printable Term Report Card</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadReportCardPdf(student, assessments, attendance, rankInfo)}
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
            <img
              src={ASSETS.logoMark}
              alt="KingsBridge Tuition Center logo"
              className="w-11 h-11 object-contain shrink-0 mt-0.5"
            />
            <div>
              <p className="font-serif text-2xl font-semibold text-kb-ink">KingsBridge Tuition Center</p>
              <p className="text-xs text-kb-muted mt-1">
                Monze, Southern Province, Zambia · ECZ Academic Tuition &amp; Online Classes
              </p>
              <p className="text-xs text-kb-muted">admissions@kingsbridgemonze.zm · +260 979 197 369</p>
            </div>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-xs font-semibold text-kb-emerald-text">Official Learner Progress Report</p>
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
            <p><span className="text-kb-muted">Program:</span> <strong className="text-kb-ink">{student.primaryCourse}</strong></p>
          </div>
          <div className="space-y-1">
            <p><span className="text-kb-muted">Parent / Guardian:</span> <strong className="text-kb-ink">{student.parentName}</strong></p>
            <p><span className="text-kb-muted">Attendance Rate:</span> <strong className="font-mono text-kb-ink tabular-nums">{student.attendanceRate}%</strong> {studentAtt.length > 0 ? `(${presentCount}/${studentAtt.length} logged)` : ''}</p>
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
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E5DE]">
              {studentGrades.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-kb-muted text-xs">
                    No graded assessments recorded yet for this learner.
                  </td>
                </tr>
              ) : (
                studentGrades.map((g) => (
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
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Tutor Notes & Signatures */}
        <div className="space-y-4">
          <div className="text-xs text-kb-muted border-t border-kb-border pt-3">
            <strong className="text-kb-ink">General Comment:</strong>{' '}
            {student.notes || 'Consistent attendance and participation encouraged ahead of ECZ examinations.'}
          </div>
          <div className="grid grid-cols-2 gap-8 pt-6 text-xs text-kb-muted">
            <div className="border-t border-kb-ink pt-2">
              <p className="font-semibold text-kb-ink">Mr. Lovewell Moonze</p>
              <p>Director · {CENTER_CONTACT.phoneDisplay} · Monze, Zambia</p>
            </div>
            <div className="border-t border-kb-ink pt-2">
              <p className="font-semibold text-kb-ink">Parent / Guardian Signature</p>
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
