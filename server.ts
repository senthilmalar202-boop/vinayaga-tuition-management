import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  hashPassword,
  signDemoPaymentChallenge,
  signSessionToken,
  SlidingWindowRateLimiter,
  verifyDemoPaymentChallenge,
  verifyPassword,
  verifySessionToken,
  type SessionPayload,
} from './server/crypto.ts';
import { isEmailConfigured, sendAdminInquiryEmail } from './server/email.ts';
import { calculateGrade, sanitizeUser, store, type StoredUserRecord } from './server/store.ts';
import { realtimeHub } from './server/ws.ts';
import type {
  Announcement,
  AttendanceRecord,
  AttendanceStatus,
  Batch,
  CenterSettings,
  Exam,
  MarkRecord,
  NotificationItem,
  PaymentMethod,
  PaymentTransaction,
  Receipt,
  Student,
  UserRole,
} from './src/types.ts';

interface AuthRequest extends Request {
  sessionUser?: SessionPayload;
  account?: StoredUserRecord;
}

const authLimiter = new SlidingWindowRateLimiter(60_000, 40);
const paymentLimiter = new SlidingWindowRateLimiter(60_000, 25);

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALLOWED_ROLES: UserRole[] = ['admin', 'staff', 'student'];

// Cache Google public X509 certificates for verifying Firebase & Google OAuth ID tokens cryptographically
let cachedFirebaseCerts: { certs: Record<string, string>; expiresAt: number } | null = null;
let cachedOAuthCerts: { certs: Record<string, string>; expiresAt: number } | null = null;

async function fetchCertForKid(
  url: string,
  kid: string,
  cacheRef: 'firebase' | 'oauth'
): Promise<string | null> {
  const existing = cacheRef === 'firebase' ? cachedFirebaseCerts : cachedOAuthCerts;
  if (existing && existing.expiresAt > Date.now() && existing.certs[kid]) {
    return existing.certs[kid];
  }
  const resp = await fetch(url);
  if (!resp.ok) return null;
  const certs = (await resp.json()) as Record<string, string>;
  const nextCache = { certs, expiresAt: Date.now() + 3600_000 };
  if (cacheRef === 'firebase') cachedFirebaseCerts = nextCache;
  else cachedOAuthCerts = nextCache;
  return certs[kid] || null;
}

async function verifyGoogleOrFirebaseIdToken(
  idToken: string
): Promise<{ uid: string; email: string; name?: string; email_verified: boolean } | null> {
  try {
    const parts = idToken.split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
      kid?: string;
      alg?: string;
    };
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };

    if (header.alg !== 'RS256' || !header.kid || !payload.sub || !payload.exp) {
      return null;
    }
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp <= now) {
      return null;
    }

    const isFirebaseIssuer = payload.iss === `https://securetoken.google.com/${firebaseConfig.projectId}`;
    const isGoogleOAuthIssuer =
      payload.iss === 'https://accounts.google.com' || payload.iss === 'accounts.google.com';

    let certUrl: string;
    let cacheRef: 'firebase' | 'oauth';

    if (isFirebaseIssuer) {
      if (payload.aud !== firebaseConfig.projectId) return null;
      certUrl = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
      cacheRef = 'firebase';
    } else if (isGoogleOAuthIssuer) {
      const allowedAuds = [process.env.GOOGLE_CLIENT_ID, firebaseConfig.oAuthClientId].filter(Boolean);
      if (allowedAuds.length > 0 && (!payload.aud || !allowedAuds.includes(payload.aud))) {
        return null;
      }
      certUrl = 'https://www.googleapis.com/oauth2/v1/certs';
      cacheRef = 'oauth';
    } else {
      return null;
    }

    const cert = await fetchCertForKid(certUrl, header.kid, cacheRef);
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${parts[0]}.${parts[1]}`);
    const valid = verifier.verify(cert, Buffer.from(parts[2], 'base64url'));
    if (!valid || !payload.email) return null;

    return {
      uid: payload.sub,
      email: payload.email,
      name: payload.name,
      email_verified: Boolean(payload.email_verified),
    };
  } catch (err) {
    console.error('Google token verification failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

function getClientKey(req: Request): string {
  return (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || 'unknown';
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    return res.status(401).json({ error: 'Session expired or invalid' });
  }
  const user = store.read().users.find((u) => u.uid === payload.uid);
  if (!user || !ALLOWED_ROLES.includes(user.role) || user.accountStatus !== 'active') {
    return res.status(403).json({ error: 'Account is inactive or not authorized' });
  }
  req.sessionUser = payload;
  req.account = user;
  next();
}

function requireRoles(...roles: UserRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.account || !roles.includes(req.account.role)) {
      return res.status(403).json({ error: 'Access denied for your role' });
    }
    next();
  };
}

function canAccessStudent(user: StoredUserRecord, student: Student): boolean {
  if (user.role === 'admin' || user.role === 'staff') return true;
  if (user.role === 'student') {
    return user.linkedStudentIds.includes(student.id) || student.userId === user.uid;
  }
  return false;
}

function pushNotification(
  recipientUid: string,
  recipientRole: UserRole,
  title: string,
  message: string,
  category: NotificationItem['category'],
  studentId?: string
): NotificationItem {
  const item: NotificationItem = {
    id: `ntf_${crypto.randomBytes(6).toString('hex')}`,
    recipientUid,
    recipientRole,
    studentId,
    title,
    message,
    category,
    read: false,
    createdAt: new Date().toISOString(),
  };
  store.read().notifications.unshift(item);
  if (store.read().notifications.length > 500) {
    store.read().notifications.length = 500;
  }
  realtimeHub.sendToUser(recipientUid, 'notification:new', item);
  return item;
}

function notifyStudent(
  student: Student,
  title: string,
  message: string,
  category: NotificationItem['category']
) {
  if (student.userId) {
    pushNotification(student.userId, 'student', title, message, category, student.id);
  }
}

async function sendOptionalWhatsApp(phone: string, text: string): Promise<{ attempted: boolean; status: string }> {
  const token = process.env.WHATSAPP_API_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!token || !phoneId) {
    return { attempted: false, status: 'WhatsApp Business API not configured (in-app alert sent)' };
  }
  const cleanPhone = phone.replace(/[^0-9]/g, '');
  const formatted = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  try {
    const resp = await fetch(`https://graph.facebook.com/v19.0/${phoneId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: formatted,
        type: 'text',
        text: { body: text },
      }),
    });
    if (!resp.ok) {
      return { attempted: true, status: `WhatsApp API error (${resp.status})` };
    }
    return { attempted: true, status: 'Delivered via WhatsApp Business Cloud API' };
  } catch {
    return { attempted: true, status: 'WhatsApp API request failed' };
  }
}

