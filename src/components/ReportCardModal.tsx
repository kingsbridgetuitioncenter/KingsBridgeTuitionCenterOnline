import React from 'react';
import {Download, Printer, X} from 'lucide-react';
import {ASSETS, CENTER_CONTACT, formatCurrency} from '../lib/catalog';
import {downloadFeeReceiptPdf, downloadReportCardPdf} from '../lib/pdfExport';
import type {Assessment, AttendanceRecord, PaymentReceipt, Student} from '../types';

interface ReportCardModalProps {
  student: Student;
  assessments: Assessment[];
  attendance: AttendanceRecord[];
  onClose: () => void;
}

export function ReportCardModal({student, assessments, attendance, onClose}: ReportCardModalProps) {
  const studentGrades = assessments.filter((a) => a.studentId === student.id || a.studentName === student.fullName);
  const studentAtt = attendance.filter((r) => r.studentId === student.id || r.studentName === student.fullName);
  const presentCount = studentAtt.filter((r) => r.status === 'Present' || r.status === 'Late').length;
  const averagePct =
    studentGrades.length > 0
      ? Math.round(
          studentGrades.reduce((sum, g) => sum + (g.maxScore > 0 ? (g.score / g.maxScore) * 100 : 0), 0) /
            studentGrades.length,
        )
      : null;

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto print-sheet">
      <div className="bg-white border border-[#E2E5DE] rounded-lg max-w-3xl w-full p-8 space-y-6 shadow-xl print-sheet">
        <div className="flex items-center justify-between gap-4 no-print border-b border-[#E2E5DE] pb-4">
          <h2 className="font-serif text-lg font-semibold text-[#13201B]">Printable Term Report Card</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => downloadReportCardPdf(student, assessments, attendance)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-[#0F4C3A] text-white rounded-md hover:bg-[#0B3A2C] cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-[#E2E5DE] bg-white text-[#13201B] rounded-md hover:bg-[#F1F2EE] cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              Print
            </button>
            <button
              type="button"
              aria-label="Close report card"
              onClick={onClose}
              className="p-2 text-[#52605A] hover:text-[#13201B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Official Report Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b-2 border-[#0F4C3A] pb-5">
          <div className="flex items-start gap-3">
            <img
              src={ASSETS.logoMark}
              alt="KingsBridge Tuition Center logo"
              className="w-11 h-11 object-contain shrink-0 mt-0.5"
            />
            <div>
              <p className="font-serif text-2xl font-semibold text-[#13201B]">KingsBridge Tuition Center</p>
              <p className="text-xs text-[#52605A] mt-1">
                Monze, Southern Province, Zambia · ECZ Academic Tuition &amp; Online Classes
              </p>
              <p className="text-xs text-[#52605A]">admissions@kingsbridgemonze.zm · +260 979 197 369</p>
            </div>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-xs font-semibold text-[#0F4C3A]">Official Learner Progress Report</p>
            <p className="font-mono text-xs text-[#52605A] mt-0.5">
              Issued: {new Date().toLocaleDateString('en-ZM')}
            </p>
          </div>
        </div>

        {/* Student Details */}
        <div className="grid sm:grid-cols-2 gap-4 text-sm bg-[#F9F9F7] border border-[#E2E5DE] rounded-md p-4">
          <div className="space-y-1">
            <p><span className="text-[#52605A]">Learner Name:</span> <strong className="text-[#13201B]">{student.fullName}</strong></p>
            <p><span className="text-[#52605A]">Level / Grade:</span> <strong className="text-[#13201B]">{student.gradeLevel}</strong></p>
            <p><span className="text-[#52605A]">Program:</span> <strong className="text-[#13201B]">{student.primaryCourse}</strong></p>
          </div>
          <div className="space-y-1">
            <p><span className="text-[#52605A]">Parent / Guardian:</span> <strong className="text-[#13201B]">{student.parentName}</strong></p>
            <p><span className="text-[#52605A]">Attendance Rate:</span> <strong className="font-mono text-[#13201B] tabular-nums">{student.attendanceRate}%</strong> {studentAtt.length > 0 ? `(${presentCount}/${studentAtt.length} logged)` : ''}</p>
            <p><span className="text-[#52605A]">Average Score:</span> <strong className="font-mono text-[#0F4C3A] tabular-nums">{averagePct !== null ? `${averagePct}%` : 'Pending'}</strong></p>
          </div>
        </div>

        {/* ECZ Grades Table */}
        <div className="border border-[#E2E5DE] rounded-md overflow-hidden">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#F9F9F7] border-b border-[#E2E5DE] text-xs font-medium text-[#52605A]">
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
                  <td colSpan={4} className="px-4 py-6 text-center text-[#52605A] text-xs">
                    No graded assessments recorded yet for this learner.
                  </td>
                </tr>
              ) : (
                studentGrades.map((g) => (
                  <tr key={g.id}>
                    <td className="px-4 py-3 font-medium text-[#13201B]">
                      {g.title}
                      <span className="block text-[11px] font-normal text-[#52605A]">{g.courseTitle}</span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {g.score}/{g.maxScore}
                    </td>
                    <td className="px-4 py-3 font-medium text-[#0F4C3A] whitespace-nowrap">{g.gradeLabel}</td>
                    <td className="px-4 py-3 text-xs text-[#52605A]">{g.feedback || 'Satisfactory progress.'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Tutor Notes & Signatures */}
        <div className="space-y-4">
          <div className="text-xs text-[#52605A] border-t border-[#E2E5DE] pt-3">
            <strong className="text-[#13201B]">General Comment:</strong>{' '}
            {student.notes || 'Consistent attendance and participation encouraged ahead of ECZ examinations.'}
          </div>
          <div className="grid grid-cols-2 gap-8 pt-6 text-xs text-[#52605A]">
            <div className="border-t border-[#13201B] pt-2">
              <p className="font-semibold text-[#13201B]">Mr. Lovewell Moonze</p>
              <p>Director · {CENTER_CONTACT.phoneDisplay} · Monze, Zambia</p>
            </div>
            <div className="border-t border-[#13201B] pt-2">
              <p className="font-semibold text-[#13201B]">Parent / Guardian Signature</p>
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
      <div className="bg-white border border-[#E2E5DE] rounded-lg max-w-lg w-full p-8 space-y-6 shadow-xl print-sheet">
        <div className="flex items-center justify-between gap-4 no-print border-b border-[#E2E5DE] pb-3">
          <h2 className="font-serif text-lg font-semibold text-[#13201B]">Official Fee Receipt</h2>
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
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold border border-[#E2E5DE] bg-white text-[#13201B] rounded-md hover:bg-[#F1F2EE] cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print
            </button>
            <button
              type="button"
              aria-label="Close receipt"
              onClick={onClose}
              className="p-1.5 text-[#52605A] hover:text-[#13201B] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="border-b-2 border-[#0F4C3A] pb-4 flex items-center gap-3">
          <img
            src={ASSETS.logoMark}
            alt="KingsBridge Tuition Center logo"
            className="w-10 h-10 object-contain shrink-0"
          />
          <div className="space-y-0.5">
            <p className="font-serif text-xl font-semibold text-[#13201B]">KingsBridge Tuition Center</p>
            <p className="text-xs text-[#52605A]">Monze, Southern Province, Zambia · Official Mobile Money Receipt</p>
          </div>
        </div>

        <div className="space-y-2.5 text-sm divide-y divide-[#E2E5DE]">
          <div className="py-2 flex justify-between">
            <span className="text-[#52605A]">Receipt No.</span>
            <span className="font-mono font-semibold text-[#13201B]">{receipt.receiptNumber}</span>
          </div>
          <div className="py-2 flex justify-between">
            <span className="text-[#52605A]">Learner</span>
            <span className="font-medium text-[#13201B]">{receipt.studentName}</span>
          </div>
          <div className="py-2 flex justify-between">
            <span className="text-[#52605A]">Term / Period</span>
            <span className="text-[#13201B]">{receipt.periodLabel}</span>
          </div>
          <div className="py-2 flex justify-between">
            <span className="text-[#52605A]">Network</span>
            <span className="text-[#13201B]">{receipt.network}</span>
          </div>
          <div className="py-2 flex justify-between">
            <span className="text-[#52605A]">Sender Phone</span>
            <span className="font-mono text-[#13201B]">{receipt.senderPhone}</span>
          </div>
          <div className="py-2 flex justify-between">
            <span className="text-[#52605A]">Transaction Ref</span>
            <span className="font-mono text-[#13201B]">{receipt.reference}</span>
          </div>
          <div className="py-2 flex justify-between">
            <span className="text-[#52605A]">Status</span>
            <span className="font-semibold text-[#0F4C3A]">{receipt.status}</span>
          </div>
          <div className="pt-3 flex justify-between text-base">
            <span className="font-semibold text-[#13201B]">Amount Paid</span>
            <span className="font-mono font-semibold text-[#0F4C3A] tabular-nums">{formatCurrency(receipt.amount)}</span>
          </div>
        </div>

        <p className="text-[11px] text-[#52605A] pt-4 border-t border-[#E2E5DE]">
          Issued under KingsBridge Tuition Center, Monze (Director: Mr. Lovewell Moonze · +260 979 197 369). Thank you for investing in your learner&apos;s education.
        </p>
      </div>
    </div>
  );
}
