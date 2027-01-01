import {jsPDF} from 'jspdf';
import {CENTER_CONTACT, formatCurrency, getStudentPaidSubjects} from './catalog';
import type {
  Assessment,
  AttendanceRecord,
  ClassSession,
  Course,
  Invoice,
  PaymentReceipt,
  SchoolBranding,
  Student,
} from '../types';

const BRAND_GREEN: [number, number, number] = [15, 76, 58];
const TEXT_DARK: [number, number, number] = [19, 32, 27];
const TEXT_MUTED: [number, number, number] = [82, 96, 90];
const BORDER_LIGHT: [number, number, number] = [226, 229, 222];
const ROW_ALT: [number, number, number] = [246, 248, 246];
const HEADER_BG: [number, number, number] = [232, 240, 237];

function slugifyFilename(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'document'
  );
}

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

function drawBrandHeader(
  doc: jsPDF,
  title: string,
  subtitle?: string,
  branding?: SchoolBranding,
): number {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const orgName = branding?.name?.trim() || 'KingsBridge Tuition Center';
  const orgMeta = branding
    ? [branding.location, branding.phone, branding.motto].filter(Boolean).join('  ·  ')
    : `Monze, Southern Province, Zambia  ·  ${CENTER_CONTACT.phoneDisplay}  ·  ${CENTER_CONTACT.email}`;

  doc.setFillColor(...BRAND_GREEN);
  doc.rect(0, 0, pageWidth, 4, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(...TEXT_DARK);
  doc.text(orgName, margin, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_MUTED);
  if (orgMeta) {
    doc.text(orgMeta, margin, 21);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(...BRAND_GREEN);
  doc.text(title, margin, 30);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(`Issued: ${new Date().toLocaleDateString('en-ZM')}`, pageWidth - margin, 16, {
    align: 'right',
  });

  let y = 34;
  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT_MUTED);
    const lines = doc.splitTextToSize(subtitle, pageWidth - margin * 2) as string[];
    doc.text(lines, margin, y);
    y += lines.length * 4 + 2;
  }

  doc.setDrawColor(...BRAND_GREEN);
  doc.setLineWidth(0.5);
  doc.line(margin, y, pageWidth - margin, y);
  return y + 6;
}

function applyPageFooters(doc: jsPDF, branding?: SchoolBranding) {
  const totalPages = doc.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const footerLabel = branding?.name?.trim()
    ? `${branding.name.trim()} — Official Report Export`
    : 'KingsBridge Tuition Center — Official Portal Export';
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.setDrawColor(...BORDER_LIGHT);
    doc.setLineWidth(0.2);
    doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);
    doc.text(footerLabel, 14, pageHeight - 7.5);
    doc.text(`Page ${i} of ${totalPages}`, pageWidth - 14, pageHeight - 7.5, {align: 'right'});
  }
}

interface TableColumn {
  label: string;
  weight: number;
  align?: 'left' | 'right';
}

