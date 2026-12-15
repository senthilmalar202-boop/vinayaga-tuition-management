import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  Announcement,
  AttendanceRecord,
  Batch,
  CenterSettings,
  ClassConfig,
  ContactInquiry,
  Exam,
  MarkRecord,
  NotificationItem,
  PaymentTransaction,
  Receipt,
  Student,
  UserAccount,
} from '../src/types.ts';
import { hashPassword } from './crypto.ts';
import { isEmailConfigured } from './email.ts';

export interface StoredUserRecord extends UserAccount {
  passwordHash: string;
  resetCode?: string;
  resetExpiresAt?: number;
}

export interface PendingRazorpayOrder {
  orderId: string;
  studentId: string;
  amount: number;
  method: string;
  feeMonth: string;
  isDemo: boolean;
  createdByUid: string;
  createdAt: string;
}

export interface DatabaseState {
  adminClaimed: boolean;
  users: StoredUserRecord[];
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
  pendingOrders: PendingRazorpayOrder[];
  settings: CenterSettings;
  receiptCounter: number;
  admissionCounter: number;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'vinayaga-store.json');

function buildDefaultClasses(): ClassConfig[] {
  const now = new Date().toISOString();
  const configs: Array<{ std: string; fee: number; subjects: string[] }> = [
    { std: 'Standard 1', fee: 1200, subjects: ['English', 'Tamil', 'Mathematics', 'Environmental Studies'] },
    { std: 'Standard 2', fee: 1200, subjects: ['English', 'Tamil', 'Mathematics', 'Environmental Studies'] },
    { std: 'Standard 3', fee: 1400, subjects: ['English', 'Tamil', 'Mathematics', 'Science', 'Social Science'] },
    { std: 'Standard 4', fee: 1400, subjects: ['English', 'Tamil', 'Mathematics', 'Science', 'Social Science'] },
    { std: 'Standard 5', fee: 1500, subjects: ['English', 'Tamil', 'Mathematics', 'Science', 'Social Science'] },
    { std: 'Standard 6', fee: 1800, subjects: ['English', 'Tamil', 'Mathematics', 'Science', 'Social Science'] },
    { std: 'Standard 7', fee: 1800, subjects: ['English', 'Tamil', 'Mathematics', 'Science', 'Social Science'] },
    { std: 'Standard 8', fee: 2000, subjects: ['English', 'Tamil', 'Mathematics', 'Science', 'Social Science'] },
    { std: 'Standard 9', fee: 2400, subjects: ['English', 'Tamil', 'Mathematics', 'Physics', 'Chemistry', 'Biology'] },
    { std: 'Standard 10', fee: 2800, subjects: ['English', 'Tamil', 'Mathematics', 'Science', 'Social Science'] },
    { std: 'Standard 11', fee: 3500, subjects: ['English', 'Mathematics', 'Physics', 'Chemistry', 'Computer Science'] },
    { std: 'Standard 12', fee: 4000, subjects: ['English', 'Mathematics', 'Physics', 'Chemistry', 'Computer Science'] },
  ];
  return configs.map((c, idx) => ({
    id: `cls_std_${idx + 1}`,
    standard: c.std,
    monthlyFee: c.fee,
    subjects: c.subjects,
    updatedAt: now,
  }));
}

