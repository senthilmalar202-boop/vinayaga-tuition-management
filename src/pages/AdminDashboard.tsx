import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { collection, doc, getDoc, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import {
  BarChart,
  Bar,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  BarChart3,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Download,
  FileText,
  KeyRound,
  LayoutDashboard,
  Megaphone,
  Plus,
  Printer,
  Search,
  Settings,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { DashboardShell, type NavTab } from '../components/DashboardShell.tsx';
import { OnlinePaymentModal } from '../components/OnlinePaymentModal.tsx';
import { ReceiptModal } from '../components/ReceiptModal.tsx';
import { apiRequest } from '../lib/api.ts';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import {
  downloadAcademicReportPdf,
  downloadAttendanceReportPdf,
  downloadReceiptPdf,
  downloadStudentSummaryReportPdf,
  exportCsv,
} from '../lib/pdf.ts';
import type {
  Announcement,
  AttendanceRecord,
  AttendanceStatus,
  Batch,
  CenterSettings,
  ClassConfig,
  ContactInquiry,
  Exam,
  MarkRecord,
  NotificationItem,
  PaymentMethod,
  PaymentTransaction,
  Receipt,
  Student,
  UserAccount,
  UserRole,
} from '../types.ts';

export interface WorkspaceData {
  user: UserAccount;
  settings: CenterSettings;
  students: Student[];
  classes: ClassConfig[];
  batches: Batch[];
  attendance: AttendanceRecord[];
  exams: Exam[];
  marks: MarkRecord[];
  payments: PaymentTransaction[];
  receipts: Receipt[];
  notifications: NotificationItem[];
  announcements: Announcement[];
  inquiries: ContactInquiry[];
  portalUsers: UserAccount[];
}

interface AdminDashboardProps {
  workspace: WorkspaceData;
  wsConnected: boolean;
  onRefresh: () => Promise<void>;
  onLogout: () => void;
}

const CHART_COLORS = ['#0F2347', '#D99B00', '#2563EB', '#15803D', '#B45309'];

export function AdminDashboard({
  workspace,
  wsConnected,
  onRefresh,
  onLogout,
}: AdminDashboardProps) {
  const isFullAdmin = workspace.user.role === 'admin';
  const [activeTab, setActiveTab] = useState('overview');
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [selectedReceipt, setSelectedReceipt] = useState<Receipt | null>(null);

  // Student filters & modals
  const [studentSearch, setStudentSearch] = useState('');
  const [stdFilter, setStdFilter] = useState('all');
  const [batchFilter, setBatchFilter] = useState('all');
  const [viewingStudent, setViewingStudent] = useState<Student | null>(null);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [showAddStudent, setShowAddStudent] = useState(false);

  const [newStudentForm, setNewStudentForm] = useState({
    fullName: '',
    dob: '2011-05-10',
    gender: 'Female',
    standard: 'Standard 10',
    schoolName: '',
    parentName: '',
    parentPhone: '',
    studentPhone: '',
    email: '',
    address: '',
    monthlyFee: 2800,
    batchId: workspace.batches[0]?.id || '',
    studentPortalPassword: '',
  });

  // Class & Subject Editing
  const [editingClassId, setEditingClassId] = useState<string | null>(null);
  const [classSubjectsInput, setClassSubjectsInput] = useState('');
  const [classFeeInput, setClassFeeInput] = useState<number>(2000);
  const [batchForm, setBatchForm] = useState({
    name: '',
    standard: 'Standard 10',
    timing: '5:00 PM - 7:00 PM',
    teacherName: 'DIVYABHARATHI MAHENDRAN',
    capacity: 25,
  });

  // Attendance State
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attStd, setAttStd] = useState('all');
  const [attBatch, setAttBatch] = useState('all');
  const [attDraft, setAttDraft] = useState<Record<string, { status: AttendanceStatus; remarks: string }>>({});
  const [attReportRange, setAttReportRange] = useState<'daily' | 'weekly' | 'monthly'>('monthly');

  // Exams & Marks
  const [examForm, setExamForm] = useState({
    name: '',
    standard: 'Standard 10',
    subject: 'Mathematics',
    examDate: new Date().toISOString().slice(0, 10),
    maxMarks: 100,
    passMarks: 35,
  });
  const [selectedExamId, setSelectedExamId] = useState(workspace.exams[0]?.id || '');
  const [markEntry, setMarkEntry] = useState({
    studentId: '',
    marksObtained: 85,
    remarks: '',
  });

  // Announcements
  const [annForm, setAnnForm] = useState({
    title: '',
    message: '',
    targetScope: 'all' as Announcement['targetScope'],
    targetStandard: 'Standard 10',
    targetStudentId: '',
    sendWhatsApp: false,
  });

  // Fee Collection (Admin Manual Receipt & Online Checkout)
  const [manualFeeForm, setManualFeeForm] = useState({
    studentId: '',
    amount: 2000,
    method: 'UPI' as PaymentMethod,
    feeMonth: new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' }),
    transactionRef: '',
  });
  const [onlinePayTarget, setOnlinePayTarget] = useState<{
    student: Student;
    pendingBalance: number;
  } | null>(null);

  // Portal Accounts
  const [acctForm, setAcctForm] = useState({
    email: '',
    password: '',
    role: 'student' as UserRole,
    displayName: '',
    studentId: '',
  });
  const [confirmRemoveUid, setConfirmRemoveUid] = useState<string | null>(null);

  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [firestoreInquiries, setFirestoreInquiries] = useState<ContactInquiry[]>([]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setFirebaseUser(u);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!isFullAdmin || !firebaseUser?.uid) {
      setFirestoreInquiries([]);
      return;
    }

    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    async function subscribeIfAuthorized() {
      if (!firebaseUser?.uid) return;
      let canQueryInquiries = Boolean(firebaseUser.emailVerified);
      if (!canQueryInquiries) {
        try {
          const adminMarker = await getDoc(doc(db, 'admins', firebaseUser.uid));
          canQueryInquiries = adminMarker.exists();
        } catch {
          canQueryInquiries = false;
        }
      }
      if (cancelled || !canQueryInquiries) {
        if (!cancelled) setFirestoreInquiries([]);
        return;
      }

      const q = query(
        collection(db, 'admissionInquiries'),
        orderBy('createdAt', 'desc'),
        limit(50)
      );
      unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const rows: ContactInquiry[] = snapshot.docs.map((docSnap) => {
            const d = docSnap.data() as {
              name?: unknown;
              phone?: unknown;
              email?: unknown;
              studentStandard?: unknown;
              message?: unknown;
              createdAt?: { toDate?: () => Date };
            };
            return {
              id: docSnap.id,
              name: String(d.name || ''),
              phone: String(d.phone || ''),
              email: d.email ? String(d.email) : undefined,
              studentStandard: d.studentStandard ? String(d.studentStandard) : undefined,
              message: String(d.message || ''),
              createdAt:
                typeof d.createdAt?.toDate === 'function'
                  ? d.createdAt.toDate().toISOString()
                  : new Date().toISOString(),
            };
          });
          setFirestoreInquiries(rows);
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'admissionInquiries');
        }
      );
    }

    void subscribeIfAuthorized();

    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  }, [isFullAdmin, firebaseUser?.uid, firebaseUser?.emailVerified]);

  const combinedInquiries = useMemo(() => {
    const seen = new Set<string>();
    const merged: ContactInquiry[] = [];
    for (const item of [...firestoreInquiries, ...workspace.inquiries]) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        merged.push(item);
      }
    }
    return merged;
  }, [firestoreInquiries, workspace.inquiries]);

  // Settings
  const [settingsForm, setSettingsForm] = useState({
    phone: workspace.settings.phone,
    whatsappNumber: workspace.settings.whatsappNumber,
    officialEmail: workspace.settings.officialEmail || 'darsin.2501028@srec.ac.in',
    website: workspace.settings.website || 'www.vinayagatuition.com',
    address: workspace.settings.address,
    dueDayOfMonth: workspace.settings.dueDayOfMonth,
    gstEnabled: workspace.settings.gstEnabled,
    gstRate: workspace.settings.gstRate,
  });

  const pendingAdmissions = workspace.students.filter((s) => s.accountStatus === 'pending');

  const tabs: NavTab[] = useMemo(() => {
    const base: NavTab[] = [
      { id: 'overview', label: 'Overview', icon: LayoutDashboard },
      { id: 'students', label: 'Students', icon: Users },
    ];
    if (isFullAdmin) {
      base.push({
        id: 'admissions',
        label: 'Admissions',
        icon: UserPlus,
        badge: pendingAdmissions.length,
      });
    }
    base.push(
      { id: 'classes', label: 'Classes & Subjects', icon: BookOpen },
      { id: 'attendance', label: 'Attendance', icon: CalendarCheck },
      { id: 'academics', label: 'Exams & Marks', icon: ClipboardList }
    );
    if (isFullAdmin) {
      base.push(
        { id: 'fees', label: 'Fees & Receipts', icon: CreditCard },
        { id: 'analytics', label: 'Business Analytics', icon: BarChart3 }
      );
    }
    base.push({ id: 'announcements', label: 'Announcements & Inbox', icon: Megaphone });
    if (isFullAdmin) {
      base.push(
        { id: 'accounts', label: 'Portal Accounts', icon: KeyRound },
        { id: 'settings', label: 'Settings', icon: Settings }
      );
    }
    return base;
  }, [isFullAdmin, pendingAdmissions.length]);

  // Derived Analytics Metrics
  const todayStr = new Date().toISOString().slice(0, 10);
  const currentMonthPrefix = todayStr.slice(0, 7);
  const activeStudents = workspace.students.filter((s) => s.accountStatus === 'active');
  const todayAttendance = workspace.attendance.filter((a) => a.date === todayStr);
  const todayPresent = todayAttendance.filter((a) => a.status === 'present').length;
  const todayAbsent = todayAttendance.filter((a) => a.status === 'absent').length;

  const monthlyAttendance = workspace.attendance.filter((a) => a.date.startsWith(currentMonthPrefix));
  const monthlyPresent = monthlyAttendance.filter((a) => a.status === 'present').length;
  const monthlyAttPct =
    monthlyAttendance.length > 0 ? Math.round((monthlyPresent / monthlyAttendance.length) * 100) : 0;

  const currentMonthLabel = new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' });
  const totalCollected = workspace.payments
    .filter((p) => p.status === 'verified')
    .reduce((acc, p) => acc + p.amount, 0);

  const studentFeeLedger = useMemo(() => {
    return activeStudents.map((st) => {
      const paidThisMonth = workspace.payments
        .filter((p) => p.studentId === st.id && p.feeMonth === currentMonthLabel && p.status === 'verified')
        .reduce((acc, p) => acc + p.amount, 0);
      const pending = Math.max(0, st.monthlyFee - paidThisMonth);
      return { student: st, paidThisMonth, pending };
    });
  }, [activeStudents, workspace.payments, currentMonthLabel]);

  const totalPendingFees = studentFeeLedger.reduce((acc, item) => acc + item.pending, 0);

  const classDistributionChart = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of activeStudents) {
      map.set(s.standard, (map.get(s.standard) || 0) + 1);
    }
    return Array.from(map.entries()).map(([standard, count]) => ({ standard, count }));
  }, [activeStudents]);

  const subjectAvgChart = useMemo(() => {
    const map = new Map<string, { sum: number; count: number }>();
    for (const m of workspace.marks) {
      const cur = map.get(m.subject) || { sum: 0, count: 0 };
      cur.sum += m.percentage;
      cur.count += 1;
      map.set(m.subject, cur);
    }
    return Array.from(map.entries()).map(([subject, v]) => ({
      subject,
      average: Math.round(v.sum / v.count),
    }));
  }, [workspace.marks]);

  const filteredStudents = workspace.students.filter((s) => {
    const q = studentSearch.trim().toLowerCase();
    const matchSearch =
      !q ||
      s.fullName.toLowerCase().includes(q) ||
      s.admissionId.toLowerCase().includes(q) ||
      s.parentName.toLowerCase().includes(q);
    const matchStd = stdFilter === 'all' || s.standard === stdFilter;
    const matchBatch = batchFilter === 'all' || s.batchId === batchFilter;
    return matchSearch && matchStd && matchBatch;
  });

  async function notifyAction(fn: () => Promise<void>, successText: string) {
    setBanner(null);
    try {
      await fn();
      await onRefresh();
      setBanner({ ok: true, text: successText });
    } catch (err: unknown) {
      setBanner({ ok: false, text: err instanceof Error ? err.message : 'Operation failed.' });
    }
  }

  async function handleMarkRead(id: string) {
    await apiRequest(`/api/notifications/${id}/read`, { method: 'POST' });
    await onRefresh();
  }

  async function handleMarkAllRead() {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    await onRefresh();
  }

  async function handleAddStudent(e: FormEvent) {
    e.preventDefault();
    await notifyAction(async () => {
      await apiRequest('/api/students', {
        method: 'POST',
        body: JSON.stringify(newStudentForm),
      });
      setShowAddStudent(false);
      setNewStudentForm({
        ...newStudentForm,
        fullName: '',
        schoolName: '',
        parentName: '',
        parentPhone: '',
        studentPhone: '',
        email: '',
        address: '',
        studentPortalPassword: '',
      });
    }, 'Student enrolled and saved to database.');
  }

  async function handleSaveStudentEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingStudent) return;
    await notifyAction(async () => {
      await apiRequest(`/api/students/${editingStudent.id}`, {
        method: 'PUT',
        body: JSON.stringify(editingStudent),
      });
      setEditingStudent(null);
    }, 'Student record updated.');
  }

  const attendanceStudents = activeStudents.filter(
    (s) => (attStd === 'all' || s.standard === attStd) && (attBatch === 'all' || s.batchId === attBatch)
  );

  function getEffectiveAtt(studentId: string): { status: AttendanceStatus; remarks: string } {
    if (attDraft[studentId]) return attDraft[studentId];
    const existing = workspace.attendance.find((a) => a.studentId === studentId && a.date === attDate);
    return {
      status: existing?.status || 'present',
      remarks: existing?.remarks || '',
    };
  }

  async function handleSaveAttendance() {
    const entries = attendanceStudents.map((s) => {
      const val = getEffectiveAtt(s.id);
      return { studentId: s.id, status: val.status, remarks: val.remarks };
    });
    if (entries.length === 0) return;
    await notifyAction(async () => {
      await apiRequest('/api/attendance/bulk', {
        method: 'POST',
        body: JSON.stringify({ date: attDate, entries }),
      });
      setAttDraft({});
    }, `Attendance saved for ${entries.length} students on ${attDate}.`);
  }

  function handleMarkAllPresent() {
    const next: Record<string, { status: AttendanceStatus; remarks: string }> = {};
    for (const s of attendanceStudents) {
      next[s.id] = { status: 'present', remarks: getEffectiveAtt(s.id).remarks };
    }
    setAttDraft((prev) => ({ ...prev, ...next }));
  }

  const filteredAttendanceReport = useMemo(() => {
    const now = Date.now();
    return workspace.attendance.filter((a) => {
      if (attStd !== 'all' && a.standard !== attStd) return false;
      if (attReportRange === 'daily') return a.date === attDate;
      if (attReportRange === 'weekly') {
        const diff = (now - new Date(a.date).getTime()) / 86400000;
        return diff <= 7 && diff >= -1;
      }
      return a.date.startsWith(attDate.slice(0, 7));
    });
  }, [workspace.attendance, attStd, attReportRange, attDate]);

  return (
    <DashboardShell
      user={workspace.user}
      tabs={tabs}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      notifications={workspace.notifications}
      onMarkRead={(id) => void handleMarkRead(id)}
      onMarkAllRead={() => void handleMarkAllRead()}
      onLogout={onLogout}
      wsConnected={wsConnected}
    >
      {banner && (
        <div
          className={`mb-5 p-3.5 rounded-xl text-sm border flex items-center justify-between gap-4 no-print ${
            banner.ok
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {/* 1. OVERVIEW */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="bg-[#0F2347] text-white rounded-2xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs text-[#F5B700] font-semibold">
                VINAYAGA TUITION · {workspace.settings.tagline}
              </p>
              <h2 className="font-display text-2xl font-bold mt-1">
                Welcome, {workspace.user.displayName}
              </h2>
              <p className="text-xs text-slate-300 mt-1">
                Managed & Supervised by DIVYABHARATHI MAHENDRAN · Official Contact: {workspace.settings.phone}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('attendance')}
                className="px-4 py-2 bg-[#F5B700] text-[#0F2347] text-xs font-bold rounded-lg hover:bg-[#e5ab00]"
              >
                Mark Today’s Attendance
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('academics')}
                className="px-4 py-2 bg-white/15 text-white text-xs font-semibold rounded-lg hover:bg-white/25"
              >
                Update Exam Marks
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              { label: 'Total / Active Students', val: `${workspace.students.length} / ${activeStudents.length}`, sub: `${pendingAdmissions.length} pending admission`, bg: 'bg-white' },
              { label: "Today's Attendance", val: `${todayPresent} Present`, sub: `${todayAbsent} Absent · ${monthlyAttPct}% Monthly`, bg: 'bg-[#EFF6FF]' },
              { label: 'Total Fees Collected', val: isFullAdmin ? `₹${totalCollected.toLocaleString('en-IN')}` : 'Restricted', sub: `${workspace.payments.length} verified transactions`, bg: 'bg-[#FFF3E6]' },
              { label: 'Pending Fees', val: isFullAdmin ? `₹${totalPendingFees.toLocaleString('en-IN')}` : 'Restricted', sub: `Due day: ${workspace.settings.dueDayOfMonth}th monthly`, bg: 'bg-[#FDF2F8]' },
            ].map((kpi) => (
              <div key={kpi.label} className={`${kpi.bg} p-5 rounded-2xl border border-slate-200`}>
                <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
                <p className="font-mono text-2xl font-bold text-[#0F2347] tabular-nums mt-1">{kpi.val}</p>
                <p className="text-xs text-slate-600 mt-1">{kpi.sub}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white p-6 rounded-2xl border border-slate-200">
              <h3 className="font-display text-base font-bold text-[#0F2347] mb-4">
                Subject-wise Academic Performance (%)
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={subjectAvgChart}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="subject" tick={{ fontSize: 11 }} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="average" fill="#0F2347" radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="bg-white p-6 rounded-2xl border border-slate-200">
              <h3 className="font-display text-base font-bold text-[#0F2347] mb-4">
                Enrolled Students by Standard
              </h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={classDistributionChart}
                      dataKey="count"
                      nameKey="standard"
                      cx="50%"
                      cy="50%"
                      outerRadius={85}
                      label
                    >
                      {classDistributionChart.map((_, i) => (
                        <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {isFullAdmin && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6">
              <div className="flex items-center justify-between mb-4">
                <h3 className="font-display text-base font-bold text-[#0F2347]">Recent Fee Transactions</h3>
                <button
                  type="button"
                  onClick={() => setActiveTab('fees')}
                  className="text-xs font-semibold text-[#0F2347] underline"
                >
                  View All Receipts
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
                      <th className="pb-2">Receipt</th>
                      <th className="pb-2">Student</th>
                      <th className="pb-2">Method</th>
                      <th className="pb-2 text-right">Amount</th>
                      <th className="pb-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {workspace.receipts.slice(0, 5).map((r) => (
                      <tr key={r.id}>
                        <td className="py-2.5 font-mono text-xs text-[#0F2347]">{r.receiptNumber}</td>
                        <td className="py-2.5 font-medium">{r.studentName} · {r.standard}</td>
                        <td className="py-2.5 text-xs text-slate-600">{r.method}</td>
                        <td className="py-2.5 text-right font-mono font-semibold tabular-nums">
                          ₹{r.amountPaid.toLocaleString('en-IN')}
                        </td>
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedReceipt(r)}
                            className="text-xs font-semibold text-[#0F2347] hover:underline"
                          >
                            View Receipt
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. STUDENTS MANAGEMENT */}
      {activeTab === 'students' && (
        <div className="space-y-5">
          <div className="bg-white p-4 rounded-2xl border border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 flex-1">
              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Search name or Admission ID..."
                  className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <select
                value={stdFilter}
                onChange={(e) => setStdFilter(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="all">All Standards</option>
                {workspace.classes.map((c) => (
                  <option key={c.id} value={c.standard}>{c.standard}</option>
                ))}
              </select>
              <select
                value={batchFilter}
                onChange={(e) => setBatchFilter(e.target.value)}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="all">All Batches</option>
                {workspace.batches.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </div>
            {isFullAdmin && (
              <button
                type="button"
                onClick={() => setShowAddStudent((v) => !v)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F2347] text-white text-xs font-semibold rounded-lg"
              >
                <Plus className="w-4 h-4" />
                <span>Add Student</span>
              </button>
            )}
          </div>

          {showAddStudent && isFullAdmin && (
            <form onSubmit={handleAddStudent} className="bg-white p-6 rounded-2xl border border-slate-200 space-y-4">
              <h3 className="font-display text-lg font-bold text-[#0F2347]">Enroll New Student & Portal Account</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <input
                  required
                  placeholder="Student Full Name *"
                  value={newStudentForm.fullName}
                  onChange={(e) => setNewStudentForm({ ...newStudentForm, fullName: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <select
                  value={newStudentForm.standard}
                  onChange={(e) => {
                    const std = e.target.value;
                    const cls = workspace.classes.find((c) => c.standard === std);
                    setNewStudentForm({
                      ...newStudentForm,
                      standard: std,
                      monthlyFee: cls?.monthlyFee ?? newStudentForm.monthlyFee,
                    });
                  }}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {workspace.classes.map((c) => (
                    <option key={c.id} value={c.standard}>{c.standard}</option>
                  ))}
                </select>
                <input
                  type="date"
                  value={newStudentForm.dob}
                  onChange={(e) => setNewStudentForm({ ...newStudentForm, dob: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  placeholder="School Name"
                  value={newStudentForm.schoolName}
                  onChange={(e) => setNewStudentForm({ ...newStudentForm, schoolName: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  required
                  placeholder="Parent Name *"
                  value={newStudentForm.parentName}
                  onChange={(e) => setNewStudentForm({ ...newStudentForm, parentName: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  required
                  placeholder="Parent Mobile *"
                  value={newStudentForm.parentPhone}
                  onChange={(e) => setNewStudentForm({ ...newStudentForm, parentPhone: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  placeholder="Monthly Fee (INR)"
                  value={newStudentForm.monthlyFee}
                  onChange={(e) => setNewStudentForm({ ...newStudentForm, monthlyFee: Number(e.target.value) })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
                <select
                  value={newStudentForm.batchId}
                  onChange={(e) => setNewStudentForm({ ...newStudentForm, batchId: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">Select Batch</option>
                  {workspace.batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
                <input
                  placeholder="Address"
                  value={newStudentForm.address}
                  onChange={(e) => setNewStudentForm({ ...newStudentForm, address: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="email"
                  placeholder="Student Mail ID (optional)"
                  value={newStudentForm.email}
                  onChange={(e) => setNewStudentForm({ ...newStudentForm, email: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="password"
                  placeholder="Initial Student Password (min 6)"
                  value={newStudentForm.studentPortalPassword}
                  onChange={(e) => setNewStudentForm({ ...newStudentForm, studentPortalPassword: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex gap-2">
                <button type="submit" className="px-5 py-2 bg-[#0F2347] text-white text-xs font-semibold rounded-lg">
                  Save Student
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddStudent(false)}
                  className="px-4 py-2 bg-slate-100 text-slate-700 text-xs font-semibold rounded-lg"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Edit Student Modal */}
          {editingStudent && isFullAdmin && (
            <form onSubmit={handleSaveStudentEdit} className="bg-white p-6 rounded-2xl border-2 border-[#0F2347] space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-lg font-bold text-[#0F2347]">
                  Edit Student · {editingStudent.admissionId}
                </h3>
                <button type="button" onClick={() => setEditingStudent(null)} className="text-xs underline">
                  Close
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                <input
                  value={editingStudent.fullName}
                  onChange={(e) => setEditingStudent({ ...editingStudent, fullName: e.target.value })}
                  placeholder="Full Name"
                  className="px-3 py-2 border border-slate-300 rounded-lg"
                />
                <select
                  value={editingStudent.standard}
                  onChange={(e) => setEditingStudent({ ...editingStudent, standard: e.target.value })}
                  className="px-3 py-2 border border-slate-300 rounded-lg"
                >
                  {workspace.classes.map((c) => (
                    <option key={c.id} value={c.standard}>{c.standard}</option>
                  ))}
                </select>
                <select
                  value={editingStudent.batchId}
                  onChange={(e) => setEditingStudent({ ...editingStudent, batchId: e.target.value })}
                  className="px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="">Unassigned</option>
                  {workspace.batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
                <input
                  type="number"
                  value={editingStudent.monthlyFee}
                  onChange={(e) => setEditingStudent({ ...editingStudent, monthlyFee: Number(e.target.value) })}
                  placeholder="Monthly Fee"
                  className="px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
                <input
                  value={editingStudent.parentName}
                  onChange={(e) => setEditingStudent({ ...editingStudent, parentName: e.target.value })}
                  placeholder="Parent Name"
                  className="px-3 py-2 border border-slate-300 rounded-lg"
                />
                <input
                  value={editingStudent.parentPhone}
                  onChange={(e) => setEditingStudent({ ...editingStudent, parentPhone: e.target.value })}
                  placeholder="Parent Phone"
                  className="px-3 py-2 border border-slate-300 rounded-lg"
                />
                <input
                  value={editingStudent.schoolName}
                  onChange={(e) => setEditingStudent({ ...editingStudent, schoolName: e.target.value })}
                  placeholder="School Name"
                  className="px-3 py-2 border border-slate-300 rounded-lg"
                />
                <input
                  value={editingStudent.address}
                  onChange={(e) => setEditingStudent({ ...editingStudent, address: e.target.value })}
                  placeholder="Address"
                  className="px-3 py-2 border border-slate-300 rounded-lg"
                />
                <select
                  value={editingStudent.accountStatus}
                  onChange={(e) =>
                    setEditingStudent({
                      ...editingStudent,
                      accountStatus: e.target.value as Student['accountStatus'],
                    })
                  }
                  className="px-3 py-2 border border-slate-300 rounded-lg"
                >
                  <option value="active">Active</option>
                  <option value="pending">Pending</option>
                  <option value="inactive">Inactive</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Assigned Subjects (comma-separated — Admin can customize per student)
                </label>
                <input
                  value={editingStudent.subjects.join(', ')}
                  onChange={(e) =>
                    setEditingStudent({
                      ...editingStudent,
                      subjects: e.target.value.split(',').map((x) => x.trim()).filter(Boolean),
                    })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button type="submit" className="px-5 py-2 bg-[#0F2347] text-white text-xs font-semibold rounded-lg">
                Save Changes
              </button>
            </form>
          )}

          {/* Student List Table */}
          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#FAF7F0] border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-left">Adm ID</th>
                    <th className="px-4 py-3 text-left">Student</th>
                    <th className="px-4 py-3 text-left">Standard & Batch</th>
                    <th className="px-4 py-3 text-left">Subjects</th>
                    <th className="px-4 py-3 text-right">Fee</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStudents.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0F2347]">{s.admissionId}</td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-[#0F2347]">{s.fullName}</p>
                        <p className="text-xs text-slate-500">{s.parentName} · {s.parentPhone}</p>
                      </td>
                      <td className="px-4 py-3 text-xs">
                        <p className="font-medium text-[#0F2347]">{s.standard}</p>
                        <p className="text-slate-500">{s.batchName}</p>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">
                        {s.subjects.join(', ')}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                        ₹{s.monthlyFee.toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3 text-xs font-semibold capitalize">
                        <span
                          className={
                            s.accountStatus === 'active'
                              ? 'text-emerald-700'
                              : s.accountStatus === 'pending'
                              ? 'text-[#B45309]'
                              : 'text-rose-700'
                          }
                        >
                          {s.accountStatus}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          onClick={() => setViewingStudent(s)}
                          className="text-xs font-semibold text-[#0F2347] hover:underline"
                        >
                          Profile
                        </button>
                        {isFullAdmin && (
                          <>
                            <button
                              type="button"
                              onClick={() => setEditingStudent(s)}
                              className="text-xs font-semibold text-[#B45309] hover:underline"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void notifyAction(
                                  () => apiRequest(`/api/students/${s.id}`, { method: 'DELETE' }),
                                  `Removed ${s.fullName}.`
                                )
                              }
                              className="text-xs font-semibold text-rose-700 hover:underline"
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {viewingStudent && (
            <div className="bg-white p-6 rounded-2xl border border-slate-200 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="font-display text-lg font-bold text-[#0F2347]">
                    Student Profile · {viewingStudent.fullName} ({viewingStudent.admissionId})
                  </h3>
                  <p className="text-xs text-slate-500">
                    {viewingStudent.standard} · {viewingStudent.schoolName} · DOB: {viewingStudent.dob} (Age {viewingStudent.age})
                  </p>
                </div>
                <button type="button" onClick={() => setViewingStudent(null)} className="text-xs underline">
                  Close Profile
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                <div className="p-3.5 rounded-xl bg-[#FAF7F0] border border-slate-200 space-y-1">
                  <p className="font-bold text-[#0F2347]">Contact & Guardian</p>
                  <p>Parent: {viewingStudent.parentName}</p>
                  <p>Parent Ph: {viewingStudent.parentPhone}</p>
                  <p>Email: {viewingStudent.email}</p>
                  <p>Address: {viewingStudent.address}</p>
                </div>
                <div className="p-3.5 rounded-xl bg-[#EFF6FF] border border-slate-200 space-y-1">
                  <p className="font-bold text-[#0F2347]">Academic Marks</p>
                  {workspace.marks
                    .filter((m) => m.studentId === viewingStudent.id)
                    .map((m) => (
                      <p key={m.id}>
                        {m.subject}: <strong className="font-mono">{m.marksObtained}/{m.maxMarks} ({m.grade})</strong>
                      </p>
                    ))}
                </div>
                <div className="p-3.5 rounded-xl bg-[#FFF3E6] border border-slate-200 space-y-1">
                  <p className="font-bold text-[#0F2347]">Payment History</p>
                  {workspace.payments
                    .filter((p) => p.studentId === viewingStudent.id)
                    .map((p) => (
                      <p key={p.id}>
                        {p.receiptNumber}: <strong className="font-mono">₹{p.amount}</strong> ({p.method})
                      </p>
                    ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 3. ADMISSIONS MANAGEMENT */}
      {activeTab === 'admissions' && isFullAdmin && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h3 className="font-display text-lg font-bold text-[#0F2347] mb-4">
              Pending Admission Approvals ({pendingAdmissions.length})
            </h3>
            {pendingAdmissions.length === 0 ? (
              <p className="text-sm text-slate-500">All student admissions have been reviewed.</p>
            ) : (
              <div className="space-y-3">
                {pendingAdmissions.map((st) => (
                  <div
                    key={st.id}
                    className="p-4 rounded-xl bg-[#FAF7F0] border border-slate-200 flex flex-wrap items-center justify-between gap-4"
                  >
                    <div>
                      <p className="font-semibold text-[#0F2347]">
                        {st.fullName} · <span className="font-mono text-xs">{st.admissionId}</span>
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {st.standard} · School: {st.schoolName} · Parent: {st.parentName} ({st.parentPhone})
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void notifyAction(
                            () =>
                              apiRequest(`/api/students/${st.id}`, {
                                method: 'PUT',
                                body: JSON.stringify({ accountStatus: 'active' }),
                              }),
                            `${st.fullName} approved and portal activated!`
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-700 text-white text-xs font-semibold rounded-lg hover:bg-emerald-800"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Approve & Activate</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void notifyAction(
                            () =>
                              apiRequest(`/api/students/${st.id}`, {
                                method: 'PUT',
                                body: JSON.stringify({ accountStatus: 'inactive' }),
                              }),
                            `${st.fullName} marked inactive.`
                          )
                        }
                        className="px-3 py-2 bg-rose-50 text-rose-700 text-xs font-semibold rounded-lg border border-rose-200"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h3 className="font-display text-lg font-bold text-[#0F2347] mb-4">
              Student Profile Update Requests
            </h3>
            {workspace.students.filter((s) => s.pendingProfileUpdate).length === 0 ? (
              <p className="text-sm text-slate-500">No pending student profile edit requests.</p>
            ) : (
              <div className="space-y-3">
                {workspace.students
                  .filter((s) => s.pendingProfileUpdate)
                  .map((s) => (
                    <div key={s.id} className="p-4 rounded-xl bg-[#EFF6FF] border border-slate-200 flex flex-wrap items-center justify-between gap-4">
                      <div className="text-xs">
                        <p className="font-bold text-[#0F2347] text-sm">{s.fullName} ({s.admissionId})</p>
                        <p className="mt-1">Requested Phone: {s.pendingProfileUpdate?.studentPhone || '-'}</p>
                        <p>Requested Address: {s.pendingProfileUpdate?.address || '-'}</p>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void notifyAction(
                              () =>
                                apiRequest(`/api/students/${s.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ approveProfileUpdate: true }),
                                }),
                              `Approved profile changes for ${s.fullName}.`
                            )
                          }
                          className="px-3.5 py-2 bg-[#0F2347] text-white text-xs font-semibold rounded-lg"
                        >
                          Approve Changes
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void notifyAction(
                              () =>
                                apiRequest(`/api/students/${s.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ rejectProfileUpdate: true }),
                                }),
                              `Declined profile changes for ${s.fullName}.`
                            )
                          }
                          className="px-3.5 py-2 bg-white border border-slate-300 text-xs font-semibold rounded-lg"
                        >
                          Decline
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. CLASSES, SUBJECTS & BATCHES */}
      {activeTab === 'classes' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h3 className="font-display text-lg font-bold text-[#0F2347] mb-1">
              Standard 1 to Standard 12 — Subject & Monthly Fee Configuration
            </h3>
            <p className="text-xs text-slate-600 mb-5">
              Customize subjects and monthly tuition fees per standard. Syncing updates enrolled students and sends instant notifications.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {workspace.classes.map((cls) => {
                const isEditing = editingClassId === cls.id;
                return (
                  <div key={cls.id} className="p-4 rounded-xl bg-[#FFFDF7] border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-display font-bold text-[#0F2347]">{cls.standard}</span>
                      <span className="font-mono text-sm font-bold text-[#B45309]">
                        ₹{cls.monthlyFee.toLocaleString('en-IN')}/mo
                      </span>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Monthly Fee (INR)</label>
                          <input
                            type="number"
                            value={classFeeInput}
                            onChange={(e) => setClassFeeInput(Number(e.target.value))}
                            className="w-full px-2.5 py-1.5 text-sm font-mono border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Subjects (comma-separated)</label>
                          <textarea
                            rows={2}
                            value={classSubjectsInput}
                            onChange={(e) => setClassSubjectsInput(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                          />
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              void notifyAction(async () => {
                                await apiRequest(`/api/classes/${cls.id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({
                                    monthlyFee: classFeeInput,
                                    subjects: classSubjectsInput.split(',').map((s) => s.trim()).filter(Boolean),
                                    syncStudentsFee: true,
                                    syncStudentsSubjects: true,
                                  }),
                                });
                                setEditingClassId(null);
                              }, `Updated ${cls.standard} subjects & fee and notified enrolled students.`)
                            }
                            className="flex-1 py-1.5 bg-[#0F2347] text-white text-xs font-semibold rounded-lg"
                          >
                            Save & Sync
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingClassId(null)}
                            className="px-3 py-1.5 bg-slate-100 text-xs rounded-lg"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="text-xs text-slate-600 leading-relaxed">
                          <strong>Subjects:</strong> {cls.subjects.join(', ')}
                        </p>
                        {isFullAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingClassId(cls.id);
                              setClassFeeInput(cls.monthlyFee);
                              setClassSubjectsInput(cls.subjects.join(', '));
                            }}
                            className="text-xs font-semibold text-[#0F2347] hover:underline"
                          >
                            Edit Subjects & Fee
                          </button>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-5">
            <h3 className="font-display text-lg font-bold text-[#0F2347]">Batch Schedule Management</h3>
            {isFullAdmin && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void notifyAction(async () => {
                    await apiRequest('/api/batches', {
                      method: 'POST',
                      body: JSON.stringify(batchForm),
                    });
                    setBatchForm({ ...batchForm, name: '' });
                  }, 'New batch created.');
                }}
                className="grid grid-cols-1 sm:grid-cols-5 gap-3"
              >
                <input
                  required
                  placeholder="Batch Name"
                  value={batchForm.name}
                  onChange={(e) => setBatchForm({ ...batchForm, name: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <select
                  value={batchForm.standard}
                  onChange={(e) => setBatchForm({ ...batchForm, standard: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {workspace.classes.map((c) => (
                    <option key={c.id} value={c.standard}>{c.standard}</option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Timing (e.g. 5-7 PM)"
                  value={batchForm.timing}
                  onChange={(e) => setBatchForm({ ...batchForm, timing: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  placeholder="Assigned Teacher"
                  value={batchForm.teacherName}
                  onChange={(e) => setBatchForm({ ...batchForm, teacherName: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <button type="submit" className="px-4 py-2 bg-[#0F2347] text-white text-xs font-semibold rounded-lg">
                  Create Batch
                </button>
              </form>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {workspace.batches.map((b) => (
                <div key={b.id} className="p-4 rounded-xl bg-[#EFF6FF] border border-slate-200 flex justify-between items-start">
                  <div>
                    <p className="font-display font-bold text-sm text-[#0F2347]">{b.name}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{b.standard} · {b.timing}</p>
                    <p className="text-xs text-slate-500 mt-1">Teacher: {b.teacherName}</p>
                  </div>
                  {isFullAdmin && (
                    <button
                      type="button"
                      onClick={() =>
                        void notifyAction(
                          () => apiRequest(`/api/batches/${b.id}`, { method: 'DELETE' }),
                          'Batch deleted.'
                        )
                      }
                      className="text-rose-700 p-1 hover:bg-rose-50 rounded"
                      aria-label="Delete batch"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. ATTENDANCE & REPORTS */}
      {activeTab === 'attendance' && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="date"
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
                <select
                  value={attStd}
                  onChange={(e) => setAttStd(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="all">All Standards</option>
                  {workspace.classes.map((c) => (
                    <option key={c.id} value={c.standard}>{c.standard}</option>
                  ))}
                </select>
                <select
                  value={attBatch}
                  onChange={(e) => setAttBatch(e.target.value)}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="all">All Batches</option>
                  {workspace.batches.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleMarkAllPresent}
                  className="px-4 py-2 bg-[#FFF3E6] text-[#0F2347] border border-[#F5B700]/60 text-xs font-semibold rounded-lg"
                >
                  Mark All Present
                </button>
                <button
                  type="button"
                  onClick={() => void handleSaveAttendance()}
                  className="px-4 py-2 bg-[#0F2347] text-white text-xs font-semibold rounded-lg"
                >
                  Save Attendance
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#FAF7F0] border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 text-left">Admission ID</th>
                    <th className="px-3 py-2.5 text-left">Student</th>
                    <th className="px-3 py-2.5 text-left">Standard</th>
                    <th className="px-3 py-2.5 text-left">Attendance Status</th>
                    <th className="px-3 py-2.5 text-left">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {attendanceStudents.map((st) => {
                    const cur = getEffectiveAtt(st.id);
                    return (
                      <tr key={st.id}>
                        <td className="px-3 py-2.5 font-mono text-xs">{st.admissionId}</td>
                        <td className="px-3 py-2.5 font-semibold text-[#0F2347]">{st.fullName}</td>
                        <td className="px-3 py-2.5 text-xs">{st.standard}</td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {(['present', 'absent', 'late', 'excused'] as const).map((status) => (
                              <button
                                key={status}
                                type="button"
                                onClick={() =>
                                  setAttDraft((prev) => ({
                                    ...prev,
                                    [st.id]: { ...cur, status },
                                  }))
                                }
                                className={`px-2.5 py-1 text-xs font-semibold rounded-md capitalize border ${
                                  cur.status === status
                                    ? status === 'present'
                                      ? 'bg-emerald-700 text-white border-emerald-700'
                                      : status === 'absent'
                                      ? 'bg-rose-700 text-white border-rose-700'
                                      : status === 'late'
                                      ? 'bg-amber-600 text-white border-amber-600'
                                      : 'bg-blue-700 text-white border-blue-700'
                                    : 'bg-white text-slate-600 border-slate-200'
                                }`}
                              >
                                {status}
                              </button>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <input
                            value={cur.remarks}
                            onChange={(e) =>
                              setAttDraft((prev) => ({
                                ...prev,
                                [st.id]: { ...cur, remarks: e.target.value },
                              }))
                            }
                            placeholder="Optional remark"
                            className="w-full px-2.5 py-1 text-xs border border-slate-300 rounded-md"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Attendance Reports */}
          <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#0F2347]">Attendance Reports</h3>
                <p className="text-xs text-slate-500">
                  Attendance Percentage = (Present Days / Total Working Days) × 100
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {(['daily', 'weekly', 'monthly'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setAttReportRange(r)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-lg capitalize ${
                      attReportRange === r ? 'bg-[#0F2347] text-white' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {r}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => void downloadAttendanceReportPdf(`${attReportRange.toUpperCase()} Report (${attDate})`, filteredAttendanceReport)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-[#FFF3E6] text-[#0F2347] rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>PDF</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    exportCsv(
                      'vinayaga-attendance.csv',
                      ['Date', 'Admission ID', 'Student Name', 'Standard', 'Status', 'Remarks'],
                      filteredAttendanceReport.map((a) => [a.date, a.admissionId, a.studentName, a.standard, a.status, a.remarks || ''])
                    )
                  }
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-slate-100 text-[#0F2347] rounded-lg"
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-slate-100 text-[#0F2347] rounded-lg"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#FAF7F0] border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-3 py-2 text-left">Date</th>
                    <th className="px-3 py-2 text-left">Student</th>
                    <th className="px-3 py-2 text-left">Standard</th>
                    <th className="px-3 py-2 text-left">Status</th>
                    <th className="px-3 py-2 text-left">Marked By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAttendanceReport.slice(0, 30).map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2 font-mono">{r.date}</td>
                      <td className="px-3 py-2 font-medium">{r.studentName} ({r.admissionId})</td>
                      <td className="px-3 py-2">{r.standard}</td>
                      <td className="px-3 py-2 font-semibold uppercase">{r.status}</td>
                      <td className="px-3 py-2 text-slate-500">{r.markedBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 6. EXAMS & MARKS (Triggers Real-Time Student Notifications) */}
      {activeTab === 'academics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void notifyAction(async () => {
                  const res = await apiRequest<{ exam: Exam }>('/api/exams', {
                    method: 'POST',
                    body: JSON.stringify(examForm),
                  });
                  setSelectedExamId(res.exam.id);
                  setExamForm({ ...examForm, name: '' });
                }, 'Examination created.');
              }}
              className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
            >
              <h3 className="font-display text-lg font-bold text-[#0F2347]">Create Examination / Test</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  required
                  placeholder="Exam Name (e.g. Monthly Test II)"
                  value={examForm.name}
                  onChange={(e) => setExamForm({ ...examForm, name: e.target.value })}
                  className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <select
                  value={examForm.standard}
                  onChange={(e) => setExamForm({ ...examForm, standard: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {workspace.classes.map((c) => (
                    <option key={c.id} value={c.standard}>{c.standard}</option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Subject"
                  value={examForm.subject}
                  onChange={(e) => setExamForm({ ...examForm, subject: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="date"
                  required
                  value={examForm.examDate}
                  onChange={(e) => setExamForm({ ...examForm, examDate: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
                <input
                  type="number"
                  required
                  placeholder="Max Marks"
                  value={examForm.maxMarks}
                  onChange={(e) => setExamForm({ ...examForm, maxMarks: Number(e.target.value) })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <button type="submit" className="px-5 py-2.5 bg-[#0F2347] text-white text-xs font-semibold rounded-lg">
                Create Examination
              </button>
            </form>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void notifyAction(async () => {
                  await apiRequest('/api/marks', {
                    method: 'POST',
                    body: JSON.stringify({
                      examId: selectedExamId,
                      studentId: markEntry.studentId,
                      marksObtained: markEntry.marksObtained,
                      remarks: markEntry.remarks,
                    }),
                  });
                  setMarkEntry({ ...markEntry, remarks: '' });
                }, 'Marks saved! Real-time notification pushed to Student portal.');
              }}
              className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
            >
              <h3 className="font-display text-lg font-bold text-[#0F2347]">
                Enter / Update Student Result (Live Sync)
              </h3>
              <div className="space-y-3">
                <select
                  required
                  value={selectedExamId}
                  onChange={(e) => setSelectedExamId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">Select Examination</option>
                  {workspace.exams.map((ex) => (
                    <option key={ex.id} value={ex.id}>
                      {ex.name} ({ex.standard} · {ex.subject} / {ex.maxMarks})
                    </option>
                  ))}
                </select>
                <select
                  required
                  value={markEntry.studentId}
                  onChange={(e) => setMarkEntry({ ...markEntry, studentId: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">Select Student</option>
                  {activeStudents.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.fullName} ({st.admissionId} · {st.standard})
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="number"
                    required
                    min={0}
                    placeholder="Marks Obtained"
                    value={markEntry.marksObtained}
                    onChange={(e) => setMarkEntry({ ...markEntry, marksObtained: Number(e.target.value) })}
                    className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                  <input
                    placeholder="Teacher Remarks"
                    value={markEntry.remarks}
                    onChange={(e) => setMarkEntry({ ...markEntry, remarks: e.target.value })}
                    className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
              <button type="submit" className="px-5 py-2.5 bg-[#0F2347] text-white text-xs font-semibold rounded-lg">
                Publish Result & Notify Student
              </button>
            </form>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="font-display text-lg font-bold text-[#0F2347]">Published Examination Results</h3>
              <button
                type="button"
                onClick={() => void downloadAcademicReportPdf('All Students', workspace.marks)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#FFF3E6] text-[#0F2347] rounded-lg"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Academic PDF</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#FAF7F0] border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 text-left">Student</th>
                    <th className="px-3 py-2.5 text-left">Subject & Exam</th>
                    <th className="px-3 py-2.5 text-right">Marks</th>
                    <th className="px-3 py-2.5 text-right">Grade</th>
                    <th className="px-3 py-2.5 text-left">Remarks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {workspace.marks.map((m) => (
                    <tr key={m.id}>
                      <td className="px-3 py-2.5 font-semibold text-[#0F2347]">
                        {m.studentName} <span className="font-mono text-xs text-slate-500">({m.admissionId})</span>
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        <p className="font-semibold">{m.subject}</p>
                        <p className="text-slate-500">{m.examName} · {m.examDate}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold">
                        {m.marksObtained}/{m.maxMarks} ({m.percentage}%)
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold text-[#B45309]">{m.grade}</td>
                      <td className="px-3 py-2.5 text-xs text-slate-600">{m.remarks || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 7. FEES & DIGITAL RECEIPTS */}
      {activeTab === 'fees' && isFullAdmin && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void notifyAction(async () => {
                const res = await apiRequest<{ receipt: Receipt }>('/api/payments/manual', {
                  method: 'POST',
                  body: JSON.stringify(manualFeeForm),
                });
                setSelectedReceipt(res.receipt);
                setManualFeeForm({ ...manualFeeForm, transactionRef: '' });
              }, 'Fee payment verified and digital receipt generated.');
            }}
            className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
          >
            <h3 className="font-display text-lg font-bold text-[#0F2347]">
              Record Tuition Fee Payment & Issue Receipt
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              <select
                required
                value={manualFeeForm.studentId}
                onChange={(e) => {
                  const sid = e.target.value;
                  const entry = studentFeeLedger.find((x) => x.student.id === sid);
                  setManualFeeForm({
                    ...manualFeeForm,
                    studentId: sid,
                    amount: entry ? (entry.pending > 0 ? entry.pending : entry.student.monthlyFee) : manualFeeForm.amount,
                  });
                }}
                className="sm:col-span-2 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="">Select Student</option>
                {activeStudents.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.fullName} ({st.admissionId} · ₹{st.monthlyFee})
                  </option>
                ))}
              </select>
              <input
                type="number"
                min={1}
                required
                placeholder="Amount (INR)"
                value={manualFeeForm.amount}
                onChange={(e) => setManualFeeForm({ ...manualFeeForm, amount: Number(e.target.value) })}
                className="px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
              <select
                value={manualFeeForm.method}
                onChange={(e) => setManualFeeForm({ ...manualFeeForm, method: e.target.value as PaymentMethod })}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                {(['UPI', 'Google Pay', 'PhonePe', 'Paytm', 'Debit Card', 'Credit Card', 'Net Banking', 'Amount Received in Hand'] as const).map(
                  (m) => (
                    <option key={m} value={m}>{m}</option>
                  )
                )}
              </select>
              <input
                placeholder="Ref / Tx ID (optional)"
                value={manualFeeForm.transactionRef}
                onChange={(e) => setManualFeeForm({ ...manualFeeForm, transactionRef: e.target.value })}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <button type="submit" className="px-5 py-2.5 bg-[#0F2347] text-white text-xs font-semibold rounded-lg">
              Record Payment & Generate Receipt
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h3 className="font-display text-lg font-bold text-[#0F2347] mb-4">
              Student Fee Status ({currentMonthLabel})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#FAF7F0] border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 text-left">Student</th>
                    <th className="px-3 py-2.5 text-left">Standard</th>
                    <th className="px-3 py-2.5 text-right">Monthly Fee</th>
                    <th className="px-3 py-2.5 text-right">Paid</th>
                    <th className="px-3 py-2.5 text-right">Pending</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {studentFeeLedger.map(({ student, paidThisMonth, pending }) => (
                    <tr key={student.id}>
                      <td className="px-3 py-2.5 font-semibold text-[#0F2347]">
                        {student.fullName} <span className="font-mono text-xs text-slate-500">({student.admissionId})</span>
                      </td>
                      <td className="px-3 py-2.5 text-xs">{student.standard}</td>
                      <td className="px-3 py-2.5 text-right font-mono">₹{student.monthlyFee.toLocaleString('en-IN')}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-emerald-700 font-semibold">
                        ₹{paidThisMonth.toLocaleString('en-IN')}
                      </td>
                      <td className={`px-3 py-2.5 text-right font-mono font-bold ${pending > 0 ? 'text-[#B45309]' : 'text-emerald-700'}`}>
                        ₹{pending.toLocaleString('en-IN')}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setOnlinePayTarget({ student, pendingBalance: pending })}
                          className="text-xs font-semibold text-[#0F2347] hover:underline"
                        >
                          Collect Fee
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <h3 className="font-display text-lg font-bold text-[#0F2347]">All Verified Payments & Digital Receipts</h3>
              <button
                type="button"
                onClick={() =>
                  exportCsv(
                    'vinayaga-payments.csv',
                    ['Receipt No', 'Date', 'Admission ID', 'Student', 'Method', 'Amount Paid', 'Balance', 'Status'],
                    workspace.receipts.map((r) => [
                      r.receiptNumber,
                      r.paidAt,
                      r.admissionId,
                      r.studentName,
                      r.method,
                      r.amountPaid,
                      r.remainingBalance,
                      r.status,
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-slate-100 text-[#0F2347] rounded-lg"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Export CSV</span>
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#FAF7F0] border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="px-3 py-2.5 text-left">Receipt No</th>
                    <th className="px-3 py-2.5 text-left">Student</th>
                    <th className="px-3 py-2.5 text-left">Method & Tx ID</th>
                    <th className="px-3 py-2.5 text-right">Paid</th>
                    <th className="px-3 py-2.5 text-right">Balance</th>
                    <th className="px-3 py-2.5 text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 tabular-nums">
                  {workspace.receipts.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-2.5 font-mono text-xs font-bold text-[#0F2347]">{r.receiptNumber}</td>
                      <td className="px-3 py-2.5">
                        <p className="font-semibold">{r.studentName}</p>
                        <p className="text-xs text-slate-500">{r.standard} · {new Date(r.paidAt).toLocaleDateString('en-IN')}</p>
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        <p className="font-medium">{r.method}</p>
                        <p className="font-mono text-slate-500">{r.transactionId}</p>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-emerald-700">
                        ₹{r.amountPaid.toLocaleString('en-IN')}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-[#B45309]">
                        ₹{r.remainingBalance.toLocaleString('en-IN')}
                      </td>
                      <td className="px-3 py-2.5 text-right space-x-2 whitespace-nowrap">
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
        </div>
      )}

      {/* 8. BUSINESS ANALYTICS & REPORTS */}
      {activeTab === 'analytics' && isFullAdmin && (
        <div className="space-y-6">
          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h3 className="font-display text-lg font-bold text-[#0F2347] mb-4">
              Downloadable Institution Reports
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => void downloadStudentSummaryReportPdf(workspace.students)}
                className="p-4 rounded-xl bg-[#EFF6FF] border border-slate-200 text-left hover:bg-[#E0EEFF]"
              >
                <p className="font-semibold text-sm text-[#0F2347]">Total Student Report (PDF)</p>
                <p className="text-xs text-slate-600 mt-1">{workspace.students.length} enrolled & pending records</p>
              </button>
              <button
                type="button"
                onClick={() =>
                  exportCsv(
                    'vinayaga-pending-fees.csv',
                    ['Admission ID', 'Student', 'Standard', 'Parent', 'Phone', 'Monthly Fee', 'Paid', 'Pending'],
                    studentFeeLedger.map(({ student, paidThisMonth, pending }) => [
                      student.admissionId,
                      student.fullName,
                      student.standard,
                      student.parentName,
                      student.parentPhone,
                      student.monthlyFee,
                      paidThisMonth,
                      pending,
                    ])
                  )
                }
                className="p-4 rounded-xl bg-[#FFF3E6] border border-slate-200 text-left hover:bg-[#FFE8CE]"
              >
                <p className="font-semibold text-sm text-[#0F2347]">Pending Fee Report (CSV)</p>
                <p className="text-xs text-slate-600 mt-1">₹{totalPendingFees.toLocaleString('en-IN')} outstanding</p>
              </button>
              <button
                type="button"
                onClick={() => void downloadAttendanceReportPdf('Monthly Institution Report', workspace.attendance)}
                className="p-4 rounded-xl bg-[#FDF2F8] border border-slate-200 text-left hover:bg-[#FCE7F3]"
              >
                <p className="font-semibold text-sm text-[#0F2347]">Attendance Report (PDF)</p>
                <p className="text-xs text-slate-600 mt-1">{monthlyAttPct}% average monthly presence</p>
              </button>
              <button
                type="button"
                onClick={() => void downloadAcademicReportPdf('Institution Summary', workspace.marks)}
                className="p-4 rounded-xl bg-[#FAF7F0] border border-slate-200 text-left hover:bg-slate-100"
              >
                <p className="font-semibold text-sm text-[#0F2347]">Academic Performance (PDF)</p>
                <p className="text-xs text-slate-600 mt-1">{workspace.marks.length} graded assessments</p>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-6">
            <h3 className="font-display text-base font-bold text-[#0F2347] mb-4">
              Fee Collection by Payment Method
            </h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={Object.entries(
                    workspace.payments.reduce<Record<string, number>>((acc, p) => {
                      acc[p.method] = (acc[p.method] || 0) + p.amount;
                      return acc;
                    }, {})
                  ).map(([method, amount]) => ({ method, amount }))}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="method" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="amount" fill="#D99B00" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* 9. ANNOUNCEMENTS & VISITOR INBOX */}
      {activeTab === 'announcements' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void notifyAction(async () => {
                await apiRequest('/api/announcements', {
                  method: 'POST',
                  body: JSON.stringify(annForm),
                });
                setAnnForm({ ...annForm, title: '', message: '' });
              }, 'Announcement published in real time!');
            }}
            className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
          >
            <h3 className="font-display text-lg font-bold text-[#0F2347]">
              Broadcast Announcement / Holiday / Fee Reminder
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                required
                placeholder="Announcement Title"
                value={annForm.title}
                onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <select
                value={annForm.targetScope}
                onChange={(e) =>
                  setAnnForm({ ...annForm, targetScope: e.target.value as Announcement['targetScope'] })
                }
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="all">All Active Students</option>
                <option value="students">Students Only</option>
                <option value="standard">Specific Standard</option>
                <option value="student">Individual Student</option>
              </select>
              {annForm.targetScope === 'standard' && (
                <select
                  value={annForm.targetStandard}
                  onChange={(e) => setAnnForm({ ...annForm, targetStandard: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  {workspace.classes.map((c) => (
                    <option key={c.id} value={c.standard}>{c.standard}</option>
                  ))}
                </select>
              )}
              {annForm.targetScope === 'student' && (
                <select
                  value={annForm.targetStudentId}
                  onChange={(e) => setAnnForm({ ...annForm, targetStudentId: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">Choose Student</option>
                  {activeStudents.map((s) => (
                    <option key={s.id} value={s.id}>{s.fullName} ({s.admissionId})</option>
                  ))}
                </select>
              )}
            </div>
            <textarea
              required
              rows={3}
              placeholder="Write announcement message..."
              value={annForm.message}
              onChange={(e) => setAnnForm({ ...annForm, message: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={annForm.sendWhatsApp}
                  onChange={(e) => setAnnForm({ ...annForm, sendWhatsApp: e.target.checked })}
                />
                <span>
                  Also send via Official WhatsApp Business API (
                  {workspace.settings.whatsappConfigured ? 'Configured' : 'API token not configured — in-app only'})
                </span>
              </label>
              <button type="submit" className="px-5 py-2.5 bg-[#0F2347] text-white text-xs font-semibold rounded-lg">
                Send Announcement
              </button>
            </div>
          </form>

          {isFullAdmin && (
            <div className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4">
              <h3 className="font-display text-lg font-bold text-[#0F2347]">Website Contact Inquiries</h3>
              {combinedInquiries.length === 0 ? (
                <p className="text-xs text-slate-500">No visitor inquiries submitted yet.</p>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {combinedInquiries.map((inq) => (
                    <div key={inq.id} className="p-4 rounded-xl bg-[#EFF6FF] border border-slate-200 text-xs space-y-1">
                      <p className="font-bold text-[#0F2347]">{inq.name} · {inq.phone}</p>
                      <p className="text-slate-600">{inq.studentStandard || 'General'} · {inq.email || 'No email'}</p>
                      <p className="text-slate-800">{inq.message}</p>
                      <p className="text-[11px] text-slate-500 pt-1">
                        {new Date(inq.createdAt).toLocaleString('en-IN')}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 10. PORTAL ACCOUNTS (Staff, Student, Admin) */}
      {activeTab === 'accounts' && isFullAdmin && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void notifyAction(async () => {
                await apiRequest('/api/admin/portal-accounts', {
                  method: 'POST',
                  body: JSON.stringify(acctForm),
                });
                setAcctForm({
                  email: '',
                  password: '',
                  role: 'student',
                  displayName: '',
                  studentId: '',
                });
              }, 'Portal Mail ID & Password created securely (hashed with scrypt).');
            }}
            className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
          >
            <h3 className="font-display text-lg font-bold text-[#0F2347]">
              Create Portal Mail ID & Password (Staff, Student, Admin)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                required
                placeholder="Full Name"
                value={acctForm.displayName}
                onChange={(e) => setAcctForm({ ...acctForm, displayName: e.target.value })}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="email"
                required
                placeholder="Mail ID (e.g. name@vinayagatuition.com)"
                value={acctForm.email}
                onChange={(e) => setAcctForm({ ...acctForm, email: e.target.value })}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Initial Password (min 6 chars)"
                value={acctForm.password}
                onChange={(e) => setAcctForm({ ...acctForm, password: e.target.value })}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <select
                value={acctForm.role}
                onChange={(e) => setAcctForm({ ...acctForm, role: e.target.value as UserRole })}
                className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
              >
                <option value="student">Student</option>
                <option value="staff">Staff / Teacher</option>
                <option value="admin">Administrator</option>
              </select>
              {acctForm.role === 'student' && (
                <select
                  value={acctForm.studentId}
                  onChange={(e) => setAcctForm({ ...acctForm, studentId: e.target.value })}
                  className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
                >
                  <option value="">Link Student Record</option>
                  {workspace.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.fullName} ({s.admissionId})
                    </option>
                  ))}
                </select>
              )}
            </div>
            <button type="submit" className="px-5 py-2.5 bg-[#0F2347] text-white text-xs font-semibold rounded-lg">
              Create Portal Account
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-[#FAF7F0] border-b border-slate-200 text-xs text-slate-600">
                  <tr>
                    <th className="px-4 py-3 text-left">Name</th>
                    <th className="px-4 py-3 text-left">Mail ID</th>
                    <th className="px-4 py-3 text-left">Role</th>
                    <th className="px-4 py-3 text-left">Auth Method</th>
                    <th className="px-4 py-3 text-left">Status</th>
                    <th className="px-4 py-3 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {workspace.portalUsers.map((u) => (
                    <tr key={u.uid}>
                      <td className="px-4 py-3 font-semibold text-[#0F2347]">{u.displayName}</td>
                      <td className="px-4 py-3 font-mono text-xs">{u.email}</td>
                      <td className="px-4 py-3 text-xs capitalize font-semibold">{u.role}</td>
                      <td className="px-4 py-3 text-xs capitalize">{u.authProvider === 'google' ? 'Google OAuth' : 'Password'}</td>
                      <td className="px-4 py-3 text-xs capitalize">{u.accountStatus}</td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={u.accountStatus === 'active'}
                            onClick={() =>
                              void notifyAction(
                                () =>
                                  apiRequest(`/api/admin/portal-accounts/${u.uid}`, {
                                    method: 'PUT',
                                    body: JSON.stringify({ accountStatus: 'active' }),
                                  }),
                                `Activated account for ${u.email}.`
                              )
                            }
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                              u.accountStatus === 'active'
                                ? 'bg-emerald-50 text-emerald-700/60 cursor-default'
                                : 'bg-emerald-700 text-white hover:bg-emerald-800'
                            }`}
                          >
                            Activate
                          </button>
                          <button
                            type="button"
                            disabled={u.accountStatus === 'inactive' || u.uid === workspace.user.uid}
                            onClick={() =>
                              void notifyAction(
                                () =>
                                  apiRequest(`/api/admin/portal-accounts/${u.uid}`, {
                                    method: 'PUT',
                                    body: JSON.stringify({ accountStatus: 'inactive' }),
                                  }),
                                `Deactivated account for ${u.email}.`
                              )
                            }
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                              u.accountStatus === 'inactive' || u.uid === workspace.user.uid
                                ? 'bg-amber-50 text-[#B45309]/50 cursor-default'
                                : 'bg-[#FFF3E6] text-[#B45309] border border-[#F5B700]/60 hover:bg-[#FFE8CC]'
                            }`}
                          >
                            Deactivate
                          </button>
                          {u.uid !== workspace.user.uid && (
                            confirmRemoveUid === u.uid ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void notifyAction(async () => {
                                      await apiRequest(`/api/admin/portal-accounts/${u.uid}`, {
                                        method: 'DELETE',
                                      });
                                      setConfirmRemoveUid(null);
                                    }, `Removed portal account ${u.email}.`)
                                  }
                                  className="px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-700 text-white hover:bg-rose-800"
                                >
                                  Confirm Remove
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveUid(null)}
                                  className="px-2 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmRemoveUid(u.uid)}
                                className="px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100"
                              >
                                Remove
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 11. SETTINGS */}
      {activeTab === 'settings' && isFullAdmin && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void notifyAction(
                () =>
                  apiRequest('/api/settings', {
                    method: 'PUT',
                    body: JSON.stringify(settingsForm),
                  }),
                'Centre settings saved.'
              );
            }}
            className="bg-white rounded-2xl border border-slate-200 p-6 space-y-4"
          >
            <h3 className="font-display text-lg font-bold text-[#0F2347]">
              VINAYAGA TUITION — Centre Configuration
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Official Phone Number</label>
                <input
                  value={settingsForm.phone}
                  onChange={(e) => setSettingsForm({ ...settingsForm, phone: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp Number (with 91)</label>
                <input
                  value={settingsForm.whatsappNumber}
                  onChange={(e) => setSettingsForm({ ...settingsForm, whatsappNumber: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Official Email Address</label>
                <input
                  type="email"
                  value={settingsForm.officialEmail}
                  onChange={(e) => setSettingsForm({ ...settingsForm, officialEmail: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Website</label>
                <input
                  value={settingsForm.website}
                  onChange={(e) => setSettingsForm({ ...settingsForm, website: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tuition Centre Address</label>
                <input
                  value={settingsForm.address}
                  onChange={(e) => setSettingsForm({ ...settingsForm, address: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Monthly Fee Due Day</label>
                <input
                  type="number"
                  min={1}
                  max={28}
                  value={settingsForm.dueDayOfMonth}
                  onChange={(e) => setSettingsForm({ ...settingsForm, dueDayOfMonth: Number(e.target.value) })}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg font-mono"
                />
              </div>
              <div className="flex items-center gap-4 pt-5">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={settingsForm.gstEnabled}
                    onChange={(e) => setSettingsForm({ ...settingsForm, gstEnabled: e.target.checked })}
                  />
                  <span>Enable GST on Receipts</span>
                </label>
                {settingsForm.gstEnabled && (
                  <input
                    type="number"
                    min={0}
                    max={28}
                    value={settingsForm.gstRate}
                    onChange={(e) => setSettingsForm({ ...settingsForm, gstRate: Number(e.target.value) })}
                    className="w-20 px-2 py-1 border border-slate-300 rounded-lg font-mono text-xs"
                  />
                )}
              </div>
            </div>

            <div className="pt-3 flex flex-wrap items-center justify-between gap-4 border-t border-slate-200">
              <p className="text-xs text-slate-600">
                Optional Admission Email Alert:{' '}
                <strong className={workspace.settings.emailConfigured ? 'text-emerald-700' : 'text-slate-700'}>
                  {workspace.settings.emailConfigured
                    ? `Active (${settingsForm.officialEmail})`
                    : 'SMTP env vars not set (inquiries still saved in inbox)'}
                </strong>
              </p>
              <button
                type="submit"
                className="px-5 py-2 bg-[#0F2347] text-white text-xs font-semibold rounded-lg"
              >
                Save Settings
              </button>
            </div>
          </form>
        </div>
      )}

      {selectedReceipt && (
        <ReceiptModal
          receipt={selectedReceipt}
          centerPhone={workspace.settings.phone}
          onClose={() => setSelectedReceipt(null)}
        />
      )}

      {onlinePayTarget && (
        <OnlinePaymentModal
          student={onlinePayTarget.student}
          pendingBalance={onlinePayTarget.pendingBalance}
          feeMonth={currentMonthLabel}
          onSuccess={(_payment, receipt) => {
            setOnlinePayTarget(null);
            setSelectedReceipt(receipt);
            void onRefresh();
            setBanner({ ok: true, text: `Fee collected and receipt ${receipt.receiptNumber} generated.` });
          }}
          onClose={() => setOnlinePayTarget(null)}
        />
      )}
    </DashboardShell>
  );
}