function exportTablePdf(options: {
  title: string;
  subtitle?: string;
  filename: string;
  orientation?: 'portrait' | 'landscape';
  columns: TableColumn[];
  rows: string[][];
  summaryLines?: string[];
  branding?: SchoolBranding;
}): void {
  const doc = new jsPDF({
    orientation: options.orientation || 'landscape',
    unit: 'mm',
    format: 'a4',
  });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const usableWidth = pageWidth - margin * 2;
  const totalWeight = options.columns.reduce((sum, c) => sum + c.weight, 0);
  const colWidths = options.columns.map((c) => (c.weight / totalWeight) * usableWidth);

  let y = drawBrandHeader(doc, options.title, options.subtitle, options.branding);

  if (options.summaryLines && options.summaryLines.length > 0) {
    doc.setFillColor(...ROW_ALT);
    doc.setDrawColor(...BORDER_LIGHT);
    const boxHeight = options.summaryLines.length * 4.8 + 5;
    doc.roundedRect(margin, y - 1, usableWidth, boxHeight, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT_DARK);
    options.summaryLines.forEach((line, idx) => {
      doc.text(line, margin + 3, y + 3.5 + idx * 4.8);
    });
    y += boxHeight + 5;
  }

  const drawHeaderRow = () => {
    doc.setFillColor(...HEADER_BG);
    doc.setDrawColor(...BORDER_LIGHT);
    doc.rect(margin, y, usableWidth, 7.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...BRAND_GREEN);
    let x = margin;
    options.columns.forEach((col, i) => {
      const w = colWidths[i];
      const textX = col.align === 'right' ? x + w - 2 : x + 2;
      doc.text(col.label, textX, y + 5, {align: col.align || 'left'});
      x += w;
    });
    y += 7.5;
  };

  drawHeaderRow();

  if (options.rows.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text('No records available for this export.', margin + 2, y + 7);
  } else {
    options.rows.forEach((row, rowIdx) => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      const wrappedCells = options.columns.map((_, i) => {
        const val = row[i] ?? '';
        return doc.splitTextToSize(String(val), Math.max(8, colWidths[i] - 4)) as string[];
      });
      const maxLines = Math.max(1, ...wrappedCells.map((c) => c.length));
      const rowHeight = Math.max(6.8, maxLines * 3.8 + 3);

      if (y + rowHeight > pageHeight - 18) {
        doc.addPage();
        y = drawBrandHeader(doc, `${options.title} (continued)`, undefined, options.branding);
        drawHeaderRow();
      }

      if (rowIdx % 2 === 1) {
        doc.setFillColor(...ROW_ALT);
        doc.rect(margin, y, usableWidth, rowHeight, 'F');
      }
      doc.setDrawColor(...BORDER_LIGHT);
      doc.setLineWidth(0.2);
      doc.line(margin, y + rowHeight, margin + usableWidth, y + rowHeight);

      doc.setTextColor(...TEXT_DARK);
      let x = margin;
      options.columns.forEach((col, i) => {
        const w = colWidths[i];
        const lines = wrappedCells[i];
        const textX = col.align === 'right' ? x + w - 2 : x + 2;
        doc.text(lines, textX, y + 4.3, {align: col.align || 'left'});
        x += w;
      });
      y += rowHeight;
    });
  }

  applyPageFooters(doc, options.branding);
  doc.save(options.filename);
}

export function downloadStudentsPdf(students: Student[]): void {
  const activeCount = students.filter((s) => s.status === 'Active').length;
  const disabledCount = students.filter((s) => s.status === 'Disabled').length;
  exportTablePdf({
    title: 'Enrolled Learners Roster',
    subtitle: 'Complete list of enrolled learners, levels (including Grade 12 & GCE), paid subjects, and status.',
    filename: `kingsbridge-learners-${todayStamp()}.pdf`,
    orientation: 'landscape',
    summaryLines: [
      `Total learners: ${students.length}  |  Active: ${activeCount}  |  Disabled: ${disabledCount}`,
    ],
    columns: [
      {label: 'Learner Name', weight: 2.2},
      {label: 'Grade / Level', weight: 1.4},
      {label: 'Parent / Contact', weight: 2.1},
      {label: 'Paid Subjects', weight: 2.2},
      {label: 'Fee / Mo', weight: 1.0, align: 'right'},
      {label: 'Billing', weight: 1.1},
      {label: 'Expiry', weight: 1.2},
      {label: 'Status', weight: 0.9},
    ],
    rows: students.map((s) => [
      s.fullName,
      s.gradeLevel,
      `${s.parentName} (${s.parentEmail})`,
      getStudentPaidSubjects(s).join(', ') || 'None',
      formatCurrency(s.monthlyFeeDue),
      s.feeStatus,
      s.expiryDate || '—',
      s.status,
    ]),
  });
}