function createSeededState(): DatabaseState {
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const twoDaysAgo = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);
  const monthLabel = new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' });

  const classes = buildDefaultClasses();
  const batches: Batch[] = [
    {
      id: 'batch_evening_10',
      name: 'Morning & Evening Scholars (Std 10)',
      standard: 'Standard 10',
      timing: '5:00 PM - 7:00 PM',
      teacherName: 'DIVYABHARATHI MAHENDRAN',
      capacity: 25,
      createdAt: now,
    },
    {
      id: 'batch_stem_12',
      name: 'Board Excellence Batch (Std 12)',
      standard: 'Standard 12',
      timing: '6:00 PM - 8:30 PM',
      teacherName: 'DIVYABHARATHI MAHENDRAN',
      capacity: 20,
      createdAt: now,
    },
    {
      id: 'batch_foundation_8',
      name: 'Foundation Batch (Std 8)',
      standard: 'Standard 8',
      timing: '4:30 PM - 6:00 PM',
      teacherName: 'Karthik Subramanian (Staff)',
      capacity: 25,
      createdAt: now,
    },
  ];

  // Seed random strong hashes for initial records without exposing any public credentials
  const users: StoredUserRecord[] = [
    {
      uid: 'usr_staff_karthik',
      email: 'staff.maths@vinayagatuition.com',
      role: 'staff',
      displayName: 'Karthik Subramanian',
      linkedStudentIds: [],
      authProvider: 'local',
      accountStatus: 'active',
      passwordHash: hashPassword(crypto.randomBytes(18).toString('hex')),
      createdAt: now,
      updatedAt: now,
    },
    {
      uid: 'usr_std_aarav',
      email: 'aarav.vt2601@vinayagatuition.com',
      role: 'student',
      displayName: 'Aarav Krishnan',
      linkedStudentIds: ['std_vt_2601'],
      authProvider: 'local',
      accountStatus: 'active',
      passwordHash: hashPassword(crypto.randomBytes(18).toString('hex')),
      createdAt: now,
      updatedAt: now,
    },
    {
      uid: 'usr_std_ananya',
      email: 'ananya.vt2602@vinayagatuition.com',
      role: 'student',
      displayName: 'Ananya Sundaram',
      linkedStudentIds: ['std_vt_2602'],
      authProvider: 'local',
      accountStatus: 'active',
      passwordHash: hashPassword(crypto.randomBytes(18).toString('hex')),
      createdAt: now,
      updatedAt: now,
    },
  ];

  const students: Student[] = [
    {
      id: 'std_vt_2601',
      admissionId: 'VT-2026-001',
      fullName: 'Aarav Krishnan',
      dob: '2011-05-14',
      age: 15,
      gender: 'Male',
      standard: 'Standard 10',
      schoolName: 'Bharathi Matriculation Higher Secondary School',
      parentName: 'Krishnan Natarajan',
      parentPhone: '98422 41029',
      studentPhone: '98422 41030',
      email: 'aarav.vt2601@vinayagatuition.com',
      address: 'Coimbatore, Tamil Nadu',
      admissionDate: '2026-06-05',
      monthlyFee: 2800,
      batchId: 'batch_evening_10',
      batchName: 'Morning & Evening Scholars (Std 10)',
      subjects: ['English', 'Tamil', 'Mathematics', 'Science', 'Social Science'],
      accountStatus: 'active',
      userId: 'usr_std_aarav',
      pendingProfileUpdate: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'std_vt_2602',
      admissionId: 'VT-2026-002',
      fullName: 'Ananya Sundaram',
      dob: '2009-09-22',
      age: 17,
      gender: 'Female',
      standard: 'Standard 12',
      schoolName: 'PSG Sarvajana Higher Secondary School',
      parentName: 'Meenakshi Sundaram',
      parentPhone: '94431 77812',
      studentPhone: '94431 77813',
      email: 'ananya.vt2602@vinayagatuition.com',
      address: 'Coimbatore, Tamil Nadu',
      admissionDate: '2026-06-08',
      monthlyFee: 4000,
      batchId: 'batch_stem_12',
      batchName: 'Board Excellence Batch (Std 12)',
      subjects: ['English', 'Mathematics', 'Physics', 'Chemistry', 'Computer Science'],
      accountStatus: 'active',
      userId: 'usr_std_ananya',
      pendingProfileUpdate: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'std_vt_2603',
      admissionId: 'VT-2026-003',
      fullName: 'Rohan Venkatesh',
      dob: '2013-02-11',
      age: 13,
      gender: 'Male',
      standard: 'Standard 8',
      schoolName: 'National Model Matriculation School',
      parentName: 'Venkatesh Raman',
      parentPhone: '97894 22105',
      email: 'rohan.vt2603@vinayagatuition.com',
      address: 'Coimbatore, Tamil Nadu',
      admissionDate: '2026-07-01',
      monthlyFee: 2000,
      batchId: 'batch_foundation_8',
      batchName: 'Foundation Batch (Std 8)',
      subjects: ['English', 'Tamil', 'Mathematics', 'Science', 'Social Science'],
      accountStatus: 'active',
      pendingProfileUpdate: null,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'std_vt_2604',
      admissionId: 'VT-2026-004',
      fullName: 'Harini Balasubramanian',
      dob: '2011-11-03',
      age: 15,
      gender: 'Female',
      standard: 'Standard 10',
      schoolName: 'Avila Convent Matriculation School',
      parentName: 'Balasubramanian K',
      parentPhone: '99440 51208',
      email: 'harini.vt2604@vinayagatuition.com',
      address: 'Coimbatore, Tamil Nadu',
      admissionDate: now.slice(0, 10),
      monthlyFee: 2800,
      batchId: 'batch_evening_10',
      batchName: 'Morning & Evening Scholars (Std 10)',
      subjects: ['English', 'Tamil', 'Mathematics', 'Science', 'Social Science'],
      accountStatus: 'pending',
      pendingProfileUpdate: null,
      createdAt: now,
      updatedAt: now,
    },
  ];

  const attendance: AttendanceRecord[] = [
    {
      id: 'att_1',
      studentId: 'std_vt_2601',
      admissionId: 'VT-2026-001',
      studentName: 'Aarav Krishnan',
      standard: 'Standard 10',
      batchId: 'batch_evening_10',
      date: twoDaysAgo,
      status: 'present',
      remarks: 'Completed algebra worksheet early',
      markedBy: 'DIVYABHARATHI MAHENDRAN',
      updatedAt: now,
    },
    {
      id: 'att_2',
      studentId: 'std_vt_2601',
      admissionId: 'VT-2026-001',
      studentName: 'Aarav Krishnan',
      standard: 'Standard 10',
      batchId: 'batch_evening_10',
      date: yesterday,
      status: 'present',
      markedBy: 'DIVYABHARATHI MAHENDRAN',
      updatedAt: now,
    },
    {
      id: 'att_3',
      studentId: 'std_vt_2601',
      admissionId: 'VT-2026-001',
      studentName: 'Aarav Krishnan',
      standard: 'Standard 10',
      batchId: 'batch_evening_10',
      date: today,
      status: 'present',
      markedBy: 'DIVYABHARATHI MAHENDRAN',
      updatedAt: now,
    },
    {
      id: 'att_4',
      studentId: 'std_vt_2602',
      admissionId: 'VT-2026-002',
      studentName: 'Ananya Sundaram',
      standard: 'Standard 12',
      batchId: 'batch_stem_12',
      date: twoDaysAgo,
      status: 'present',
      markedBy: 'DIVYABHARATHI MAHENDRAN',
      updatedAt: now,
    },
    {
      id: 'att_5',
      studentId: 'std_vt_2602',
      admissionId: 'VT-2026-002',
      studentName: 'Ananya Sundaram',
      standard: 'Standard 12',
      batchId: 'batch_stem_12',
      date: yesterday,
      status: 'late',
      remarks: 'Arrived 10 mins after school bus delay',
      markedBy: 'DIVYABHARATHI MAHENDRAN',
      updatedAt: now,
    },
    {
      id: 'att_6',
      studentId: 'std_vt_2602',
      admissionId: 'VT-2026-002',
      studentName: 'Ananya Sundaram',
      standard: 'Standard 12',
      batchId: 'batch_stem_12',
      date: today,
      status: 'present',
      markedBy: 'DIVYABHARATHI MAHENDRAN',
      updatedAt: now,
    },
    {
      id: 'att_7',
      studentId: 'std_vt_2603',
      admissionId: 'VT-2026-003',
      studentName: 'Rohan Venkatesh',
      standard: 'Standard 8',
      batchId: 'batch_foundation_8',
      date: today,
      status: 'absent',
      remarks: 'Family function informed by guardian',
      markedBy: 'Karthik Subramanian',
      updatedAt: now,
    },
  ];

  const exams: Exam[] = [
    {
      id: 'exm_midterm_10_math',
      name: 'Unit Test I — Trigonometry & Quadratic Equations',
      standard: 'Standard 10',
      subject: 'Mathematics',
      examDate: yesterday,
      maxMarks: 100,
      passMarks: 35,
      createdBy: 'DIVYABHARATHI MAHENDRAN',
      createdAt: now,
    },
    {
      id: 'exm_midterm_10_sci',
      name: 'Unit Test I — Optics & Chemical Reactions',
      standard: 'Standard 10',
      subject: 'Science',
      examDate: twoDaysAgo,
      maxMarks: 100,
      passMarks: 35,
      createdBy: 'DIVYABHARATHI MAHENDRAN',
      createdAt: now,
    },
    {
      id: 'exm_midterm_12_phy',
      name: 'Monthly Assessment — Electrostatics',
      standard: 'Standard 12',
      subject: 'Physics',
      examDate: yesterday,
      maxMarks: 100,
      passMarks: 35,
      createdBy: 'DIVYABHARATHI MAHENDRAN',
      createdAt: now,
    },
  ];

  const marks: MarkRecord[] = [
    {
      id: 'mrk_1',
      examId: 'exm_midterm_10_math',
      examName: 'Unit Test I — Trigonometry & Quadratic Equations',
      examDate: yesterday,
      studentId: 'std_vt_2601',
      admissionId: 'VT-2026-001',
      studentName: 'Aarav Krishnan',
      standard: 'Standard 10',
      subject: 'Mathematics',
      marksObtained: 92,
      maxMarks: 100,
      percentage: 92,
      grade: 'A+',
      remarks: 'Excellent problem-solving speed and clear steps.',
      updatedBy: 'DIVYABHARATHI MAHENDRAN',
      updatedAt: now,
    },
    {
      id: 'mrk_2',
      examId: 'exm_midterm_10_sci',
      examName: 'Unit Test I — Optics & Chemical Reactions',
      examDate: twoDaysAgo,
      studentId: 'std_vt_2601',
      admissionId: 'VT-2026-001',
      studentName: 'Aarav Krishnan',
      standard: 'Standard 10',
      subject: 'Science',
      marksObtained: 86,
      maxMarks: 100,
      percentage: 86,
      grade: 'A',
      remarks: 'Good diagrams; practice balancing redox equations.',
      updatedBy: 'Karthik Subramanian',
      updatedAt: now,
    },
    {
      id: 'mrk_3',
      examId: 'exm_midterm_12_phy',
      examName: 'Monthly Assessment — Electrostatics',
      examDate: yesterday,
      studentId: 'std_vt_2602',
      admissionId: 'VT-2026-002',
      studentName: 'Ananya Sundaram',
      standard: 'Standard 12',
      subject: 'Physics',
      marksObtained: 95,
      maxMarks: 100,
      percentage: 95,
      grade: 'A+',
      remarks: 'Top scorer in Electrostatics derivations.',
      updatedBy: 'DIVYABHARATHI MAHENDRAN',
      updatedAt: now,
    },
  ];

  const payments: PaymentTransaction[] = [
    {
      id: 'pay_demo_1001',
      studentId: 'std_vt_2601',
      admissionId: 'VT-2026-001',
      studentName: 'Aarav Krishnan',
      standard: 'Standard 10',
      parentName: 'Krishnan Natarajan',
      totalFee: 2800,
      amount: 1400,
      remainingBalance: 1400,
      method: 'Google Pay',
      status: 'verified',
      razorpayOrderId: 'order_demo_vt_1001',
      razorpayPaymentId: 'pay_demo_gpay_1001',
      receiptNumber: 'VT-RCP-2026-1001',
      feeMonth: monthLabel,
      isDemo: false,
      paidAt: yesterday,
    },
    {
      id: 'pay_demo_1002',
      studentId: 'std_vt_2602',
      admissionId: 'VT-2026-002',
      studentName: 'Ananya Sundaram',
      standard: 'Standard 12',
      parentName: 'Meenakshi Sundaram',
      totalFee: 4000,
      amount: 4000,
      remainingBalance: 0,
      method: 'UPI',
      status: 'verified',
      razorpayOrderId: 'order_demo_vt_1002',
      razorpayPaymentId: 'pay_demo_upi_1002',
      receiptNumber: 'VT-RCP-2026-1002',
      feeMonth: monthLabel,
      isDemo: false,
      paidAt: twoDaysAgo,
    },
  ];

  const receipts: Receipt[] = [
    {
      id: 'rcp_demo_1001',
      receiptNumber: 'VT-RCP-2026-1001',
      paymentId: 'pay_demo_1001',
      studentId: 'std_vt_2601',
      admissionId: 'VT-2026-001',
      studentName: 'Aarav Krishnan',
      standard: 'Standard 10',
      parentName: 'Krishnan Natarajan',
      paidAt: yesterday,
      totalFee: 2800,
      amountPaid: 1400,
      remainingBalance: 1400,
      method: 'Google Pay',
      transactionId: 'pay_demo_gpay_1001',
      status: 'VERIFIED',
      feeMonth: monthLabel,
      isDemo: false,
    },
    {
      id: 'rcp_demo_1002',
      receiptNumber: 'VT-RCP-2026-1002',
      paymentId: 'pay_demo_1002',
      studentId: 'std_vt_2602',
      admissionId: 'VT-2026-002',
      studentName: 'Ananya Sundaram',
      standard: 'Standard 12',
      parentName: 'Meenakshi Sundaram',
      paidAt: twoDaysAgo,
      totalFee: 4000,
      amountPaid: 4000,
      remainingBalance: 0,
      method: 'UPI',
      transactionId: 'pay_demo_upi_1002',
      status: 'VERIFIED',
      feeMonth: monthLabel,
      isDemo: false,
    },
  ];

  const notifications: NotificationItem[] = [
    {
      id: 'notif_1',
      recipientUid: 'usr_std_aarav',
      recipientRole: 'student',
      studentId: 'std_vt_2601',
      title: 'Mathematics Unit Test Result Published',
      message: 'You scored 92/100 (Grade A+) in Unit Test I — Trigonometry & Quadratic Equations.',
      category: 'marks',
      read: false,
      createdAt: now,
    },
  ];

  const announcements: Announcement[] = [
    {
      id: 'ann_1',
      title: 'Weekly Saturday Doubt-Clearing & Revision Clinic',
      message: 'Special revision session for Standard 10 & 12 Mathematics and Physics this Saturday from 9:30 AM to 12:00 PM.',
      targetScope: 'all',
      createdBy: 'DIVYABHARATHI MAHENDRAN',
      createdAt: now,
    },
  ];

  return {
    adminClaimed: false,
    users,
    students,
    classes,
    batches,
    attendance,
    exams,
    marks,
    payments,
    receipts,
    notifications,
    announcements,
    inquiries: [],
    pendingOrders: [],
    settings: {
      centerName: 'VINAYAGA TUITION',
      administratorName: 'DIVYABHARATHI MAHENDRAN',
      designation: 'Tuition Teacher & Administrator',
      tagline: 'Learn • Grow • Excel',
      phone: '95971 68863',
      whatsappNumber: '919597168863',
      officialEmail: 'darsin.2501028@srec.ac.in',
      website: 'www.vinayagatuition.com',
      address: 'Address configurable in Admin Settings (Coimbatore, Tamil Nadu)',
      dueDayOfMonth: 10,
      gstEnabled: false,
      gstRate: 0,
      demoMode: false,
      whatsappConfigured: Boolean(process.env.WHATSAPP_API_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID),
      razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
      emailConfigured: isEmailConfigured(),
      updatedAt: now,
    },
    receiptCounter: 1002,
    admissionCounter: 4,
  };
}

