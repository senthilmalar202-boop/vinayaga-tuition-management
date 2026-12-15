import { jsPDF } from 'jspdf';
import type { AttendanceRecord, MarkRecord, Receipt, Student } from '../types.ts';

export const VINAYAGAR_LOGO_PATH = '/src/assets/images/vinayagar_logo_custom.png';

async function loadImageAsDataUrl(src: string): Promise<string | null> {
  try {
    const resp = await fetch(src);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(String(reader.result));
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

export async function downloadReceiptPdf(receipt: Receipt, centerPhone = '95971 68863') {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const logoData = await loadImageAsDataUrl(VINAYAGAR_LOGO_PATH);

  // Subtle golden border frame
  doc.setDrawColor(15, 35, 71);
  doc.setLineWidth(2);
  doc.rect(28, 28, pageW - 56, 780);
  doc.setDrawColor(217, 155, 0);
  doc.setLineWidth(0.75);
  doc.rect(34, 34, pageW - 68, 768);

  // Subtle watermark in center
  if (logoData) {
    doc.saveGraphicsState();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    doc.setGState(new (doc as any).GState({ opacity: 0.08 }));
    doc.addImage(logoData, 'PNG', pageW / 2 - 110, 310, 220, 220);
    doc.restoreGraphicsState();
  }

  // Header
  if (logoData) {
    doc.addImage(logoData, 'PNG', 52, 50, 64, 64);
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(15, 35, 71);
  doc.text('VINAYAGA TUITION', 130, 74);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(180, 120, 0);
  doc.text('Learn • Grow • Excel', 130, 90);

  doc.setTextColor(71, 85, 105);
  doc.text(`Managed & Supervised by DIVYABHARATHI MAHENDRAN | Ph: ${centerPhone}`, 130, 106);

  doc.setFillColor(15, 35, 71);
  doc.rect(48, 130, pageW - 96, 30, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(255, 255, 255);
  doc.text(receipt.isDemo ? 'OFFICIAL FEE RECEIPT (DEMO / SAMPLE)' : 'OFFICIAL TUITION FEE RECEIPT', 62, 149);
  doc.text(`No: ${receipt.receiptNumber}`, pageW - 62, 149, { align: 'right' });

  // Details grid
  let y = 195;
  const rows: Array<[string, string]> = [
    ['Student Full Name', receipt.studentName],
    ['Student Admission ID', receipt.admissionId],
    ['Standard / Class', receipt.standard],
    ['Parent / Guardian Name', receipt.parentName],
    ['Fee Month', receipt.feeMonth],
    ['Payment Date & Time', new Date(receipt.paidAt).toLocaleString('en-IN')],
    ['Payment Method', receipt.method],
    ['Transaction ID', receipt.transactionId],
    ['Payment Status', receipt.status],
  ];

  doc.setFontSize(11);
  for (const [label, val] of rows) {
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);
    doc.text(label, 62, y);
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 35, 71);
    doc.text(String(val), 250, y);
    doc.setDrawColor(226, 232, 240);
    doc.line(62, y + 8, pageW - 62, y + 8);
    y += 28;
  }

  // Fee summary box
  y += 14;
  doc.setFillColor(250, 247, 240);
  doc.setDrawColor(217, 155, 0);
  doc.roundedRect(62, y, pageW - 124, receipt.gstAmount ? 120 : 98, 6, 6, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 35, 71);
  doc.text('Total Tuition Fee:', 82, y + 26);
  doc.text(`INR ${receipt.totalFee.toLocaleString('en-IN')}`, pageW - 82, y + 26, { align: 'right' });

  doc.setTextColor(21, 128, 61);
  doc.text('Amount Paid:', 82, y + 50);
  doc.text(`INR ${receipt.amountPaid.toLocaleString('en-IN')}`, pageW - 82, y + 50, { align: 'right' });

  doc.setTextColor(receipt.remainingBalance > 0 ? 180 : 15, receipt.remainingBalance > 0 ? 83 : 35, 9);
  doc.text('Remaining Balance:', 82, y + 74);
  doc.text(`INR ${receipt.remainingBalance.toLocaleString('en-IN')}`, pageW - 82, y + 74, { align: 'right' });

  if (receipt.gstAmount) {
    doc.setTextColor(71, 85, 105);
    doc.text('Configured GST:', 82, y + 98);
    doc.text(`INR ${receipt.gstAmount.toLocaleString('en-IN')}`, pageW - 82, y + 98, { align: 'right' });
  }

  // Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('This is a computer-generated official receipt from VINAYAGA TUITION.', 62, 745);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(15, 35, 71);
  doc.text('Authorized Signatory: DIVYABHARATHI MAHENDRAN', pageW - 62, 745, { align: 'right' });

  doc.save(`${receipt.receiptNumber}.pdf`);
}

export async function downloadAttendanceReportPdf(
  title: string,
  records: AttendanceRecord[]
) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const logoData = await loadImageAsDataUrl(VINAYAGAR_LOGO_PATH);
  if (logoData) doc.addImage(logoData, 'PNG', 40, 32, 42, 42);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 35, 71);
  doc.text('VINAYAGA TUITION — Attendance Report', 94, 52);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`${title} | Managed by DIVYABHARATHI MAHENDRAN`, 94, 68);

  let y = 104;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Date', 40, y);
  doc.text('Admission ID', 115, y);
  doc.text('Student Name', 205, y);
  doc.text('Standard', 345, y);
  doc.text('Status', 430, y);
  doc.text('Remarks', 490, y);
  doc.line(40, y + 5, 555, y + 5);
  y += 20;

  doc.setFont('helvetica', 'normal');
  for (const r of records.slice(0, 38)) {
    if (y > 780) {
      doc.addPage();
      y = 50;
    }
    doc.text(r.date, 40, y);
    doc.text(r.admissionId, 115, y);
    doc.text(r.studentName.slice(0, 24), 205, y);
    doc.text(r.standard, 345, y);
    doc.text(r.status.toUpperCase(), 430, y);
    doc.text((r.remarks || '-').slice(0, 16), 490, y);
    y += 18;
  }
  doc.save(`vinayaga-attendance-report.pdf`);
}