export function downloadTimetablePdf(sessions: ClassSession[], courses: Course[]): void {
  const dayOrder = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const sorted = [...sessions].sort((a, b) => {
    const aIdx = dayOrder.findIndex((d) => a.dateLabel.toLowerCase().includes(d));
    const bIdx = dayOrder.findIndex((d) => b.dateLabel.toLowerCase().includes(d));
    if (aIdx !== bIdx) {
      if (aIdx === -1) return 1;
      if (bIdx === -1) return -1;
      return aIdx - bIdx;
    }
    return a.startTime.localeCompare(b.startTime);
  });

  exportTablePdf({
    title: 'Class Timetable & Programs',
    subtitle:
      'All times are in Central Africa Time (CAT). Grade 12 and GCE candidates attend combined subject classes together.',
    filename: `kingsbridge-timetable-${todayStamp()}.pdf`,
    orientation: 'landscape',
    summaryLines: [
      `Scheduled classes: ${sessions.length}  |  Active programs: ${courses.length}`,
    ],
    columns: [
      {label: 'Day / Date', weight: 1.4},
      {label: 'Time (CAT)', weight: 1.3},
      {label: 'Subject', weight: 1.4},
      {label: 'Class Title', weight: 2.6},
      {label: 'Tutor', weight: 1.6},
      {label: 'Format', weight: 1.2},
      {label: 'Status', weight: 1.0},
    ],
    rows: sorted.map((sess) => [
      sess.dateLabel,
      `${sess.startTime}–${sess.endTime}`,
      sess.subject,
      sess.courseTitle,
      sess.tutorName,
      sess.mode,
      sess.status,
    ]),
  });
}

export function downloadAttendancePdf(records: AttendanceRecord[]): void {
  const presentCount = records.filter((r) => r.status === 'Present').length;
  const lateCount = records.filter((r) => r.status === 'Late').length;
  const absentCount = records.filter((r) => r.status === 'Absent').length;
  exportTablePdf({
    title: 'Attendance Register',
    subtitle: 'Logged classroom attendance across live online sessions and in-center roll calls.',
    filename: `kingsbridge-attendance-${todayStamp()}.pdf`,
    orientation: 'portrait',
    summaryLines: [
      `Total logs: ${records.length}  |  Present: ${presentCount}  |  Late: ${lateCount}  |  Absent: ${absentCount}`,
    ],
    columns: [
      {label: 'Date', weight: 1.2},
      {label: 'Learner', weight: 2.0},
      {label: 'Class', weight: 2.4},
      {label: 'Source', weight: 1.4},
      {label: 'Status', weight: 1.0},
    ],
    rows: records.map((r) => [r.dateLabel, r.studentName, r.courseTitle, r.joinedVia, r.status]),
  });
}

export function downloadGradesPdf(assessments: Assessment[]): void {
  const avgPct =
    assessments.length > 0
      ? Math.round(
          assessments.reduce(
            (sum, a) => sum + (a.maxScore > 0 ? (a.score / a.maxScore) * 100 : 0),
            0,
          ) / assessments.length,
        )
      : null;

  exportTablePdf({
    title: 'Assessments & ECZ Grades Summary',
    subtitle: 'Recorded mock exams, tests, and tutor remarks.',
    filename: `kingsbridge-grades-${todayStamp()}.pdf`,
    orientation: 'landscape',
    summaryLines: [
      `Assessments recorded: ${assessments.length}${avgPct !== null ? `  |  Average score: ${avgPct}%` : ''}`,
    ],
    columns: [
      {label: 'Learner', weight: 1.8},
      {label: 'Assessment', weight: 2.2},
      {label: 'Subject / Course', weight: 2.0},
      {label: 'Score', weight: 1.0, align: 'right'},
      {label: 'ECZ Grade', weight: 1.3},
      {label: 'Remarks', weight: 2.4},
    ],
    rows: assessments.map((a) => [
      a.studentName,
      a.title,
      a.courseTitle,
      `${a.score} / ${a.maxScore}`,
      a.gradeLabel,
      a.feedback || '—',
    ]),
  });
}