class ConcurrentStore {
  private state: DatabaseState;
  private writeQueue: Promise<void> = Promise.resolve();

  constructor() {
    this.state = this.loadFromDiskOrSeed();
  }

  private loadFromDiskOrSeed(): DatabaseState {
    try {
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf8');
        const parsed = JSON.parse(raw) as DatabaseState & { feedback?: unknown };
        if (parsed && Array.isArray(parsed.users) && Array.isArray(parsed.students)) {
          // Preserve existing Admin, Staff, Student, Attendance, Marks, Payments, Receipts, Inquiries
          // Remove deprecated parent-role portal logins while retaining guardian fields on Student records
          parsed.users = parsed.users
            .filter((u) => (u.role as string) !== 'parent')
            .map((u) => {
              const copy = { ...u } as StoredUserRecord & { twoFactorEnabled?: boolean; totpSecret?: string };
              delete copy.twoFactorEnabled;
              delete copy.totpSecret;
              if (!copy.authProvider) copy.authProvider = 'local';
              return copy;
            });

          parsed.students = parsed.students.map((s) => {
            const copy = { ...s } as Student & { parentUserId?: string };
            delete copy.parentUserId;
            return copy;
          });

          parsed.notifications = (parsed.notifications || []).filter(
            (n) => (n.recipientRole as string) !== 'parent'
          );

          parsed.announcements = (parsed.announcements || []).map((a) => {
            if ((a.targetScope as string) === 'parents') {
              return { ...a, targetScope: 'all' as const };
            }
            return a;
          });

          if ('feedback' in parsed) {
            delete parsed.feedback;
          }

          if (!parsed.settings.officialEmail || parsed.settings.officialEmail === 'admin@vinayagatuition.in') {
            parsed.settings.officialEmail = 'darsin.2501028@srec.ac.in';
          }
          if (!parsed.settings.website) {
            parsed.settings.website = 'www.vinayagatuition.com';
          }
          if (
            !parsed.settings.address ||
            parsed.settings.address.includes('(Configurable in Admin Settings)')
          ) {
            parsed.settings.address = 'Address configurable in Admin Settings (Coimbatore, Tamil Nadu)';
          }
          parsed.settings.demoMode = false;
          parsed.settings.whatsappConfigured = Boolean(
            process.env.WHATSAPP_API_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
          );
          parsed.settings.razorpayConfigured = Boolean(
            process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET
          );
          parsed.settings.emailConfigured = isEmailConfigured();

          // Admin claimed only when a non-demo administrator exists or ADMIN_PASSCODE env is set
          parsed.adminClaimed =
            parsed.users.some((u) => u.role === 'admin' && !u.isDemo) ||
            Boolean(process.env.ADMIN_PASSCODE);

          this.atomicFlushSync(parsed);
          return parsed;
        }
      }
    } catch (err) {
      console.error('Failed to read store from disk, creating fresh seed:', err);
    }
    const seeded = createSeededState();
    this.atomicFlushSync(seeded);
    return seeded;
  }

  private atomicFlushSync(snapshot: DatabaseState) {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpFile = `${DB_FILE}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpFile, JSON.stringify(snapshot, null, 2), 'utf8');
    fs.renameSync(tmpFile, DB_FILE);
  }

  // Serialized FIFO write mutex so concurrent logins, marks, attendance, or payments NEVER overwrite each other
  async mutate<T>(fn: (state: DatabaseState) => T | Promise<T>): Promise<T> {
    let release!: () => void;
    const prev = this.writeQueue;
    this.writeQueue = new Promise<void>((res) => {
      release = res;
    });
    await prev;
    try {
      const result = await fn(this.state);
      this.atomicFlushSync(this.state);
      return result;
    } finally {
      release();
    }
  }

  read(): DatabaseState {
    return this.state;
  }
}

export const store = new ConcurrentStore();

export function calculateGrade(pct: number): string {
  if (pct >= 90) return 'A+';
  if (pct >= 80) return 'A';
  if (pct >= 70) return 'B+';
  if (pct >= 60) return 'B';
  if (pct >= 50) return 'C';
  if (pct >= 35) return 'D';
  return 'F';
}

export function sanitizeUser(u: StoredUserRecord): UserAccount {
  const { passwordHash: _ph, resetCode: _rc, resetExpiresAt: _re, ...safe } = u;
  return safe;
}