export async function downloadAcademicReportPdf(
  studentName: string,
  marks: MarkRecord[]
) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const logoData = await loadImageAsDataUrl(VINAYAGAR_LOGO_PATH);
  if (logoData) doc.addImage(logoData, 'PNG', 40, 32, 42, 42);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 35, 71);
  doc.text('VINAYAGA TUITION — Academic Progress Report', 94, 52);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`${studentName} | Supervised by DIVYABHARATHI MAHENDRAN`, 94, 68);

  let y = 106;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Date', 40, y);
  doc.text('Subject', 110, y);
  doc.text('Examination', 200, y);
  doc.text('Score', 385, y);
  doc.text('Grade', 445, y);
  doc.text('Remarks', 490, y);
  doc.line(40, y + 5, 555, y + 5);
  y += 20;

  doc.setFont('helvetica', 'normal');
  for (const m of marks.slice(0, 35)) {
    if (y > 780) {
      doc.addPage();
      y = 50;
    }
    doc.text(m.examDate, 40, y);
    doc.text(m.subject.slice(0, 16), 110, y);
    doc.text(m.examName.slice(0, 32), 200, y);
    doc.text(`${m.marksObtained}/${m.maxMarks} (${m.percentage}%)`, 385, y);
    doc.text(m.grade, 445, y);
    doc.text((m.remarks || '-').slice(0, 16), 490, y);
    y += 18;
  }
  doc.save(`vinayaga-academic-report.pdf`);
}

export function exportCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const escape = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadStudentSummaryReportPdf(students: Student[]) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const logoData = await loadImageAsDataUrl(VINAYAGAR_LOGO_PATH);
  if (logoData) doc.addImage(logoData, 'PNG', 40, 32, 42, 42);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 35, 71);
  doc.text('VINAYAGA TUITION — Student Directory Report', 94, 52);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Total Students: ${students.length} | Administrator: DIVYABHARATHI MAHENDRAN`, 94, 68);

  let y = 104;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Adm ID', 40, y);
  doc.text('Student Name', 115, y);
  doc.text('Standard', 240, y);
  doc.text('Parent', 315, y);
  doc.text('Phone', 415, y);
  doc.text('Fee', 495, y);
  doc.text('Status', 535, y);
  doc.line(40, y + 5, 565, y + 5);
  y += 20;

  doc.setFont('helvetica', 'normal');
  for (const s of students.slice(0, 38)) {
    if (y > 780) {
      doc.addPage();
      y = 50;
    }
    doc.text(s.admissionId, 40, y);
    doc.text(s.fullName.slice(0, 22), 115, y);
    doc.text(s.standard, 240, y);
    doc.text(s.parentName.slice(0, 18), 315, y);
    doc.text(s.parentPhone, 415, y);
    doc.text(`INR ${s.monthlyFee}`, 495, y);
    doc.text(s.accountStatus, 535, y);
    y += 18;
  }
  doc.save('vinayaga-students-report.pdf');
}