export function downloadInvoicesPdf(invoices: Invoice[]): void {
  const totalAmount = invoices.reduce((sum, inv) => sum + (Number(inv.amount) || 0), 0);
  const unpaidCount = invoices.filter((inv) => inv.status !== 'Paid').length;
  exportTablePdf({
    title: 'Tuition Invoices Statement',
    subtitle: 'Issued tuition invoices and payment statuses.',
    filename: `kingsbridge-invoices-${todayStamp()}.pdf`,
    orientation: 'portrait',
    summaryLines: [
      `Invoices: ${invoices.length}  |  Total billed: ${formatCurrency(totalAmount)}  |  Unpaid: ${unpaidCount}`,
    ],
    columns: [
      {label: 'Learner', weight: 2.0},
      {label: 'Period', weight: 1.8},
      {label: 'Due Date', weight: 1.2},
      {label: 'Amount', weight: 1.2, align: 'right'},
      {label: 'Status', weight: 1.0},
    ],
    rows: invoices.map((inv) => [
      inv.studentName,
      inv.periodLabel,
      inv.dueDate,
      formatCurrency(inv.amount),
      inv.status,
    ]),
  });
}

export function downloadReceiptsPdf(receipts: PaymentReceipt[]): void {
  const totalPaid = receipts
    .filter((r) => r.status === 'Verified')
    .reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  exportTablePdf({
    title: 'Mobile Money Payment Receipts',
    subtitle: 'MTN MoMo, Airtel Money, and Zamtel Kwacha tuition payment records.',
    filename: `kingsbridge-receipts-${todayStamp()}.pdf`,
    orientation: 'landscape',
    summaryLines: [
      `Receipts: ${receipts.length}  |  Verified total: ${formatCurrency(totalPaid)}`,
    ],
    columns: [
      {label: 'Receipt No.', weight: 1.6},
      {label: 'Learner', weight: 2.0},
      {label: 'Period', weight: 1.6},
      {label: 'Network', weight: 1.4},
      {label: 'Reference', weight: 1.6},
      {label: 'Amount', weight: 1.2, align: 'right'},
      {label: 'Status', weight: 1.0},
    ],
    rows: receipts.map((r) => [
      r.receiptNumber,
      r.studentName,
      r.periodLabel,
      r.network,
      r.reference,
      formatCurrency(r.amount),
      r.status,
    ]),
  });
}

function formatRankLabel(position: number | null | undefined, totalRanked: number | undefined): string {
  if (!position || !totalRanked) return 'Pending';
  const abs = Math.abs(Math.round(position));
  const mod100 = abs % 100;
  const suffix =
    mod100 >= 11 && mod100 <= 13
      ? 'th'
      : abs % 10 === 1
        ? 'st'
        : abs % 10 === 2
          ? 'nd'
          : abs % 10 === 3
            ? 'rd'
            : 'th';
  return `${abs}${suffix} of ${totalRanked}`;
}

export interface ReportCardRankInfo {
  position: number | null;
  totalRanked: number;
  termLabel?: string;
  filterLabel?: string;
  branding?: SchoolBranding;
}

