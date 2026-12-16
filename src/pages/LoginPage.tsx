import { useState, type FormEvent } from 'react';
import {
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { Lock } from 'lucide-react';
import { VinayagarLogo } from '../components/VinayagarLogo.tsx';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import { auth, db, firebaseConfig, googleProvider } from '../lib/firebase.ts';
import type { UserAccount, UserRole } from '../types.ts';

export interface LoginSuccessOptions {
  authSource: 'backend' | 'firebase';
  backendToken?: string;
}

interface LoginPageProps {
  backendAvailable: boolean;
  officialAdminEmail?: string;
  onSuccessLogin: (
    user: UserAccount,
    token: string,
    options?: LoginSuccessOptions
  ) => Promise<void> | void;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PRIMARY_ADMIN_EMAIL = 'darsin.2501028@srec.ac.in';

class UnauthorizedAdminError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnauthorizedAdminError';
  }
}

function getFriendlyFirebaseAuthError(err: unknown, context: 'email' | 'google' | 'reset'): string {
  if (err instanceof UnauthorizedAdminError) {
    return err.message;
  }

  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return context === 'reset'
      ? 'No Firebase account was found for that Mail ID.'
      : 'Invalid admin email or password. Please check your credentials and try again.';
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid Mail ID.';
  }
  if (code === 'auth/missing-password') {
    return 'Please enter your portal password.';
  }
  if (code === 'auth/user-disabled') {
    return 'This administrator account has been disabled. Please contact system support.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many unsuccessful attempts. Please wait a few minutes and try again.';
  }
  if (code === 'auth/network-request-failed' || code === 'unavailable') {
    return 'Network error connecting to Firebase Authentication. Please check your internet connection and try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return context === 'google'
      ? 'Google sign-in provider is not enabled for this Firebase project.'
      : 'Email/Password sign-in is not enabled in Firebase Authentication. Enable it under Authentication -> Sign-in method in Firebase Console.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This website domain is not yet authorized in Firebase Authentication. Add this domain under Authentication -> Settings -> Authorized domains in Firebase Console.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Google sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in window was closed before completing login. Please try again.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Previous sign-in request was cancelled. Please click Sign in with Google again.';
  }

  if (err instanceof Error && err.message) {
    const lower = err.message.toLowerCase();
    if (lower === 'request failed' || lower.includes('http 404')) {
      return 'Unable to complete authentication right now. Please verify your Firebase configuration and try again.';
    }
    return err.message;
  }

  return context === 'google'
    ? 'Google Sign-In could not be completed. Please try again.'
    : 'Unable to sign in. Please check your credentials and try again.';
}

async function verifyAuthorizedAdmin(
  fbUser: FirebaseUser,
  officialAdminEmail?: string
): Promise<UserAccount> {
  const normalizedEmail = (fbUser.email || '').trim().toLowerCase();
  const allowedEmails = new Set(
    [PRIMARY_ADMIN_EMAIL, officialAdminEmail?.trim().toLowerCase()].filter(
      (value): value is string => Boolean(value)
    )
  );

  let hasAdminMarker = false;
  let adminMarkerName = '';
  let userDocData: { role?: string; accountStatus?: string; displayName?: string } | null = null;

  try {
    const adminSnap = await getDoc(doc(db, 'admins', fbUser.uid));
    if (adminSnap.exists()) {
      const data = adminSnap.data() as { name?: unknown; accountStatus?: unknown };
      if (data.accountStatus && data.accountStatus !== 'active') {
        throw new UnauthorizedAdminError(
          'This administrator account is deactivated. Contact system support.'
        );
      }
      hasAdminMarker = true;
      adminMarkerName = data.name ? String(data.name) : '';
    }
  } catch (err: unknown) {
    if (err instanceof UnauthorizedAdminError) throw err;
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'unavailable' && !allowedEmails.has(normalizedEmail)) {
      throw new Error(
        'Network error verifying administrator permissions. Please check your connection and try again.'
      );
    }
  }

  try {
    const userSnap = await getDoc(doc(db, 'users', fbUser.uid));
    if (userSnap.exists()) {
      userDocData = userSnap.data() as {
        role?: string;
        accountStatus?: string;
        displayName?: string;
      };
    }
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code === 'unavailable' && !allowedEmails.has(normalizedEmail) && !hasAdminMarker) {
      throw new Error(
        'Network error verifying administrator profile. Please check your connection and try again.'
      );
    }
  }

  if (userDocData?.role && userDocData.role !== 'admin') {
    throw new UnauthorizedAdminError(
      `This account is registered under the ${userDocData.role.toUpperCase()} portal and is not authorized for Admin access.`
    );
  }

  if (userDocData?.accountStatus && userDocData.accountStatus !== 'active') {
    throw new UnauthorizedAdminError(
      'This administrator account is currently inactive. Contact DIVYABHARATHI MAHENDRAN (95971 68863).'
    );
  }

  const isPrimaryAdminEmail = allowedEmails.has(normalizedEmail);
  const isUserDocAdmin = userDocData?.role === 'admin';

  if (!hasAdminMarker && !isUserDocAdmin && !isPrimaryAdminEmail) {
    throw new UnauthorizedAdminError(
      'Access denied: This account is not authorized to access the Admin Portal.'
    );
  }

  const now = new Date().toISOString();
  const displayName =
    adminMarkerName ||
    userDocData?.displayName ||
    fbUser.displayName ||
    'DIVYABHARATHI MAHENDRAN';

  const isGoogleProvider = fbUser.providerData.some((p) => p.providerId === 'google.com');

  return {
    uid: fbUser.uid,
    email: fbUser.email || normalizedEmail,
    role: 'admin',
    displayName,
    linkedStudentIds: [],
    authProvider: isGoogleProvider ? 'google' : 'local',
    accountStatus: 'active',
    isDemo: false,
    createdAt: fbUser.metadata.creationTime || now,
    updatedAt: now,
  };
}

