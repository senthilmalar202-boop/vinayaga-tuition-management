export type UserRole = 'admin' | 'staff' | 'student';

export interface UserAccount {
  uid: string;
  email: string;
  role: UserRole;
  displayName: string;
  linkedStudentIds: string[];
  authProvider?: 'local' | 'google';
  mustChangePassword?: boolean;
  accountStatus: 'active' | 'inactive' | 'pending';
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Student {
  id: string;
  admissionId: string;
  fullName: string;
  dob: string;
  age: number;
  gender?: string;
  standard: string;
  schoolName: string;
  parentName: string;
  parentPhone: string;
  studentPhone?: string;
  email?: string;
  address: string;
  admissionDate: string;
  monthlyFee: number;
  batchId: string;
  batchName: string;
  subjects: string[];
  accountStatus: 'active' | 'pending' | 'inactive';
  userId?: string;
  pendingProfileUpdate?: {
    studentPhone?: string;
    address?: string;
    email?: string;
    requestedAt: string;
  } | null;
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ClassConfig {
  id: string;
  standard: string;
  monthlyFee: number;
  subjects: string[];
  updatedAt: string;
}

export interface Batch {
  id: string;
  name: string;
  standard: string;
  timing: string;
  teacherName: string;
  capacity: number;
  createdAt: string;
}

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export interface AttendanceRecord {
  id: string;
  studentId: string;
  admissionId: string;
  studentName: string;
  standard: string;
  batchId: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  remarks?: string;
  markedBy: string;
  updatedAt: string;
}

export interface Exam {
  id: string;
  name: string;
  standard: string;
  subject: string;
  examDate: string;
  maxMarks: number;
  passMarks: number;
  createdBy: string;
  createdAt: string;
}

export interface MarkRecord {
  id: string;
  examId: string;
  examName: string;
  examDate: string;
  studentId: string;
  admissionId: string;
  studentName: string;
  standard: string;
  subject: string;
  marksObtained: number;
  maxMarks: number;
  percentage: number;
  grade: string;
  remarks?: string;
  updatedBy: string;
  updatedAt: string;
}

export type PaymentMethod =
  | 'UPI'
  | 'Google Pay'
  | 'PhonePe'
  | 'Paytm'
  | 'Debit Card'
  | 'Credit Card'
  | 'Net Banking'
  | 'Amount Received in Hand';

export interface PaymentTransaction {
  id: string;
  studentId: string;
  admissionId: string;
  studentName: string;
  standard: string;
  parentName: string;
  totalFee: number;
  amount: number;
  remainingBalance: number;
  method: PaymentMethod;
  status: 'verified' | 'pending' | 'failed';
  razorpayOrderId: string;
  razorpayPaymentId: string;
  receiptNumber: string;
  feeMonth: string;
  isDemo: boolean;
  paidAt: string;
}

export interface Receipt {
  id: string;
  receiptNumber: string;
  paymentId: string;
  studentId: string;
  admissionId: string;
  studentName: string;
  standard: string;
  parentName: string;
  paidAt: string;
  totalFee: number;
  amountPaid: number;
  remainingBalance: number;
  method: PaymentMethod;
  transactionId: string;
  status: 'VERIFIED' | 'DEMO VERIFIED';
  feeMonth: string;
  gstAmount?: number;
  isDemo: boolean;
}

export interface NotificationItem {
  id: string;
  recipientUid: string;
  recipientRole: UserRole;
  studentId?: string;
  title: string;
  message: string;
  category: 'payment' | 'attendance' | 'marks' | 'announcement' | 'admission' | 'system';
  read: boolean;
  createdAt: string;
}

export interface Announcement {
  id: string;
  title: string;
  message: string;
  targetScope: 'all' | 'students' | 'standard' | 'student';
  targetStandard?: string;
  targetStudentId?: string;
  createdBy: string;
  whatsappAttempted?: boolean;
  whatsappStatus?: string;
  createdAt: string;
}

export interface ContactInquiry {
  id: string;
  name: string;
  phone: string;
  email?: string;
  studentStandard?: string;
  message: string;
  createdAt: string;
}

export interface CenterSettings {
  centerName: string;
  administratorName: string;
  designation: string;
  tagline: string;
  phone: string;
  whatsappNumber: string;
  officialEmail: string;
  website: string;
  address: string;
  dueDayOfMonth: number;
  gstEnabled: boolean;
  gstRate: number;
  demoMode: boolean;
  whatsappConfigured: boolean;
  razorpayConfigured: boolean;
  emailConfigured?: boolean;
  updatedAt: string;
}