function parsePositiveInt(val: unknown, fallback = 0): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  // Raw body capture for Razorpay webhook signature verification
  app.use('/api/payments/webhook', express.raw({ type: 'application/json' }));
  app.use(express.json({ limit: '1mb' }));

  // Public site info & settings (non-sensitive)
  app.get('/api/public/info', (_req, res) => {
    const state = store.read();
    res.json({
      settings: state.settings,
      classes: state.classes.map((c) => ({
        id: c.id,
        standard: c.standard,
        monthlyFee: c.monthlyFee,
        subjects: c.subjects,
      })),
      batches: state.batches,
      stats: {
        activeStudents: state.students.filter((s) => s.accountStatus === 'active').length,
        standardsCount: state.classes.length,
        batchesCount: state.batches.length,
      },
      adminClaimed:
        state.users.some((u) => u.role === 'admin' && !u.isDemo) ||
        Boolean(process.env.ADMIN_PASSCODE),
      googleAuthConfigured: Boolean(
        firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId
      ),
    });
  });

  // Google Auth configuration status (no secrets exposed)
  app.get('/api/auth/google/status', (_req, res) => {
    const firebaseReady = Boolean(
      firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId
    );
    const oauthReady = Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
    );
    res.json({
      configured: firebaseReady || oauthReady,
      provider: firebaseReady ? 'firebase' : oauthReady ? 'oauth2' : 'none',
      message:
        firebaseReady || oauthReady
          ? 'Google Sign-In is configured and ready.'
          : 'Google Sign-In credentials are not configured on this server.',
    });
  });

  // First-run Admin Claim (if ADMIN_PASSCODE unset and no non-demo admin claimed yet)
  app.post('/api/auth/claim-admin', async (req, res) => {
    if (!authLimiter.allow(getClientKey(req))) {
      return res.status(429).json({ error: 'Too many requests. Please wait a minute.' });
    }
    const { email, password } = req.body as {
      email?: string;
      password?: string;
    };
    if (!email || !EMAIL_REGEX.test(email.trim()) || !password || password.length < 8) {
      return res.status(400).json({ error: 'Valid email and password (min 8 characters) required.' });
    }
    if (process.env.ADMIN_PASSCODE) {
      return res.status(409).json({ error: 'Admin passcode is managed by environment secret.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    try {
      const adminUser = await store.mutate((state) => {
        const existingRealAdmin = state.users.find((u) => u.role === 'admin' && !u.isDemo);
        if (existingRealAdmin) {
          throw new Error('ALREADY_CLAIMED');
        }
        const now = new Date().toISOString();
        const userRec: StoredUserRecord = {
          uid: `usr_admin_${crypto.randomBytes(4).toString('hex')}`,
          email: cleanEmail,
          role: 'admin',
          displayName: 'DIVYABHARATHI MAHENDRAN',
          linkedStudentIds: [],
          authProvider: 'local',
          accountStatus: 'active',
          isDemo: false,
          passwordHash: hashPassword(password),
          createdAt: now,
          updatedAt: now,
        };
        state.users.unshift(userRec);
        state.adminClaimed = true;
        return userRec;
      });
      const token = signSessionToken({
        uid: adminUser.uid,
        email: adminUser.email,
        role: adminUser.role,
        displayName: adminUser.displayName,
      });
      res.status(201).json({
        token,
        user: sanitizeUser(adminUser),
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'ALREADY_CLAIMED') {
        return res.status(409).json({ error: 'Administrator account has already been claimed.' });
      }
      res.status(500).json({ error: 'Failed to claim administrator account.' });
    }
  });

  // Portal Login: Email + Password (scrypt verified; no 2FA step)
  app.post('/api/auth/login', async (req, res) => {
    if (!authLimiter.allow(getClientKey(req))) {
      return res.status(429).json({ error: 'Too many login attempts. Please wait a minute.' });
    }
    const { email, password, role } = req.body as {
      email?: string;
      password?: string;
      role?: UserRole | string;
    };
    if (!email || !password) {
      return res.status(400).json({ error: 'Mail ID and password are required.' });
    }
    if (role && !ALLOWED_ROLES.includes(role as UserRole)) {
      return res.status(400).json({ error: 'Please select Admin, Staff, or Student portal.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    const state = store.read();

    // Check env ADMIN_PASSCODE override for admin login
    if (
      role === 'admin' &&
      process.env.ADMIN_PASSCODE &&
      password === process.env.ADMIN_PASSCODE
    ) {
      let admin = state.users.find((u) => u.role === 'admin' && !u.isDemo);
      if (!admin) {
        const now = new Date().toISOString();
        admin = await store.mutate((s) => {
          const rec: StoredUserRecord = {
            uid: 'usr_admin_env',
            email: cleanEmail,
            role: 'admin',
            displayName: 'DIVYABHARATHI MAHENDRAN',
            linkedStudentIds: [],
            authProvider: 'local',
            accountStatus: 'active',
            isDemo: false,
            passwordHash: hashPassword(password),
            createdAt: now,
            updatedAt: now,
          };
          s.users.unshift(rec);
          s.adminClaimed = true;
          return rec;
        });
      }
      const token = signSessionToken({
        uid: admin.uid,
        email: admin.email,
        role: admin.role,
        displayName: admin.displayName,
      });
      return res.json({ token, user: sanitizeUser(admin) });
    }

    const user = state.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (!user) {
      return res.status(401).json({ error: 'Invalid Mail ID or password.' });
    }
    if (user.authProvider === 'google' || !user.passwordHash) {
      return res.status(400).json({
        error: 'This account uses Google Sign-In. Please click "Sign in with Google" to continue.',
      });
    }
    if (!verifyPassword(password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid Mail ID or password.' });
    }
    if (role && user.role !== role) {
      return res.status(403).json({
        error: `This account belongs to the ${user.role.toUpperCase()} portal. Please switch to the ${user.role} tab.`,
      });
    }
    if (user.accountStatus === 'pending') {
      return res.status(403).json({ error: 'Your admission is awaiting approval from DIVYABHARATHI MAHENDRAN.' });
    }
    if (user.accountStatus !== 'active') {
      return res.status(403).json({ error: 'Account is deactivated. Contact DIVYABHARATHI MAHENDRAN (95971 68863).' });
    }

    const token = signSessionToken({
      uid: user.uid,
      email: user.email,
      role: user.role,
      displayName: user.displayName,
    });
    res.json({ token, user: sanitizeUser(user) });
  });

  // Google Sign-In verification (Firebase / Google OAuth ID token verified cryptographically; NEVER saves Google passwords)
  app.post('/api/auth/google', async (req, res) => {
    if (!authLimiter.allow(getClientKey(req))) {
      return res.status(429).json({ error: 'Too many authentication attempts. Please wait a minute.' });
    }
    const { idToken, role: requestedRole } = req.body as { idToken?: string; role?: string };
    if (!idToken) {
      return res.status(400).json({ error: 'Missing Google authentication token. Please try signing in again.' });
    }
    if (requestedRole && !ALLOWED_ROLES.includes(requestedRole as UserRole)) {
      return res.status(400).json({ error: 'Please select Admin, Staff, or Student portal.' });
    }

    const firebaseReady = Boolean(
      firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId
    );
    if (!firebaseReady && !process.env.GOOGLE_CLIENT_ID) {
      return res.status(503).json({
        error: 'Google OAuth sign-in is not configured on this server. Please contact the administrator.',
      });
    }

    const verified = await verifyGoogleOrFirebaseIdToken(idToken);
    if (!verified) {
      return res.status(401).json({
        error: 'Could not verify your Google sign-in token. Please try again.',
      });
    }
    if (!verified.email_verified) {
      return res.status(401).json({
        error: 'Your Google email address is not verified.',
      });
    }

    const cleanEmail = verified.email.toLowerCase();
    const configuredAdminEmail = (store.read().settings.officialEmail || 'darsin.2501028@srec.ac.in').toLowerCase();
    const isBootstrapAdmin =
      cleanEmail === 'darsin.2501028@srec.ac.in' || cleanEmail === configuredAdminEmail;

    try {
      const user = await store.mutate((state) => {
        let existing = state.users.find((u) => u.email.toLowerCase() === cleanEmail);

        if (existing) {
          if (requestedRole && existing.role !== requestedRole) {
            throw new Error(`ROLE_MISMATCH:${existing.role}`);
          }
          if (existing.accountStatus === 'pending') {
            throw new Error('PENDING');
          }
          if (existing.accountStatus !== 'active') {
            throw new Error('INACTIVE');
          }
          return existing;
        }

        // New Google account sign-in — NEVER store any password in the database
        if (isBootstrapAdmin) {
          if (requestedRole && requestedRole !== 'admin') {
            throw new Error('ROLE_MISMATCH:admin');
          }
          const now = new Date().toISOString();
          existing = {
            uid: verified.uid,
            email: cleanEmail,
            role: 'admin',
            displayName: 'DIVYABHARATHI MAHENDRAN',
            linkedStudentIds: [],
            authProvider: 'google',
            accountStatus: 'active',
            isDemo: false,
            passwordHash: '',
            createdAt: now,
            updatedAt: now,
          };
          state.users.unshift(existing);
          state.adminClaimed = true;
          return existing;
        }

        if (requestedRole === 'admin' || requestedRole === 'staff') {
          throw new Error('PRIVILEGED_NOT_FOUND');
        }

        const linkedStudent = state.students.find((s) => s.email?.toLowerCase() === cleanEmail);
        if (linkedStudent && linkedStudent.accountStatus === 'pending') {
          throw new Error('PENDING');
        }
        if (linkedStudent && linkedStudent.accountStatus === 'inactive') {
          throw new Error('INACTIVE');
        }

        const now = new Date().toISOString();
        existing = {
          uid: verified.uid,
          email: cleanEmail,
          role: 'student',
          displayName: verified.name || linkedStudent?.fullName || cleanEmail.split('@')[0],
          linkedStudentIds: linkedStudent ? [linkedStudent.id] : [],
          authProvider: 'google',
          accountStatus: 'active',
          isDemo: false,
          passwordHash: '',
          createdAt: now,
          updatedAt: now,
        };
        state.users.push(existing);
        if (linkedStudent) {
          linkedStudent.userId = existing.uid;
        }
        return existing;
      });

      const token = signSessionToken({
        uid: user.uid,
        email: user.email,
        role: user.role,
        displayName: user.displayName,
      });
      res.json({ token, user: sanitizeUser(user) });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.startsWith('ROLE_MISMATCH:')) {
        const actualRole = msg.split(':')[1] || 'admin';
        return res.status(403).json({
          error: `This Google account is registered under the ${actualRole.toUpperCase()} portal. Please switch to the ${actualRole} tab.`,
        });
      }
      if (msg === 'PRIVILEGED_NOT_FOUND') {
        return res.status(403).json({
          error: 'Admin and Staff accounts must be provisioned by DIVYABHARATHI MAHENDRAN.',
        });
      }
      if (msg === 'PENDING') {
        return res.status(403).json({ error: 'Your admission is awaiting approval from DIVYABHARATHI MAHENDRAN.' });
      }
      if (msg === 'INACTIVE') {
        return res.status(403).json({ error: 'Account is deactivated. Contact DIVYABHARATHI MAHENDRAN (95971 68863).' });
      }
      res.status(500).json({ error: 'Unable to complete Google Sign-In. Please try again.' });
    }
  });

  // Forgot Password — Request 6-digit recovery code (stored server-side, notified to admin)
  app.post('/api/auth/forgot-password', async (req, res) => {
    if (!authLimiter.allow(getClientKey(req))) {
      return res.status(429).json({ error: 'Too many requests. Try again shortly.' });
    }
    const { email } = req.body as { email?: string };
    if (!email) return res.status(400).json({ error: 'Email is required.' });
    const cleanEmail = email.trim().toLowerCase();
    await store.mutate((state) => {
      const user = state.users.find((u) => u.email.toLowerCase() === cleanEmail);
      if (!user || user.authProvider === 'google') return null;
      const code = String(crypto.randomInt(100000, 999999));
      user.resetCode = code;
      user.resetExpiresAt = Date.now() + 15 * 60_000;
      for (const admin of state.users.filter((a) => a.role === 'admin')) {
        pushNotification(
          admin.uid,
          'admin',
          'Password Reset Requested',
          `${user.displayName} (${user.email}) requested a portal password reset. Verification Code: ${code}`,
          'system'
        );
      }
      return true;
    });
    res.json({
      message:
        'If this Mail ID exists with a local password, a recovery request has been logged. Contact DIVYABHARATHI MAHENDRAN (95971 68863) to receive your verification code.',
    });
  });

  app.post('/api/auth/reset-password', async (req, res) => {
    if (!authLimiter.allow(getClientKey(req))) {
      return res.status(429).json({ error: 'Too many attempts.' });
    }
    const { email, resetCode, newPassword } = req.body as {
      email?: string;
      resetCode?: string;
      newPassword?: string;
    };
    if (!email || !resetCode || !newPassword || newPassword.length < 8) {
      return res.status(400).json({ error: 'Email, 6-digit code, and new password (min 8 chars) are required.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    try {
      await store.mutate((state) => {
        const user = state.users.find((u) => u.email.toLowerCase() === cleanEmail);
        if (!user || !user.resetCode || !user.resetExpiresAt || user.resetExpiresAt < Date.now()) {
          throw new Error('INVALID_OR_EXPIRED');
        }
        if (user.resetCode.length !== resetCode.trim().length) {
          throw new Error('INVALID_OR_EXPIRED');
        }
        if (!crypto.timingSafeEqual(Buffer.from(user.resetCode), Buffer.from(resetCode.trim()))) {
          throw new Error('INVALID_OR_EXPIRED');
        }
        user.passwordHash = hashPassword(newPassword);
        user.authProvider = 'local';
        user.resetCode = undefined;
        user.resetExpiresAt = undefined;
        user.updatedAt = new Date().toISOString();
      });
      res.json({ message: 'Password updated successfully. You may now sign in.' });
    } catch {
      res.status(400).json({ error: 'Invalid or expired reset code.' });
    }
  });

  // Current authenticated profile
  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
    res.json({ user: sanitizeUser(req.account!) });
  });

  // Public Student Admission Form (no portal password field; validates email & saves pending admission)
  app.post('/api/admissions/register', async (req, res) => {
    if (!authLimiter.allow(getClientKey(req))) {
      return res.status(429).json({ error: 'Too many submissions. Please try again shortly.' });
    }
    const body = req.body as {
      fullName?: string;
      dob?: string;
      gender?: string;
      standard?: string;
      schoolName?: string;
      parentName?: string;
      parentPhone?: string;
      studentPhone?: string;
      email?: string;
      address?: string;
      admissionDate?: string;
    };
    if (
      !body.fullName?.trim() ||
      !body.dob ||
      !body.standard ||
      !body.schoolName?.trim() ||
      !body.parentName?.trim() ||
      !body.parentPhone?.trim() ||
      !body.email?.trim() ||
      !body.address?.trim()
    ) {
      return res.status(400).json({ error: 'Please complete all required admission fields including email.' });
    }
    const cleanEmail = body.email.trim().toLowerCase();
    if (!EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const birthDate = new Date(body.dob);
    const age = Number.isNaN(birthDate.getTime())
      ? 14
      : Math.max(4, Math.floor((Date.now() - birthDate.getTime()) / (365.25 * 24 * 60 * 60 * 1000)));

    const student = await store.mutate((state) => {
      state.admissionCounter += 1;
      const num = String(state.admissionCounter).padStart(3, '0');
      const admissionId = `VT-2026-${num}`;
      const cls = state.classes.find((c) => c.standard === body.standard);
      const now = new Date().toISOString();
      const studentId = `std_${crypto.randomBytes(5).toString('hex')}`;

      const rec: Student = {
        id: studentId,
        admissionId,
        fullName: body.fullName!.trim(),
        dob: body.dob!,
        age,
        gender: body.gender?.trim() || undefined,
        standard: body.standard!,
        schoolName: body.schoolName!.trim(),
        parentName: body.parentName!.trim(),
        parentPhone: body.parentPhone!.trim(),
        studentPhone: body.studentPhone?.trim() || undefined,
        email: cleanEmail,
        address: body.address!.trim(),
        admissionDate: body.admissionDate || now.slice(0, 10),
        monthlyFee: cls?.monthlyFee ?? 2000,
        batchId: '',
        batchName: 'Unassigned',
        subjects: cls ? [...cls.subjects] : ['English', 'Mathematics', 'Science'],
        accountStatus: 'pending',
        pendingProfileUpdate: null,
        createdAt: now,
        updatedAt: now,
      };
      state.students.unshift(rec);

      for (const admin of state.users.filter((u) => u.role === 'admin')) {
        pushNotification(
          admin.uid,
          'admin',
          'New Admission Request',
          `${rec.fullName} (${rec.standard}) registered with ID ${rec.admissionId}. Approval required.`,
          'admission',
          rec.id
        );
      }
      realtimeHub.sendToRoles(['admin'], 'admission:created', rec);
      return rec;
    });

    // Optional SMTP notification to Admin Gmail (silently skipped if SMTP is not configured)
    const emailResult = await sendAdminInquiryEmail(
      {
        subject: `New Student Admission Request — ${student.fullName} (${student.admissionId})`,
        heading: 'New Student Admission Submitted',
        details: [
          { label: 'Admission ID', value: student.admissionId },
          { label: 'Student Name', value: student.fullName },
          { label: 'Standard', value: student.standard },
          { label: 'School Name', value: student.schoolName },
          { label: 'Email', value: student.email || '-' },
          { label: 'Guardian Name', value: student.parentName },
          { label: 'Guardian Phone', value: student.parentPhone },
          { label: 'Address', value: student.address },
        ],
      },
      store.read().settings.officialEmail
    );

    res.status(201).json({
      student,
      emailNotificationSent: emailResult.sent,
      message: `Admission submitted with ID ${student.admissionId}. DIVYABHARATHI MAHENDRAN will review and activate the student portal account.`,
    });
  });

  // Public Contact & Admission Inquiry Form + Optional Admin Email Notification
  app.post('/api/public/contact', async (req, res) => {
    if (!authLimiter.allow(getClientKey(req))) {
      return res.status(429).json({ error: 'Too many submissions. Please try again shortly.' });
    }
    const { name, phone, email, studentStandard, message } = req.body as {
      name?: string;
      phone?: string;
      email?: string;
      studentStandard?: string;
      message?: string;
    };
    if (!name?.trim() || !phone?.trim() || !message?.trim()) {
      return res.status(400).json({ error: 'Name, phone number, and message are required.' });
    }
    const cleanEmail = email?.trim();
    if (cleanEmail && !EMAIL_REGEX.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const inquiry = await store.mutate((state) => {
      const rec = {
        id: `inq_${crypto.randomBytes(5).toString('hex')}`,
        name: name.trim(),
        phone: phone.trim(),
        email: cleanEmail || undefined,
        studentStandard: studentStandard?.trim() || undefined,
        message: message.trim(),
        createdAt: new Date().toISOString(),
      };
      state.inquiries.unshift(rec);
      for (const admin of state.users.filter((u) => u.role === 'admin')) {
        pushNotification(
          admin.uid,
          'admin',
          'New Admission / Contact Inquiry',
          `${rec.name} (${rec.phone}): ${rec.message.slice(0, 90)}`,
          'system'
        );
      }
      return rec;
    });

    const emailResult = await sendAdminInquiryEmail(
      {
        subject: `VINAYAGA TUITION Inquiry — ${inquiry.name} (${inquiry.studentStandard || 'General'})`,
        heading: 'New Website Inquiry Received',
        details: [
          { label: 'Name', value: inquiry.name },
          { label: 'Phone', value: inquiry.phone },
          { label: 'Email', value: inquiry.email || 'Not provided' },
          { label: 'Student Standard', value: inquiry.studentStandard || 'Not specified' },
        ],
        messageBody: inquiry.message,
      },
      store.read().settings.officialEmail
    );

    res.status(201).json({
      inquiry,
      emailNotificationSent: emailResult.sent,
    });
  });

  // Role-Scoped Bootstrap Workspace Payload
  app.get('/api/dashboard/workspace', requireAuth, (req: AuthRequest, res) => {
    const user = req.account!;
    const state = store.read();

    if (user.role === 'admin' || user.role === 'staff') {
      const isFullAdmin = user.role === 'admin';
      return res.json({
        user: sanitizeUser(user),
        settings: state.settings,
        students: state.students,
        classes: state.classes,
        batches: state.batches,
        attendance: state.attendance,
        exams: state.exams,
        marks: state.marks,
        payments: isFullAdmin ? state.payments : [],
        receipts: isFullAdmin ? state.receipts : [],
        notifications: state.notifications.filter((n) => n.recipientUid === user.uid),
        announcements: state.announcements,
        inquiries: isFullAdmin ? state.inquiries : [],
        portalUsers: isFullAdmin ? state.users.map(sanitizeUser) : [],
      });
    }

    // Strict Student isolation
    const myStudents = state.students.filter((s) => canAccessStudent(user, s));
    const myIds = new Set(myStudents.map((s) => s.id));
    const myStandards = new Set(myStudents.map((s) => s.standard));

    res.json({
      user: sanitizeUser(user),
      settings: state.settings,
      students: myStudents,
      classes: state.classes.filter((c) => myStandards.has(c.standard)),
      batches: state.batches.filter((b) => myStudents.some((s) => s.batchId === b.id)),
      attendance: state.attendance.filter((a) => myIds.has(a.studentId)),
      exams: state.exams.filter((e) => myStandards.has(e.standard)),
      marks: state.marks.filter((m) => myIds.has(m.studentId)),
      payments: state.payments.filter((p) => myIds.has(p.studentId)),
      receipts: state.receipts.filter((r) => myIds.has(r.studentId)),
      notifications: state.notifications.filter((n) => n.recipientUid === user.uid),
      announcements: state.announcements.filter(
        (a) =>
          a.targetScope === 'all' ||
          a.targetScope === 'students' ||
          (a.targetScope === 'standard' && a.targetStandard && myStandards.has(a.targetStandard)) ||
          (a.targetScope === 'student' && a.targetStudentId && myIds.has(a.targetStudentId))
      ),
      inquiries: [],
      portalUsers: [],
    });
  });

  // Admin: Create Student (+ optional Student portal login account)
  app.post('/api/students', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    const body = req.body as Partial<Student> & {
      studentPortalPassword?: string;
    };
    if (!body.fullName?.trim() || !body.standard || !body.parentName?.trim() || !body.parentPhone?.trim()) {
      return res.status(400).json({ error: 'Student name, standard, guardian name, and phone are required.' });
    }
    const created = await store.mutate((state) => {
      state.admissionCounter += 1;
      const admissionId = body.admissionId?.trim() || `VT-2026-${String(state.admissionCounter).padStart(3, '0')}`;
      const cls = state.classes.find((c) => c.standard === body.standard);
      const batch = state.batches.find((b) => b.id === body.batchId);
      const now = new Date().toISOString();
      const studentId = `std_${crypto.randomBytes(5).toString('hex')}`;
      const studentEmail = (body.email?.trim() || `${admissionId.toLowerCase()}@vinayagatuition.com`).toLowerCase();

      let userId: string | undefined;
      if (body.studentPortalPassword && body.studentPortalPassword.length >= 6) {
        if (!state.users.some((u) => u.email.toLowerCase() === studentEmail)) {
          userId = `usr_${crypto.randomBytes(5).toString('hex')}`;
          state.users.push({
            uid: userId,
            email: studentEmail,
            role: 'student',
            displayName: body.fullName!.trim(),
            linkedStudentIds: [studentId],
            authProvider: 'local',
            accountStatus: 'active',
            passwordHash: hashPassword(body.studentPortalPassword),
            createdAt: now,
            updatedAt: now,
          });
        }
      }

      const birth = body.dob ? new Date(body.dob) : null;
      const computedAge =
        body.age ||
        (birth && !Number.isNaN(birth.getTime())
          ? Math.max(4, Math.floor((Date.now() - birth.getTime()) / (365.25 * 24 * 60 * 60 * 1000)))
          : 14);

      const rec: Student = {
        id: studentId,
        admissionId,
        fullName: body.fullName!.trim(),
        dob: body.dob || '2011-01-01',
        age: computedAge,
        gender: body.gender,
        standard: body.standard!,
        schoolName: body.schoolName?.trim() || 'Not specified',
        parentName: body.parentName!.trim(),
        parentPhone: body.parentPhone!.trim(),
        studentPhone: body.studentPhone?.trim(),
        email: studentEmail,
        address: body.address?.trim() || 'Coimbatore, Tamil Nadu',
        admissionDate: body.admissionDate || now.slice(0, 10),
        monthlyFee: parsePositiveInt(body.monthlyFee, cls?.monthlyFee ?? 2000),
        batchId: batch?.id || '',
        batchName: batch?.name || 'Unassigned',
        subjects: Array.isArray(body.subjects) && body.subjects.length > 0 ? body.subjects : [...(cls?.subjects || [])],
        accountStatus: body.accountStatus || 'active',
        userId,
        pendingProfileUpdate: null,
        createdAt: now,
        updatedAt: now,
      };
      state.students.unshift(rec);
      return rec;
    });
    res.status(201).json({ student: created });
  });

  // Admin: Update Student / Approve Admission / Change Individual Subjects / Approve Profile Request
  app.put('/api/students/:id', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    const id = String(req.params.id);
    const updates = req.body as Partial<Student> & { approveProfileUpdate?: boolean; rejectProfileUpdate?: boolean };
    const updated = await store.mutate((state) => {
      const student = state.students.find((s) => s.id === id);
      if (!student) return null;
      const oldStandard = student.standard;
      if (updates.fullName !== undefined) student.fullName = updates.fullName.trim();
      if (updates.dob !== undefined) student.dob = updates.dob;
      if (updates.age !== undefined) student.age = Number(updates.age);
      if (updates.gender !== undefined) student.gender = updates.gender;
      if (updates.standard !== undefined) student.standard = updates.standard;
      if (updates.schoolName !== undefined) student.schoolName = updates.schoolName;
      if (updates.parentName !== undefined) student.parentName = updates.parentName;
      if (updates.parentPhone !== undefined) student.parentPhone = updates.parentPhone;
      if (updates.studentPhone !== undefined) student.studentPhone = updates.studentPhone;
      if (updates.email !== undefined) student.email = updates.email;
      if (updates.address !== undefined) student.address = updates.address;
      if (updates.admissionDate !== undefined) student.admissionDate = updates.admissionDate;
      if (updates.monthlyFee !== undefined) student.monthlyFee = Number(updates.monthlyFee);
      if (updates.batchId !== undefined) {
        student.batchId = updates.batchId;
        const b = state.batches.find((x) => x.id === updates.batchId);
        student.batchName = b ? b.name : 'Unassigned';
      }
      if (Array.isArray(updates.subjects)) {
        student.subjects = updates.subjects;
      } else if (updates.standard && updates.standard !== oldStandard) {
        const cls = state.classes.find((c) => c.standard === updates.standard);
        if (cls) student.subjects = [...cls.subjects];
      }
      if (updates.accountStatus !== undefined) {
        student.accountStatus = updates.accountStatus;
        if (student.userId) {
          const u = state.users.find((x) => x.uid === student.userId);
          if (u) u.accountStatus = updates.accountStatus;
        }
      }
      if (updates.approveProfileUpdate && student.pendingProfileUpdate) {
        if (student.pendingProfileUpdate.studentPhone) student.studentPhone = student.pendingProfileUpdate.studentPhone;
        if (student.pendingProfileUpdate.address) student.address = student.pendingProfileUpdate.address;
        if (student.pendingProfileUpdate.email) student.email = student.pendingProfileUpdate.email;
        student.pendingProfileUpdate = null;
        notifyStudent(
          student,
          'Profile Update Approved',
          'Your requested profile changes have been approved by DIVYABHARATHI MAHENDRAN.',
          'system'
        );
      } else if (updates.rejectProfileUpdate) {
        student.pendingProfileUpdate = null;
      }
      student.updatedAt = new Date().toISOString();
      if (student.userId) {
        realtimeHub.sendToUser(student.userId, 'student:updated', student);
      }
      return student;
    });
    if (!updated) return res.status(404).json({ error: 'Student not found' });
    res.json({ student: updated });
  });

  app.delete('/api/students/:id', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    const id = String(req.params.id);
    const removed = await store.mutate((state) => {
      const idx = state.students.findIndex((s) => s.id === id);
      if (idx === -1) return false;
      const [removedStudent] = state.students.splice(idx, 1);
      if (removedStudent.userId) {
        const u = state.users.find((x) => x.uid === removedStudent.userId);
        if (u) u.accountStatus = 'inactive';
      }
      return true;
    });
    if (!removed) return res.status(404).json({ error: 'Student not found' });
    res.json({ ok: true });
  });

  // Student portal is strictly view-only
  app.post('/api/students/profile-request', requireAuth, requireRoles('student'), (_req: AuthRequest, res) => {
    res.status(403).json({
      error: 'Student portal is view-only. Contact DIVYABHARATHI MAHENDRAN (95971 68863) for any profile updates.',
    });
  });

  // Admin: Manage Portal Accounts (Staff, Student, Admin — no 2FA, no Parent)
  app.post('/api/admin/portal-accounts', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    const { email, password, role, displayName, studentId } = req.body as {
      email?: string;
      password?: string;
      role?: UserRole | string;
      displayName?: string;
      studentId?: string;
    };
    if (!email?.trim() || !password || password.length < 6 || !role || !displayName?.trim()) {
      return res.status(400).json({ error: 'Email, password (min 6 chars), role, and display name are required.' });
    }
    if (!ALLOWED_ROLES.includes(role as UserRole)) {
      return res.status(400).json({ error: 'Allowed roles are Admin, Staff, and Student.' });
    }
    const cleanEmail = email.trim().toLowerCase();
    try {
      const created = await store.mutate((state) => {
        if (state.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
          throw new Error('EMAIL_EXISTS');
        }
        const now = new Date().toISOString();
        const uid = `usr_${crypto.randomBytes(5).toString('hex')}`;
        const linkedIds: string[] = [];
        if (studentId) {
          const st = state.students.find((s) => s.id === studentId);
          if (st) {
            linkedIds.push(st.id);
            if (role === 'student') st.userId = uid;
          }
        }
        const newUser: StoredUserRecord = {
          uid,
          email: cleanEmail,
          role: role as UserRole,
          displayName: displayName.trim(),
          linkedStudentIds: linkedIds,
          authProvider: 'local',
          accountStatus: 'active',
          passwordHash: hashPassword(password),
          createdAt: now,
          updatedAt: now,
        };
        state.users.push(newUser);
        return sanitizeUser(newUser);
      });
      res.status(201).json({ user: created });
    } catch (err: unknown) {
      if (err instanceof Error && err.message === 'EMAIL_EXISTS') {
        return res.status(409).json({ error: 'An account with this Mail ID already exists.' });
      }
      res.status(500).json({ error: 'Failed to create portal account.' });
    }
  });

  app.put('/api/admin/portal-accounts/:uid', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    const uid = String(req.params.uid);
    const { accountStatus, newPassword, linkedStudentIds } = req.body as {
      accountStatus?: 'active' | 'inactive' | 'pending';
      newPassword?: string;
      linkedStudentIds?: string[];
    };
    const updated = await store.mutate((state) => {
      const u = state.users.find((x) => x.uid === uid);
      if (!u) return null;
      if (accountStatus) u.accountStatus = accountStatus;
      if (newPassword && newPassword.length >= 6) {
        u.passwordHash = hashPassword(newPassword);
        u.authProvider = 'local';
      }
      if (Array.isArray(linkedStudentIds)) {
        u.linkedStudentIds = linkedStudentIds;
        for (const sid of linkedStudentIds) {
          const st = state.students.find((s) => s.id === sid);
          if (st && u.role === 'student') {
            st.userId = u.uid;
          }
        }
      }
      u.updatedAt = new Date().toISOString();
      return sanitizeUser(u);
    });
    if (!updated) return res.status(404).json({ error: 'Account not found' });
    res.json({ user: updated });
  });

  app.delete('/api/admin/portal-accounts/:uid', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    const uid = String(req.params.uid);
    if (uid === req.account!.uid) {
      return res.status(400).json({ error: 'You cannot remove your own currently signed-in administrator account.' });
    }
    const removed = await store.mutate((state) => {
      const idx = state.users.findIndex((x) => x.uid === uid);
      if (idx === -1) return null;
      const [removedUser] = state.users.splice(idx, 1);
      for (const st of state.students) {
        if (st.userId === removedUser.uid) {
          st.userId = undefined;
        }
      }
      return sanitizeUser(removedUser);
    });
    if (!removed) return res.status(404).json({ error: 'Portal account not found.' });
    res.json({ ok: true, user: removed });
  });

  // Admin: Change Standard-wise Fees & Subjects
  app.put('/api/classes/:id', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    const id = String(req.params.id);
    const { monthlyFee, subjects, syncStudentsFee, syncStudentsSubjects } = req.body as {
      monthlyFee?: number;
      subjects?: string[];
      syncStudentsFee?: boolean;
      syncStudentsSubjects?: boolean;
    };
    const updated = await store.mutate((state) => {
      const cls = state.classes.find((c) => c.id === id);
      if (!cls) return null;
      if (monthlyFee !== undefined) cls.monthlyFee = parsePositiveInt(monthlyFee, cls.monthlyFee);
      if (Array.isArray(subjects)) {
        cls.subjects = subjects.map((s) => s.trim()).filter(Boolean);
      }
      cls.updatedAt = new Date().toISOString();

      for (const st of state.students) {
        if (st.standard === cls.standard) {
          if (syncStudentsFee && monthlyFee !== undefined) {
            st.monthlyFee = cls.monthlyFee;
          }
          if (syncStudentsSubjects && Array.isArray(subjects)) {
            st.subjects = [...cls.subjects];
            notifyStudent(
              st,
              `Subjects Updated (${cls.standard})`,
              `Your subject list for ${cls.standard} has been updated to: ${cls.subjects.join(', ')}.`,
              'system'
            );
            if (st.userId) realtimeHub.sendToUser(st.userId, 'subjects:updated', { studentId: st.id, subjects: st.subjects });
          }
        }
      }
      return cls;
    });
    if (!updated) return res.status(404).json({ error: 'Class not found' });
    res.json({ classConfig: updated });
  });

  // Batches CRUD
  app.post('/api/batches', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    const { name, standard, timing, teacherName, capacity } = req.body as Partial<Batch>;
    if (!name?.trim() || !standard || !timing?.trim()) {
      return res.status(400).json({ error: 'Batch name, standard, and timing are required.' });
    }
    const batch = await store.mutate((state) => {
      const b: Batch = {
        id: `batch_${crypto.randomBytes(4).toString('hex')}`,
        name: name.trim(),
        standard,
        timing: timing.trim(),
        teacherName: teacherName?.trim() || 'DIVYABHARATHI MAHENDRAN',
        capacity: parsePositiveInt(capacity, 25),
        createdAt: new Date().toISOString(),
      };
      state.batches.push(b);
      return b;
    });
    res.status(201).json({ batch });
  });

  app.delete('/api/batches/:id', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    const id = String(req.params.id);
    await store.mutate((state) => {
      state.batches = state.batches.filter((b) => b.id !== id);
    });
    res.json({ ok: true });
  });

  // Attendance: Bulk mark / upsert by (studentId, date)
  app.post('/api/attendance/bulk', requireAuth, requireRoles('admin', 'staff'), async (req: AuthRequest, res) => {
    const marker = req.account!;
    const { date, entries } = req.body as {
      date?: string;
      entries?: Array<{ studentId: string; status: AttendanceStatus; remarks?: string }>;
    };
    if (!date || !Array.isArray(entries) || entries.length === 0) {
      return res.status(400).json({ error: 'Date and attendance entries are required.' });
    }
    const saved = await store.mutate((state) => {
      const now = new Date().toISOString();
      const updatedRecords: AttendanceRecord[] = [];
      for (const entry of entries) {
        const st = state.students.find((s) => s.id === entry.studentId);
        if (!st) continue;
        let rec = state.attendance.find((a) => a.studentId === st.id && a.date === date);
        if (rec) {
          rec.status = entry.status;
          rec.remarks = entry.remarks?.trim() || undefined;
          rec.markedBy = marker.displayName;
          rec.updatedAt = now;
        } else {
          rec = {
            id: `att_${crypto.randomBytes(5).toString('hex')}`,
            studentId: st.id,
            admissionId: st.admissionId,
            studentName: st.fullName,
            standard: st.standard,
            batchId: st.batchId,
            date,
            status: entry.status,
            remarks: entry.remarks?.trim() || undefined,
            markedBy: marker.displayName,
            updatedAt: now,
          };
          state.attendance.unshift(rec);
        }
        updatedRecords.push(rec);

        if (entry.status === 'absent' || entry.status === 'late') {
          notifyStudent(
            st,
            `Attendance Alert (${date})`,
            `${st.fullName} was marked ${entry.status.toUpperCase()} on ${date}.${entry.remarks ? ` Note: ${entry.remarks}` : ''}`,
            'attendance'
          );
        }
        if (st.userId) realtimeHub.sendToUser(st.userId, 'attendance:updated', rec);
      }
      realtimeHub.sendToRoles(['admin', 'staff'], 'attendance:updated', updatedRecords);
      return updatedRecords;
    });
    res.json({ records: saved });
  });

  // Exams & Marks (Staff & Admin)
  app.post('/api/exams', requireAuth, requireRoles('admin', 'staff'), async (req: AuthRequest, res) => {
    const user = req.account!;
    const { name, standard, subject, examDate, maxMarks, passMarks } = req.body as Partial<Exam>;
    if (!name?.trim() || !standard || !subject?.trim() || !examDate) {
      return res.status(400).json({ error: 'Exam name, standard, subject, and date are required.' });
    }
    const exam = await store.mutate((state) => {
      const rec: Exam = {
        id: `exm_${crypto.randomBytes(5).toString('hex')}`,
        name: name.trim(),
        standard,
        subject: subject.trim(),
        examDate,
        maxMarks: parsePositiveInt(maxMarks, 100) || 100,
        passMarks: parsePositiveInt(passMarks, 35),
        createdBy: user.displayName,
        createdAt: new Date().toISOString(),
      };
      state.exams.unshift(rec);
      return rec;
    });
    res.status(201).json({ exam });
  });

  app.post('/api/marks', requireAuth, requireRoles('admin', 'staff'), async (req: AuthRequest, res) => {
    const user = req.account!;
    const { examId, studentId, marksObtained, remarks } = req.body as {
      examId?: string;
      studentId?: string;
      marksObtained?: number;
      remarks?: string;
    };
    if (!examId || !studentId || marksObtained === undefined) {
      return res.status(400).json({ error: 'Exam, student, and marks are required.' });
    }
    const saved = await store.mutate((state) => {
      const exam = state.exams.find((e) => e.id === examId);
      const st = state.students.find((s) => s.id === studentId);
      if (!exam || !st) return null;
      const numericMark = Math.min(exam.maxMarks, Math.max(0, Number(marksObtained)));
      const percentage = Math.round((numericMark / exam.maxMarks) * 100);
      const grade = calculateGrade(percentage);
      const now = new Date().toISOString();

      let rec = state.marks.find((m) => m.examId === exam.id && m.studentId === st.id);
      const isEdit = Boolean(rec);
      if (rec) {
        rec.marksObtained = numericMark;
        rec.percentage = percentage;
        rec.grade = grade;
        rec.remarks = remarks?.trim() || undefined;
        rec.updatedBy = user.displayName;
        rec.updatedAt = now;
      } else {
        rec = {
          id: `mrk_${crypto.randomBytes(5).toString('hex')}`,
          examId: exam.id,
          examName: exam.name,
          examDate: exam.examDate,
          studentId: st.id,
          admissionId: st.admissionId,
          studentName: st.fullName,
          standard: st.standard,
          subject: exam.subject,
          marksObtained: numericMark,
          maxMarks: exam.maxMarks,
          percentage,
          grade,
          remarks: remarks?.trim() || undefined,
          updatedBy: user.displayName,
          updatedAt: now,
        };
        state.marks.unshift(rec);
      }

      const notifTitle = isEdit ? `${exam.subject} Marks Updated` : `${exam.subject} Result Published`;
      const notifMsg = `${st.fullName} scored ${numericMark}/${exam.maxMarks} (${percentage}%, Grade ${grade}) in ${exam.name}. Updated by ${user.displayName}.`;
      notifyStudent(st, notifTitle, notifMsg, 'marks');

      if (st.userId) realtimeHub.sendToUser(st.userId, 'marks:updated', rec);
      realtimeHub.sendToRoles(['admin', 'staff'], 'marks:updated', rec);
      return rec;
    });
    if (!saved) return res.status(404).json({ error: 'Exam or student not found.' });
    res.json({ mark: saved });
  });

  // Admin: Record Direct Fee Payment & Issue Digital Receipt
  app.post('/api/payments/manual', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    const { studentId, amount, method, feeMonth, transactionRef } = req.body as {
      studentId?: string;
      amount?: number;
      method?: PaymentMethod;
      feeMonth?: string;
      transactionRef?: string;
    };
    const payAmount = parsePositiveInt(amount, 0);
    if (!studentId || payAmount <= 0 || payAmount > 500000) {
      return res.status(400).json({ error: 'Valid student and payment amount (> ₹0) are required.' });
    }
    const monthLabel = feeMonth?.trim() || new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' });
    const payMethod: PaymentMethod = method || 'UPI';

    const result = await store.mutate((state) => {
      const student = state.students.find((s) => s.id === studentId);
      if (!student) return null;

      state.receiptCounter += 1;
      const receiptNumber = `VT-RCP-2026-${state.receiptCounter}`;
      const paidThisMonth = state.payments
        .filter((p) => p.studentId === student.id && p.feeMonth === monthLabel && p.status === 'verified')
        .reduce((acc, p) => acc + p.amount, 0);
      const gstAmount = state.settings.gstEnabled
        ? Math.round((payAmount * state.settings.gstRate) / 100)
        : 0;
      const remainingBalance = Math.max(0, student.monthlyFee - (paidThisMonth + payAmount));
      const now = new Date().toISOString();
      const txId = transactionRef?.trim() || `VT-PAY-${Date.now()}`;

      const payment: PaymentTransaction = {
        id: `pay_${crypto.randomBytes(6).toString('hex')}`,
        studentId: student.id,
        admissionId: student.admissionId,
        studentName: student.fullName,
        standard: student.standard,
        parentName: student.parentName,
        totalFee: student.monthlyFee,
        amount: payAmount,
        remainingBalance,
        method: payMethod,
        status: 'verified',
        razorpayOrderId: `order_vt_${crypto.randomBytes(5).toString('hex')}`,
        razorpayPaymentId: txId,
        receiptNumber,
        feeMonth: monthLabel,
        isDemo: false,
        paidAt: now,
      };

      const receipt: Receipt = {
        id: `rcp_${crypto.randomBytes(6).toString('hex')}`,
        receiptNumber,
        paymentId: payment.id,
        studentId: student.id,
        admissionId: student.admissionId,
        studentName: student.fullName,
        standard: student.standard,
        parentName: student.parentName,
        paidAt: now,
        totalFee: student.monthlyFee,
        amountPaid: payAmount,
        remainingBalance,
        method: payMethod,
        transactionId: txId,
        status: 'VERIFIED',
        feeMonth: monthLabel,
        gstAmount: gstAmount > 0 ? gstAmount : undefined,
        isDemo: false,
      };

      state.payments.unshift(payment);
      state.receipts.unshift(receipt);

      notifyStudent(
        student,
        'Fee Payment Verified',
        `₹${payAmount.toLocaleString('en-IN')} received via ${payMethod}. Receipt ${receiptNumber} generated. Remaining balance: ₹${remainingBalance.toLocaleString('en-IN')}.`,
        'payment'
      );
      if (student.userId) realtimeHub.sendToUser(student.userId, 'payment:verified', { payment, receipt });
      realtimeHub.sendToRoles(['admin'], 'payment:verified', { payment, receipt });

      return { payment, receipt };
    });

    if (!result) return res.status(404).json({ error: 'Student not found.' });
    res.status(201).json(result);
  });

  // Razorpay Online Payment Order Creation — Restricted to Admin
  app.post('/api/payments/create-order', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    if (!paymentLimiter.allow(getClientKey(req))) {
      return res.status(429).json({ error: 'Too many payment requests. Please wait.' });
    }
    const user = req.account!;
    const { studentId, amount, method, feeMonth } = req.body as {
      studentId?: string;
      amount?: number;
      method?: PaymentMethod;
      feeMonth?: string;
    };
    const state = store.read();
    const student = state.students.find((s) => s.id === studentId);
    if (!student || !canAccessStudent(user, student)) {
      return res.status(403).json({ error: 'Unauthorized student payment target.' });
    }
    const payAmount = parsePositiveInt(amount, 0);
    if (payAmount <= 0 || payAmount > 500000) {
      return res.status(400).json({ error: 'Payment amount must be greater than ₹0.' });
    }
    const monthLabel = feeMonth?.trim() || new Date().toLocaleString('en-IN', { month: 'long', year: 'numeric' });
    const rzKeyId = process.env.RAZORPAY_KEY_ID?.trim();
    const rzKeySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
    const hasConfiguredRazorpay = Boolean(
      rzKeyId &&
        rzKeySecret &&
        !rzKeyId.startsWith('MY_') &&
        !rzKeySecret.startsWith('MY_') &&
        rzKeyId.startsWith('rzp_')
    );

    if (hasConfiguredRazorpay && rzKeyId && rzKeySecret) {
      try {
        const authBasic = Buffer.from(`${rzKeyId}:${rzKeySecret}`).toString('base64');
        const rzResp = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authBasic}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: payAmount * 100,
            currency: 'INR',
            receipt: `vt_${student.admissionId}_${Date.now()}`,
            notes: {
              studentId: student.id,
              admissionId: student.admissionId,
              feeMonth: monthLabel,
            },
          }),
        });
        if (rzResp.ok) {
          const rzOrder = (await rzResp.json()) as { id: string; amount: number; currency: string };
          await store.mutate((s) => {
            s.pendingOrders.push({
              orderId: rzOrder.id,
              studentId: student.id,
              amount: payAmount,
              method: method || 'UPI',
              feeMonth: monthLabel,
              isDemo: false,
              createdByUid: user.uid,
              createdAt: new Date().toISOString(),
            });
          });
          return res.json({
            mode: 'razorpay',
            keyId: rzKeyId,
            orderId: rzOrder.id,
            amount: payAmount,
            currency: 'INR',
            studentName: student.fullName,
            email: student.email,
            phone: student.parentPhone,
          });
        }
        return res.status(502).json({ error: 'Unable to reach Razorpay Orders API.' });
      } catch {
        return res.status(502).json({ error: 'Razorpay connection failed.' });
      }
    }

    const orderId = `order_sandbox_${crypto.randomBytes(6).toString('hex')}`;
    const demoChallenge = signDemoPaymentChallenge(orderId, payAmount, student.id);
    await store.mutate((s) => {
      s.pendingOrders.push({
        orderId,
        studentId: student.id,
        amount: payAmount,
        method: method || 'UPI',
        feeMonth: monthLabel,
        isDemo: true,
        createdByUid: user.uid,
        createdAt: new Date().toISOString(),
      });
    });

    res.json({
      mode: 'demo',
      orderId,
      amount: payAmount,
      currency: 'INR',
      demoChallenge,
      studentName: student.fullName,
    });
  });

  // Cryptographic Payment Signature Verification & Receipt Generation
  app.post('/api/payments/verify', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    const user = req.account!;
    const { orderId, paymentId, signature, method } = req.body as {
      orderId?: string;
      paymentId?: string;
      signature?: string;
      method?: PaymentMethod;
    };
    if (!orderId || !paymentId || !signature) {
      return res.status(400).json({ error: 'Order ID, payment ID, and cryptographic signature are required.' });
    }

    try {
      const verifiedResult = await store.mutate((state) => {
        const existingTx = state.payments.find(
          (p) => p.razorpayOrderId === orderId || p.razorpayPaymentId === paymentId
        );
        if (existingTx) {
          const existingReceipt = state.receipts.find((r) => r.paymentId === existingTx.id);
          return { payment: existingTx, receipt: existingReceipt! };
        }

        const pendingIdx = state.pendingOrders.findIndex((o) => o.orderId === orderId);
        if (pendingIdx === -1) {
          throw new Error('ORDER_NOT_FOUND');
        }
        const pending = state.pendingOrders[pendingIdx];
        const student = state.students.find((s) => s.id === pending.studentId);
        if (!student || !canAccessStudent(user, student)) {
          throw new Error('UNAUTHORIZED');
        }

        if (pending.isDemo) {
          if (!verifyDemoPaymentChallenge(orderId, pending.amount, student.id, signature)) {
            throw new Error('INVALID_SIGNATURE');
          }
        } else {
          const secret = process.env.RAZORPAY_KEY_SECRET;
          if (!secret) throw new Error('GATEWAY_NOT_CONFIGURED');
          const expected = crypto
            .createHmac('sha256', secret)
            .update(`${orderId}|${paymentId}`)
            .digest('hex');
          const a = Buffer.from(signature, 'utf8');
          const b = Buffer.from(expected, 'utf8');
          if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
            throw new Error('INVALID_SIGNATURE');
          }
        }

        state.pendingOrders.splice(pendingIdx, 1);
        state.receiptCounter += 1;
        const receiptNumber = `VT-RCP-2026-${state.receiptCounter}`;
        const paidThisMonth = state.payments
          .filter((p) => p.studentId === student.id && p.feeMonth === pending.feeMonth && p.status === 'verified')
          .reduce((acc, p) => acc + p.amount, 0);
        const gstAmount = state.settings.gstEnabled
          ? Math.round((pending.amount * state.settings.gstRate) / 100)
          : 0;
        const remainingBalance = Math.max(0, student.monthlyFee - (paidThisMonth + pending.amount));
        const now = new Date().toISOString();
        const payMethod: PaymentMethod = method || (pending.method as PaymentMethod) || 'UPI';

        const payment: PaymentTransaction = {
          id: `pay_${crypto.randomBytes(6).toString('hex')}`,
          studentId: student.id,
          admissionId: student.admissionId,
          studentName: student.fullName,
          standard: student.standard,
          parentName: student.parentName,
          totalFee: student.monthlyFee,
          amount: pending.amount,
          remainingBalance,
          method: payMethod,
          status: 'verified',
          razorpayOrderId: orderId,
          razorpayPaymentId: paymentId,
          receiptNumber,
          feeMonth: pending.feeMonth,
          isDemo: pending.isDemo,
          paidAt: now,
        };

        const receipt: Receipt = {
          id: `rcp_${crypto.randomBytes(6).toString('hex')}`,
          receiptNumber,
          paymentId: payment.id,
          studentId: student.id,
          admissionId: student.admissionId,
          studentName: student.fullName,
          standard: student.standard,
          parentName: student.parentName,
          paidAt: now,
          totalFee: student.monthlyFee,
          amountPaid: pending.amount,
          remainingBalance,
          method: payMethod,
          transactionId: paymentId,
          status: pending.isDemo ? 'DEMO VERIFIED' : 'VERIFIED',
          feeMonth: pending.feeMonth,
          gstAmount: gstAmount > 0 ? gstAmount : undefined,
          isDemo: pending.isDemo,
        };

        state.payments.unshift(payment);
        state.receipts.unshift(receipt);

        notifyStudent(
          student,
          'Fee Payment Verified',
          `₹${pending.amount.toLocaleString('en-IN')} received via ${payMethod}. Receipt ${receiptNumber} generated. Remaining balance: ₹${remainingBalance.toLocaleString('en-IN')}.`,
          'payment'
        );
        for (const admin of state.users.filter((a) => a.role === 'admin')) {
          pushNotification(
            admin.uid,
            'admin',
            `Fee Received — ${student.fullName}`,
            `₹${pending.amount.toLocaleString('en-IN')} (${payMethod}) • Receipt ${receiptNumber}`,
            'payment',
            student.id
          );
        }

        if (student.userId) realtimeHub.sendToUser(student.userId, 'payment:verified', { payment, receipt });
        realtimeHub.sendToRoles(['admin'], 'payment:verified', { payment, receipt });

        return { payment, receipt };
      });

      res.json(verifiedResult);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'INVALID_SIGNATURE') {
        return res.status(400).json({ error: 'Payment signature verification failed. Transaction rejected.' });
      }
      if (msg === 'ORDER_NOT_FOUND') {
        return res.status(404).json({ error: 'Payment order not found or already settled.' });
      }
      if (msg === 'UNAUTHORIZED') {
        return res.status(403).json({ error: 'Unauthorized payment verification.' });
      }
      res.status(500).json({ error: 'Payment verification failed.' });
    }
  });

  // Razorpay Verified Webhook Endpoint
  app.post('/api/payments/webhook', async (req, res) => {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.headers['x-razorpay-signature'] as string | undefined;
    if (!webhookSecret || !signature) {
      return res.status(400).json({ error: 'Webhook verification unconfigured or signature missing.' });
    }
    const rawBody = req.body instanceof Buffer ? req.body : Buffer.from(JSON.stringify(req.body));
    const expected = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
    const a = Buffer.from(signature, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }
    res.json({ received: true });
  });

  // Announcements & Notifications
  app.post('/api/announcements', requireAuth, requireRoles('admin', 'staff'), async (req: AuthRequest, res) => {
    const sender = req.account!;
    const { title, message, targetScope, targetStandard, targetStudentId, sendWhatsApp } = req.body as {
      title?: string;
      message?: string;
      targetScope?: Announcement['targetScope'];
      targetStandard?: string;
      targetStudentId?: string;
      sendWhatsApp?: boolean;
    };
    if (!title?.trim() || !message?.trim()) {
      return res.status(400).json({ error: 'Title and message are required.' });
    }

    const result = await store.mutate(async (state) => {
      let waStatus = '';
      let waAttempted = false;
      const targetStudents = state.students.filter((st) => {
        if (targetScope === 'standard' && targetStandard) return st.standard === targetStandard;
        if (targetScope === 'student' && targetStudentId) return st.id === targetStudentId;
        return st.accountStatus === 'active';
      });

      if (sendWhatsApp) {
        waAttempted = true;
        if (targetStudents.length > 0) {
          const first = await sendOptionalWhatsApp(
            targetStudents[0].parentPhone,
            `VINAYAGA TUITION (${title.trim()}): ${message.trim()}`
          );
          waStatus = first.status;
        } else {
          waStatus = 'No active recipients matched.';
        }
      }

      const ann: Announcement = {
        id: `ann_${crypto.randomBytes(5).toString('hex')}`,
        title: title.trim(),
        message: message.trim(),
        targetScope: targetScope || 'all',
        targetStandard,
        targetStudentId,
        createdBy: sender.displayName,
        whatsappAttempted: waAttempted,
        whatsappStatus: waStatus || undefined,
        createdAt: new Date().toISOString(),
      };
      state.announcements.unshift(ann);

      for (const st of targetStudents) {
        notifyStudent(st, ann.title, ann.message, 'announcement');
      }
      realtimeHub.broadcast('announcement:new', ann);
      return ann;
    });

    res.status(201).json({ announcement: result });
  });

  app.post('/api/notifications/:id/read', requireAuth, async (req: AuthRequest, res) => {
    const user = req.account!;
    const id = String(req.params.id);
    await store.mutate((state) => {
      const n = state.notifications.find((x) => x.id === id && x.recipientUid === user.uid);
      if (n) n.read = true;
    });
    res.json({ ok: true });
  });

  app.post('/api/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
    const user = req.account!;
    await store.mutate((state) => {
      for (const n of state.notifications) {
        if (n.recipientUid === user.uid) n.read = true;
      }
    });
    res.json({ ok: true });
  });

  // Admin Settings
  app.put('/api/settings', requireAuth, requireRoles('admin'), async (req: AuthRequest, res) => {
    const body = req.body as Partial<CenterSettings>;
    const settings = await store.mutate((state) => {
      if (body.phone !== undefined) state.settings.phone = body.phone.trim();
      if (body.whatsappNumber !== undefined) state.settings.whatsappNumber = body.whatsappNumber.trim();
      if (body.officialEmail !== undefined && EMAIL_REGEX.test(body.officialEmail.trim())) {
        state.settings.officialEmail = body.officialEmail.trim();
      }
      if (body.website !== undefined) state.settings.website = body.website.trim();
      if (body.address !== undefined) state.settings.address = body.address.trim();
      if (body.dueDayOfMonth !== undefined) {
        state.settings.dueDayOfMonth = Math.min(28, Math.max(1, Number(body.dueDayOfMonth)));
      }
      if (body.gstEnabled !== undefined) state.settings.gstEnabled = Boolean(body.gstEnabled);
      if (body.gstRate !== undefined) state.settings.gstRate = Math.min(28, Math.max(0, Number(body.gstRate)));
      state.settings.emailConfigured = isEmailConfigured();
      state.settings.updatedAt = new Date().toISOString();
      return state.settings;
    });
    res.json({ settings });
  });

  // Vite Dev Middleware or Static Production Build
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = http.createServer(app);
  realtimeHub.attach(server);

  const PORT = 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`VINAYAGA TUITION server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
