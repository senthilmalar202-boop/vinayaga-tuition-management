import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Bell,
  BookOpen,
  CalendarCheck,
  CreditCard,
  Download,
  Eye,
  GraduationCap,
  LayoutDashboard,
  User,
} from 'lucide-react';
import { DashboardShell, type NavTab } from '../components/DashboardShell.tsx';
import { ReceiptModal } from '../components/ReceiptModal.tsx';
import { apiRequest } from '../lib/api.ts';
import { downloadAcademicReportPdf, downloadReceiptPdf } from '../lib/pdf.ts';
import type { WorkspaceData } from './AdminDashboard.tsx';
import type { Receipt, UserAccount } from '../types.ts';

interface StudentDashboardProps {
  workspace: WorkspaceData;
  wsConnected: boolean;
  onRefresh: () => Promise<void>;
  onUserUpdated?: (user: UserAccount) => void;
  onLogout: () => void;
}

export function StudentDashboard({
  workspace,
  wsConnected,
  onRefresh,
  onLogout,
}: StudentDashboardProps) {
  const [activeTab, setActiveTab] = useState('overview');
  const [selectedReceipt, setSelectedReceipt] = useState<Receipt | null>(null);

  const student = workspace.students[0];

  const tabs: NavTab[] = [
    { id: 'overview', label: 'My Overview', icon: LayoutDashboard },
    { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
    { id: 'academics', label: 'Marks & Progress', icon: BookOpen },
    { id: 'fees', label: 'Fee Status & Receipts', icon: CreditCard },
    { id: 'profile', label: 'My Profile', icon: User },
  ];

  const myAtt = workspace.attendance;
  const totalDays = myAtt.length;
  const presentDays = myAtt.filter((a) => a.status === 'present').length;
  const absentDays = myAtt.filter((a) => a.status === 'absent').length;
  const lateDays = myAtt.filter((a) => a.status === 'late').length;
  const attPct = totalDays > 0 ? Math.round((presentDays / totalDays) * 100) : 100;

  const currentMonthLabel = new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' });
  const paidThisMonth = workspace.payments
    .filter((p) => p.feeMonth === currentMonthLabel && p.status === 'verified')
    .reduce((acc, p) => acc + p.amount, 0);
  const pendingFee = student ? Math.max(0, student.monthlyFee - paidThisMonth) : 0;

  const myMarks = workspace.marks;
  const overallAcademicPct = useMemo(() => {
    if (myMarks.length === 0) return 0;
    return Math.round(myMarks.reduce((acc, m) => acc + m.percentage, 0) / myMarks.length);
  }, [myMarks]);

  const subjectChartData = useMemo(
    () => myMarks.map((m) => ({ subject: m.subject, percentage: m.percentage, exam: m.examName })),
    [myMarks]
  );

  if (!student) {
    return (
      <DashboardShell
        user={workspace.user}
        tabs={tabs}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        notifications={workspace.notifications}
        onMarkRead={() => {}}
        onMarkAllRead={() => {}}
        onLogout={onLogout}
        wsConnected={wsConnected}
      >
        <div className="bg-white p-8 rounded-2xl border border-slate-200 text-center">
          <GraduationCap className="w-10 h-10 text-[#0F2347] mx-auto mb-3" />
          <h2 className="font-display text-xl font-bold text-[#0F2347]">
            Account Linked Pending Enrollment
          </h2>
          <p className="text-sm text-slate-600 mt-2">
            Your student profile has not been linked yet. Please contact DIVYABHARATHI MAHENDRAN ({workspace.settings.phone}).
          </p>
        </div>
      </DashboardShell>
    );
  }

  return (
    <DashboardShell
      user={workspace.user}
      tabs={tabs}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      notifications={workspace.notifications}
      onMarkRead={async (id) => {
        await apiRequest(`/api/notifications/${id}/read`, { method: 'POST' });
        await onRefresh();
      }}
      onMarkAllRead={async () => {
        await apiRequest('/api/notifications/read-all', { method: 'POST' });
        await onRefresh();
      }}
      onLogout={onLogout}
      wsConnected={wsConnected}
    >
      {/* Read-only Student Access Banner */}
      <div className="mb-5 px-4 py-2.5 rounded-xl bg-[#EFF6FF] border border-blue-200 text-xs text-[#0F2347] flex items-center gap-2">
        <Eye className="w-4 h-4 shrink-0 text-[#0F2347]" />
        <span>
          <strong>View-Only Student Portal:</strong> Academic records, attendance, and receipts are read-only. Contact DIVYABHARATHI MAHENDRAN ({workspace.settings.phone}) for fee payments or profile updates.
        </span>
      </div>

      {/* OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="bg-[#0F2347] text-white rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[#F5B700] font-semibold">
                Admission ID: {student.admissionId} · {student.standard}
              </p>
              <h2 className="font-display text-2xl font-bold mt-1">
                Welcome, {student.fullName}
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                Batch: {student.batchName} · Supervised by DIVYABHARATHI MAHENDRAN
              </p>
            </div>
            <span className="px-3.5 py-1.5 rounded-xl bg-white/10 border border-white/20 text-xs font-semibold text-[#F5B700]">
              View-Only Access
            </span>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-2xl border border-slate-200">
              <p className="text-xs text-slate-500">Attendance Rate</p>
              <p className="font-mono text-2xl font-bold text-[#0F2347] tabular-nums mt-1">{attPct}%</p>
              <p className="text-xs text-slate-600 mt-1">{presentDays} Present / {totalDays} Classes</p>
            </div>
            <div className="bg-[#EFF6FF] p-5 rounded-2xl border border-slate-200">
              <p className="text-xs text-slate-500">Overall Academic Score</p>
              <p className="font-mono text-2xl font-bold text-[#0F2347] tabular-nums mt-1">{overallAcademicPct}%</p>
              <p className="text-xs text-slate-600 mt-1">{myMarks.length} graded tests</p>
            </div>
            <div className="bg-[#FFF3E6] p-5 rounded-2xl border border-slate-200">
              <p className="text-xs text-slate-500">Monthly Tuition Fee</p>
              <p className="font-mono text-2xl font-bold text-[#0F2347] tabular-nums mt-1">
                ₹{student.monthlyFee.toLocaleString('en-IN')}
              </p>
              <p className="text-xs text-slate-600 mt-1">Paid: ₹{paidThisMonth.toLocaleString('en-IN')}</p>
            </div>
            <div className="bg-[#FDF2F8] p-5 rounded-2xl border border-slate-200">
              <p className="text-xs text-slate-500">Pending Balance</p>
              <p className={`font-mono text-2xl font-bold tabular-nums mt-1 ${pendingFee > 0 ? 'text-[#B45309]' : 'text-emerald-700'}`}>
                ₹{pendingFee.toLocaleString('en-IN')}
              </p>
              <p className="text-xs text-slate-600 mt-1">{pendingFee === 0 ? 'Cleared for month' : 'Payable at tuition office'}</p>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h3 className="font-display text-base font-bold text-[#0F2347] mb-3">
              My Enrolled Subjects ({student.standard})
            </h3>
            <div className="flex flex-wrap gap-2">
              {student.subjects.map((sub) => (
                <span
                  key={sub}
                  className="px-3.5 py-1.5 rounded-lg bg-[#EFF6FF] border border-slate-200 text-xs font-semibold text-[#0F2347]"
                >
                  {sub}
                </span>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-3">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#B45309]" />
                <h3 className="font-display text-base font-bold text-[#0F2347]">Important Announcements</h3>
              </div>
              {workspace.announcements.length === 0 ? (
                <p className="text-xs text-slate-500">No announcements right now.</p>
              ) : (
                workspace.announcements.map((a) => (
                  <div key={a.id} className="p-3.5 rounded-xl bg-[#FAF7F0] border border-slate-200">
                    <p className="text-sm font-bold text-[#0F2347]">{a.title}</p>
                    <p className="text-xs text-slate-600 mt-1">{a.message}</p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      By {a.createdBy} · {new Date(a.createdAt).toLocaleDateString('en-IN')}
                    </p>
                  </div>
                ))
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-6">
              <h3 className="font-display text-base font-bold text-[#0F2347] mb-3">Subject Score Snapshot</h3>
              <div className="h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={subjectChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="subject" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="percentage" fill="#0F2347" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ATTENDANCE */}
      {activeTab === 'attendance' && (
        <div className="space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
            {[
              ['Total Classes', totalDays],
              ['Present Days', presentDays],
              ['Absent Days', absentDays],
              ['Late Days', lateDays],
              ['Attendance %', `${attPct}%`],
            ].map(([label, val]) => (
              <div key={String(label)} className="bg-white p-4 rounded-xl border border-slate-200">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="font-mono text-xl font-bold text-[#0F2347] tabular-nums mt-1">{val}</p>
              </div>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[#FAF7F0] border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Status</th>
                  <th className="px-4 py-3 text-left">Remarks</th>
                  <th className="px-4 py-3 text-left">Marked By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {myAtt.map((a) => (
                  <tr key={a.id}>
                    <td className="px-4 py-3 font-mono text-xs">{a.date}</td>
                    <td className="px-4 py-3 text-xs font-bold uppercase">{a.status}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{a.remarks || '-'}</td>
                    <td className="px-4 py-3 text-xs text-slate-500">{a.markedBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ACADEMICS */}
      {activeTab === 'academics' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="font-display text-lg font-bold text-[#0F2347]">Examination Progress Trend</h3>
              <button
                type="button"
                onClick={() => void downloadAcademicReportPdf(student.fullName, myMarks)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F2347] text-white text-xs font-semibold rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Progress PDF</span>
              </button>
            </div>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={subjectChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="subject" tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="percentage" stroke="#D99B00" strokeWidth={3} dot={{ r: 5, fill: '#0F2347' }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[#FAF7F0] border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Subject & Exam</th>
                  <th className="px-4 py-3 text-right">Marks</th>
                  <th className="px-4 py-3 text-right">Grade</th>
                  <th className="px-4 py-3 text-left">Teacher Feedback</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {myMarks.map((m) => (
                  <tr key={m.id}>
                    <td className="px-4 py-3 font-mono text-xs">{m.examDate}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#0F2347]">{m.subject}</p>
                      <p className="text-xs text-slate-500">{m.examName}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">
                      {m.marksObtained}/{m.maxMarks} ({m.percentage}%)
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-[#B45309]">{m.grade}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{m.remarks || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW-ONLY FEE STATUS & RECEIPTS */}
      {activeTab === 'fees' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs text-slate-500">Current Month ({currentMonthLabel})</p>
              <h3 className="font-display text-xl font-bold text-[#0F2347] mt-0.5">
                Pending Balance: ₹{pendingFee.toLocaleString('en-IN')}
              </h3>
              <p className="text-xs text-slate-600 mt-1">
                Monthly Fee: ₹{student.monthlyFee.toLocaleString('en-IN')} · Paid: ₹{paidThisMonth.toLocaleString('en-IN')}
              </p>
            </div>
            <span className="px-4 py-2 bg-[#FFF3E6] border border-[#F5B700]/60 text-[#B45309] text-xs font-semibold rounded-xl">
              Contact tuition office ({workspace.settings.phone}) for fee payments
            </span>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[#FAF7F0] border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="px-4 py-3 text-left">Receipt No</th>
                  <th className="px-4 py-3 text-left">Date</th>
                  <th className="px-4 py-3 text-left">Method</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {workspace.receipts.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono text-xs font-bold text-[#0F2347]">{r.receiptNumber}</td>
                    <td className="px-4 py-3 text-xs">{new Date(r.paidAt).toLocaleString('en-IN')}</td>
                    <td className="px-4 py-3 text-xs">{r.method}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700">
                      ₹{r.amountPaid.toLocaleString('en-IN')}
                    </td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => setSelectedReceipt(r)}
                        className="text-xs font-semibold text-[#0F2347] hover:underline"
                      >
                        View
                      </button>
                      <button
                        type="button"
                        onClick={() => void downloadReceiptPdf(r, workspace.settings.phone)}
                        className="text-xs font-semibold text-[#B45309] hover:underline"
                      >
                        PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW-ONLY PROFILE */}
      {activeTab === 'profile' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-bold text-[#0F2347]">
              Student Personal Record (View-Only)
            </h3>
            <span className="text-xs font-semibold px-3 py-1 rounded-lg bg-[#EFF6FF] text-[#0F2347]">
              Read-Only Access
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm bg-[#FAF7F0] p-5 rounded-xl border border-slate-200">
            <p><strong>Full Name:</strong> {student.fullName}</p>
            <p><strong>Admission ID:</strong> <span className="font-mono">{student.admissionId}</span></p>
            <p><strong>Date of Birth:</strong> {student.dob} (Age: {student.age})</p>
            <p><strong>Standard:</strong> {student.standard}</p>
            <p><strong>School Name:</strong> {student.schoolName}</p>
            <p><strong>Batch:</strong> {student.batchName}</p>
            <p><strong>Parent / Guardian:</strong> {student.parentName} ({student.parentPhone})</p>
            <p><strong>Mail ID:</strong> {student.email || '-'}</p>
            <p className="sm:col-span-2"><strong>Residential Address:</strong> {student.address}</p>
          </div>
          <p className="text-xs text-slate-500">
            Student portal accounts are view-only. Please contact DIVYABHARATHI MAHENDRAN ({workspace.settings.phone}) if any profile update is needed.
          </p>
        </div>
      )}

      {selectedReceipt && (
        <ReceiptModal
          receipt={selectedReceipt}
          centerPhone={workspace.settings.phone}
          onClose={() => setSelectedReceipt(null)}
        />
      )}
    </DashboardShell>
  );
}