function renderReportCardPage(
  doc: jsPDF,
  student: Student,
  studentGrades: Assessment[],
  attendance: AttendanceRecord[],
  rankInfo?: ReportCardRankInfo,
): void {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const usableWidth = pageWidth - margin * 2;

  const studentAtt = attendance.filter(
    (r) => r.studentId === student.id || r.studentName === student.fullName,
  );
  const presentCount = studentAtt.filter((r) => r.status === 'Present' || r.status === 'Late').length;
  const averagePct =
    studentGrades.length > 0
      ? Math.round(
          (studentGrades.reduce(
            (sum, g) => sum + (g.maxScore > 0 ? (g.score / g.maxScore) * 100 : 0),
            0,
          ) /
            studentGrades.length) *
            10,
        ) / 10
      : null;

  const termLabel = (rankInfo?.termLabel || '').trim();
  const branding = rankInfo?.branding;
  const subtitle = [
    termLabel,
    `Level: ${student.gradeLevel}`,
    !branding ? `Program: ${student.primaryCourse}` : '',
    rankInfo?.filterLabel || '',
  ]
    .filter(Boolean)
    .join('  ·  ');

  let y = drawBrandHeader(
    doc,
    `Official ${termLabel || 'Term'} Report Card — ${student.fullName}`,
    subtitle,
    branding,
  );

  const summaryLines = [
    `Learner: ${student.fullName}  |  Level: ${student.gradeLevel}${termLabel ? `  |  Term: ${termLabel}` : ''}`,
    branding
      ? `Average Score: ${averagePct !== null ? `${averagePct}%` : 'Pending'}  |  Class Position: ${formatRankLabel(rankInfo?.position, rankInfo?.totalRanked)}`
      : `Average Score: ${averagePct !== null ? `${averagePct}%` : 'Pending'}  |  Class Position: ${formatRankLabel(rankInfo?.position, rankInfo?.totalRanked)}  |  Attendance: ${student.attendanceRate}%${studentAtt.length > 0 ? ` (${presentCount}/${studentAtt.length})` : ''}`,
    `General Comment: ${student.notes || 'Consistent effort and participation encouraged ahead of examinations.'}`,
  ];

  doc.setFillColor(...ROW_ALT);
  doc.setDrawColor(...BORDER_LIGHT);
  const boxHeight = summaryLines.length * 5.2 + 5;
  doc.roundedRect(margin, y - 1, usableWidth, boxHeight, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_DARK);
  summaryLines.forEach((line, idx) => {
    const trimmed = doc.splitTextToSize(line, usableWidth - 6) as string[];
    doc.text(trimmed[0] || '', margin + 3, y + 4 + idx * 5.2);
  });
  y += boxHeight + 6;

  const columns: TableColumn[] = [
    {label: 'Assessment / Paper', weight: 2.5},
    {label: 'Score', weight: 1.0, align: 'right'},
    {label: '%', weight: 0.7, align: 'right'},
    {label: 'ECZ Grade', weight: 1.3},
    {label: 'Tutor Remarks', weight: 2.2},
  ];
  const totalWeight = columns.reduce((sum, c) => sum + c.weight, 0);
  const colWidths = columns.map((c) => (c.weight / totalWeight) * usableWidth);

  const drawHeaderRow = () => {
    doc.setFillColor(...HEADER_BG);
    doc.setDrawColor(...BORDER_LIGHT);
    doc.rect(margin, y, usableWidth, 7.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(...BRAND_GREEN);
    let x = margin;
    columns.forEach((col, i) => {
      const w = colWidths[i];
      const textX = col.align === 'right' ? x + w - 2 : x + 2;
      doc.text(col.label, textX, y + 5, {align: col.align || 'left'});
      x += w;
    });
    y += 7.5;
  };

  drawHeaderRow();

  if (studentGrades.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text('No graded assessments recorded yet for this learner.', margin + 2, y + 7);
    y += 14;
  } else {
    studentGrades.forEach((g, rowIdx) => {
      const pct = g.maxScore > 0 ? Math.round((g.score / g.maxScore) * 100) : 0;
      const row = [
        `${g.title}\n${g.courseTitle}`,
        `${g.score}/${g.maxScore}`,
        `${pct}%`,
        g.gradeLabel,
        g.feedback || 'Satisfactory progress.',
      ];
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      const wrappedCells = columns.map((_, i) =>
        doc.splitTextToSize(String(row[i] ?? ''), Math.max(8, colWidths[i] - 4)) as string[],
      );
      const maxLines = Math.max(1, ...wrappedCells.map((c) => c.length));
      const rowHeight = Math.max(7.2, maxLines * 3.8 + 3);

      if (y + rowHeight > pageHeight - 36) {
        doc.addPage();
        y = drawBrandHeader(doc, `Report Card — ${student.fullName} (continued)`, undefined, branding);
        drawHeaderRow();
      }

      if (rowIdx % 2 === 1) {
        doc.setFillColor(...ROW_ALT);
        doc.rect(margin, y, usableWidth, rowHeight, 'F');
      }
      doc.setDrawColor(...BORDER_LIGHT);
      doc.setLineWidth(0.2);
      doc.line(margin, y + rowHeight, margin + usableWidth, y + rowHeight);

      doc.setTextColor(...TEXT_DARK);
      let x = margin;
      columns.forEach((col, i) => {
        const w = colWidths[i];
        const textX = col.align === 'right' ? x + w - 2 : x + 2;
        doc.text(wrappedCells[i], textX, y + 4.3, {align: col.align || 'left'});
        x += w;
      });
      y += rowHeight;
    });
  }

  // Signature block anchored cleanly near the bottom of the card page.
  const sigY = Math.max(y + 16, pageHeight - 32);
  doc.setDrawColor(...TEXT_DARK);
  doc.setLineWidth(0.3);
  doc.line(margin, sigY, margin + 72, sigY);
  doc.line(pageWidth - margin - 72, sigY, pageWidth - margin, sigY);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(...TEXT_DARK);
  doc.text(branding?.headTeacher?.trim() || 'Mr. Lovewell Moonze', margin, sigY + 4.5);
  doc.text('Class Tutor / Examiner', pageWidth - margin - 72, sigY + 4.5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...TEXT_MUTED);
  const sigSub = branding
    ? [branding.location, branding.phone].filter(Boolean).join(' · ') || 'Head Teacher / Director'
    : `Director · ${CENTER_CONTACT.phoneDisplay} · Monze, Zambia`;
  doc.text(sigSub, margin, sigY + 8.5);
  doc.text('Date: ______________________', pageWidth - margin - 72, sigY + 8.5);
}

export function downloadReportCardPdf(
  student: Student,
  assessments: Assessment[],
  attendance: AttendanceRecord[],
  rankInfo?: ReportCardRankInfo,
): void {
  const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
  const studentGrades = assessments.filter(
    (a) => a.studentId === student.id || a.studentName === student.fullName,
  );
  renderReportCardPage(doc, student, studentGrades, attendance, rankInfo);
  applyPageFooters(doc, rankInfo?.branding);
  const filePrefix = slugifyFilename(rankInfo?.branding?.name || 'kingsbridge');
  doc.save(`${filePrefix}-report-${slugifyFilename(student.fullName)}-${todayStamp()}.pdf`);
}

export interface BulkReportCardItem {
  student: Student;
  grades: Assessment[];
  position: number | null;
  totalRanked: number;
}

export function downloadAllReportCardsPdf(
  items: BulkReportCardItem[],
  attendance: AttendanceRecord[],
  opts?: {termLabel?: string; filterLabel?: string; titleSuffix?: string; branding?: SchoolBranding},
): void {
  if (items.length === 0) return;
  const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
  items.forEach((item, index) => {
    if (index > 0) doc.addPage();
    renderReportCardPage(doc, item.student, item.grades, attendance, {
      position: item.position,
      totalRanked: item.totalRanked,
      termLabel: opts?.termLabel,
      filterLabel: opts?.filterLabel,
      branding: opts?.branding,
    });
  });
  applyPageFooters(doc, opts?.branding);
  const filePrefix = slugifyFilename(opts?.branding?.name || 'kingsbridge');
  const suffix = slugifyFilename(opts?.titleSuffix || 'all-learners');
  doc.save(`${filePrefix}-all-report-cards-${suffix}-${todayStamp()}.pdf`);
}

export function downloadClassRankingPdf(
  items: Array<{
    student: Student;
    grades: Assessment[];
    totalScore: number;
    totalMax: number;
    averagePct: number | null;
    eczGrade: string;
    position: number | null;
    totalRanked: number;
  }>,
  opts?: {filterLabel?: string; branding?: SchoolBranding},
): void {
  const rankedItems = items.filter((i) => i.averagePct !== null);
  const classAvg =
    rankedItems.length > 0
      ? Math.round(
          (rankedItems.reduce((sum, i) => sum + (i.averagePct || 0), 0) / rankedItems.length) * 10,
        ) / 10
      : null;
  const filePrefix = slugifyFilename(opts?.branding?.name || 'kingsbridge');

  exportTablePdf({
    title: 'Class Ranking & Merit List',
    subtitle: opts?.filterLabel || 'Ranked by average percentage across recorded assessments.',
    filename: `${filePrefix}-class-ranking-${slugifyFilename(opts?.filterLabel || 'all')}-${todayStamp()}.pdf`,
    orientation: 'portrait',
    branding: opts?.branding,
    summaryLines: [
      `Learners shown: ${items.length}  |  Ranked: ${rankedItems.length}${classAvg !== null ? `  |  Class Average: ${classAvg}%` : ''}`,
    ],
    columns: [
      {label: 'Pos.', weight: 0.7, align: 'right'},
      {label: 'Learner Name', weight: 2.3},
      {label: 'Grade / Level', weight: 1.2},
      {label: 'Tests', weight: 0.6, align: 'right'},
      {label: 'Avg %', weight: 0.9, align: 'right'},
      {label: 'ECZ Grade', weight: 1.4},
    ],
    rows: items.map((item) => [
      item.position !== null ? `${item.position}` : '—',
      item.student.fullName,
      item.student.gradeLevel,
      `${item.grades.length}`,
      item.averagePct !== null ? `${item.averagePct}%` : 'Pending',
      item.eczGrade,
    ]),
  });
}

export function downloadFeeReceiptPdf(receipt: PaymentReceipt): void {
  const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  let y = drawBrandHeader(
    doc,
    'Official Mobile Money Fee Receipt',
    `Receipt No.: ${receipt.receiptNumber}`,
  );

  const pairs: Array<[string, string]> = [
    ['Receipt Number', receipt.receiptNumber],
    ['Learner Name', receipt.studentName],
    ['Term / Period', receipt.periodLabel || 'Monthly Tuition'],
    ['Payment Network', receipt.network],
    ['Sender Phone', receipt.senderPhone],
    ['Transaction Reference', receipt.reference],
    ['Payment Status', receipt.status],
    ['Amount Paid', formatCurrency(receipt.amount)],
  ];

  pairs.forEach(([label, value], idx) => {
    const rowY = y + idx * 10;
    if (idx % 2 === 1) {
      doc.setFillColor(...ROW_ALT);
      doc.rect(margin, rowY - 5.5, pageWidth - margin * 2, 10, 'F');
    }
    doc.setDrawColor(...BORDER_LIGHT);
    doc.line(margin, rowY + 4.5, pageWidth - margin, rowY + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(label, margin + 3, rowY + 0.5);

    doc.setFont('helvetica', idx === pairs.length - 1 ? 'bold' : 'normal');
    doc.setFontSize(idx === pairs.length - 1 ? 12 : 10);
    doc.setTextColor(...(idx === pairs.length - 1 ? BRAND_GREEN : TEXT_DARK));
    doc.text(value, pageWidth - margin - 3, rowY + 0.5, {align: 'right'});
  });

  const noteY = y + pairs.length * 10 + 12;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(
    `Issued by KingsBridge Tuition Center, Monze (Director: Mr. Lovewell Moonze · ${CENTER_CONTACT.phoneDisplay}).`,
    margin,
    noteY,
  );
  doc.text("Thank you for investing in your learner's education.", margin, noteY + 5);

  applyPageFooters(doc);
  doc.save(`kingsbridge-receipt-${slugifyFilename(receipt.receiptNumber)}.pdf`);
}