export function LoginPage({
  backendAvailable,
  officialAdminEmail,
  onSuccessLogin,
}: LoginPageProps) {
  const [role, setRole] = useState<UserRole>('admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [mode, setMode] = useState<'login' | 'forgot'>('login');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [forgotStep, setForgotStep] = useState<'request' | 'confirm'>('request');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const isFirebaseConfigured = Boolean(
    firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId
  );

  async function completeFirebaseAdminLogin(fbUser: FirebaseUser) {
    let adminAccount: UserAccount;
    try {
      adminAccount = await verifyAuthorizedAdmin(fbUser, officialAdminEmail);
    } catch (authzErr) {
      await signOut(auth).catch(() => {});
      throw authzErr;
    }

    const idToken = await fbUser.getIdToken(true);
    let backendToken: string | undefined;
    let resolvedAccount = adminAccount;

    if (backendAvailable && fbUser.emailVerified) {
      try {
        const resp = await apiRequest<{ token: string; user: UserAccount }>('/api/auth/google', {
          method: 'POST',
          body: JSON.stringify({ idToken, role: 'admin' }),
        });
        if (resp.token && resp.user) {
          backendToken = resp.token;
          resolvedAccount = resp.user;
        }
      } catch {
        // Proceed with direct Firebase-authenticated admin workspace when backend session sync is unavailable
      }
    }

    await onSuccessLogin(resolvedAccount, idToken, {
      authSource: 'firebase',
      backendToken,
    });
  }

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;

    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      if (role === 'admin') {
        const trimmedEmail = email.trim();
        if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
          setError('Please enter a valid admin Mail ID.');
          return;
        }
        if (!password) {
          setError('Please enter your admin password.');
          return;
        }
        if (!isFirebaseConfigured) {
          setError('Firebase Authentication is not configured for this project.');
          return;
        }

        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        await completeFirebaseAdminLogin(cred.user);
        return;
      }

      // Preserve existing Staff & Student backend login flow
      const resp = await apiRequest<{
        token: string;
        user: UserAccount;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email,
          password,
          role,
        }),
      });

      if (resp.token && resp.user) {
        setAuthToken(resp.token);
        await onSuccessLogin(resp.user, resp.token, {
          authSource: 'backend',
          backendToken: resp.token,
        });
      }
    } catch (err: unknown) {
      if (role === 'admin') {
        setError(getFriendlyFirebaseAuthError(err, 'email'));
      } else {
        setError(
          err instanceof Error ? err.message : 'Unable to sign in. Please check your credentials.'
        );
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    if (loading) return;

    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      if (!isFirebaseConfigured) {
        setError(
          'Google Sign-In is not configured for this Firebase project. Please sign in with your Mail ID and password.'
        );
        return;
      }

      const cred = await signInWithPopup(auth, googleProvider);

      if (role === 'admin') {
        await completeFirebaseAdminLogin(cred.user);
        return;
      }

      // Preserve existing Staff & Student Google backend flow
      const idToken = await cred.user.getIdToken(true);
      const resp = await apiRequest<{ token: string; user: UserAccount }>('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({ idToken, role }),
      });
      setAuthToken(resp.token);
      await onSuccessLogin(resp.user, resp.token, {
        authSource: 'backend',
        backendToken: resp.token,
      });
    } catch (err: unknown) {
      setError(getFriendlyFirebaseAuthError(err, 'google'));
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotSubmit(e: FormEvent) {
    e.preventDefault();
    if (loading) return;

    setLoading(true);
    setError(null);
    setNotice(null);

    try {
      if (role === 'admin') {
        const trimmedEmail = email.trim();
        if (!trimmedEmail || !EMAIL_PATTERN.test(trimmedEmail)) {
          setError('Please enter a valid admin Mail ID.');
          return;
        }
        await sendPasswordResetEmail(auth, trimmedEmail);
        setMode('login');
        setForgotStep('request');
        setNotice(
          `Password reset link sent to ${trimmedEmail}. Please check your inbox and spam folder.`
        );
        return;
      }

      if (forgotStep === 'request') {
        const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
          method: 'POST',
          body: JSON.stringify({ email }),
        });
        setForgotStep('confirm');
        setNotice(res.message);
      } else {
        const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
          method: 'POST',
          body: JSON.stringify({ email, resetCode, newPassword }),
        });
        setMode('login');
        setForgotStep('request');
        setResetCode('');
        setNewPassword('');
        setNotice(res.message);
      }
    } catch (err: unknown) {
      if (role === 'admin') {
        setError(getFriendlyFirebaseAuthError(err, 'reset'));
      } else {
        setError(err instanceof Error ? err.message : 'Password recovery failed.');
      }
    } finally {
      setLoading(false);
    }
  }

  const roleLabels: Record<UserRole, string> = {
    admin: 'Admin (DIVYABHARATHI MAHENDRAN)',
    staff: 'Staff / Teacher Portal',
    student: 'Student Portal (View-Only)',
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#FAF7F0] py-10 px-4 sm:px-6 lg:px-8 flex items-center justify-center">
      <div className="w-full max-w-xl mx-auto">
        {/* Secure Role Login Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-xs">
          <div className="flex items-center gap-4 mb-6">
            <VinayagarLogo size="md" />
            <div>
              <h1 className="font-display text-2xl font-bold text-[#0F2347]">VINAYAGA TUITION Portal</h1>
            </div>
          </div>

          {/* Role Switcher (Admin, Staff, Student) */}
          <div className="grid grid-cols-3 gap-1.5 p-1.5 bg-slate-100 rounded-xl mb-6">
            {(['admin', 'staff', 'student'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => {
                  setRole(r);
                  setMode('login');
                  setForgotStep('request');
                  setError(null);
                  setNotice(null);
                }}
                className={`py-2 px-3 text-xs font-semibold rounded-lg transition-colors capitalize whitespace-nowrap ${
                  role === r
                    ? 'bg-[#0F2347] text-white shadow-2xs'
                    : 'text-slate-600 hover:text-[#0F2347]'
                }`}
              >
                {r}
              </button>
            ))}
          </div>

          {error && (
            <div className="mb-4 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-4 p-3.5 rounded-xl bg-[#EFF6FF] border border-blue-200 text-sm text-[#0F2347]">
              {notice}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-[#B45309]">{roleLabels[role]}</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Portal Mail ID</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@vinayagatuition.com"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter portal password"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F2347]"
                />
              </div>

              <div className="flex items-center justify-start pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setForgotStep('request');
                    setError(null);
                    setNotice(null);
                  }}
                  className="text-xs font-medium text-slate-600 hover:text-[#0F2347] underline"
                >
                  Forgot Password?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 px-4 bg-[#0F2347] hover:bg-[#19376D] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                <span>{loading ? 'Verifying...' : 'Sign In Securely'}</span>
              </button>

              <div className="relative py-2">
                <div className="absolute inset-0 flex items-center">
                  <div className="w-full border-t border-slate-200" />
                </div>
                <div className="relative flex justify-center text-xs">
                  <span className="bg-white px-3 text-slate-500">or continue with verified Google account</span>
                </div>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => void handleGoogleLogin()}
                className="w-full py-2.5 px-4 bg-white hover:bg-slate-50 disabled:opacity-60 border border-slate-300 text-slate-800 text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2.5"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.91 6.72-4.91Z"
                  />
                </svg>
                <span>Sign in with Google</span>
              </button>
            </form>
          )}

          {mode === 'forgot' && (
            <form onSubmit={handleForgotSubmit} className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-[#0F2347]">Reset Portal Password</h2>
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setForgotStep('request');
                    setError(null);
                  }}
                  className="text-xs text-slate-600 underline"
                >
                  Back to Login
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Registered Mail ID</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              {role !== 'admin' && forgotStep === 'confirm' && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">6-Digit Recovery Code</label>
                    <input
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value)}
                      className="w-full px-3.5 py-2.5 font-mono text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">New Password (min 8 chars)</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-[#0F2347] hover:bg-[#19376D] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors"
              >
                {loading
                  ? 'Sending...'
                  : role === 'admin'
                    ? 'Send Password Reset Email'
                    : forgotStep === 'request'
                      ? 'Request Recovery Code'
                      : 'Update Password'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
