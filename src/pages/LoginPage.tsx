import { useEffect, useState, type FormEvent } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { Lock } from 'lucide-react';
import { VinayagarLogo } from '../components/VinayagarLogo.tsx';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import { auth, googleProvider } from '../lib/firebase.ts';
import type { UserAccount, UserRole } from '../types.ts';

interface LoginPageProps {
  adminClaimed: boolean;
  onSuccessLogin: (user: UserAccount, token: string) => void;
}

function getFriendlyGoogleError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  if (code === 'auth/popup-blocked') {
    return 'Google sign-in popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in window was closed before completing login. Please try again.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Previous sign-in request was cancelled. Please click Sign in with Google again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This preview domain is not yet authorized in Firebase Auth. Please contact the administrator or sign in with your portal Mail ID and password.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error connecting to Google authentication. Please check your connection and retry.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google sign-in provider is not enabled for this Firebase project.';
  }

  if (err instanceof Error && err.message) {
    if (err.message.toLowerCase() === 'request failed') {
      return 'Unable to complete Google sign-in right now. Please try again or use your portal Mail ID and password.';
    }
    return err.message;
  }

  return 'Google Sign-In could not be completed. Please try again.';
}

export function LoginPage({ adminClaimed, onSuccessLogin }: LoginPageProps) {
  const [role, setRole] = useState<UserRole>('admin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const [mode, setMode] = useState<'login' | 'forgot' | 'claim'>('login');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [forgotStep, setForgotStep] = useState<'request' | 'confirm'>('request');

  const [claimEmail, setClaimEmail] = useState('darsin.2501028@srec.ac.in');
  const [claimPassword, setClaimPassword] = useState('');

  const [googleStatus, setGoogleStatus] = useState<{ configured: boolean; message?: string }>({
    configured: true,
  });

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ configured: boolean; message?: string }>('/api/auth/google/status')
      .then((res) => setGoogleStatus(res))
      .catch(() => setGoogleStatus({ configured: true }));
  }, []);

  async function handleLoginSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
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
        onSuccessLogin(resp.user, resp.token);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to sign in. Please check your credentials.');
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleLogin() {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      if (!googleStatus.configured) {
        setError(
          googleStatus.message ||
            'Google Sign-In is not configured on this server. Please sign in with your Mail ID and password.'
        );
        return;
      }
      const cred = await signInWithPopup(auth, googleProvider);
      const idToken = await cred.user.getIdToken(true);
      const resp = await apiRequest<{ token: string; user: UserAccount }>('/api/auth/google', {
        method: 'POST',
        body: JSON.stringify({ idToken, role }),
      });
      setAuthToken(resp.token);
      onSuccessLogin(resp.user, resp.token);
    } catch (err: unknown) {
      setError(getFriendlyGoogleError(err));
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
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
      setError(err instanceof Error ? err.message : 'Password recovery failed.');
    } finally {
      setLoading(false);
    }
  }

  async function handleClaimAdmin(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ token: string; user: UserAccount }>('/api/auth/claim-admin', {
        method: 'POST',
        body: JSON.stringify({
          email: claimEmail,
          password: claimPassword,
        }),
      });
      setAuthToken(res.token);
      onSuccessLogin(res.user, res.token);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Admin setup failed.');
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
                  setError(null);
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
                {!adminClaimed && role === 'admin' && (
                  <button
                    type="button"
                    onClick={() => setMode('claim')}
                    className="text-xs font-semibold text-[#0F2347] underline"
                  >
                    First-Run Admin Setup
                  </button>
                )}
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

              {forgotStep === 'confirm' && (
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
                className="w-full py-3 bg-[#0F2347] text-white text-sm font-semibold rounded-xl"
              >
                {forgotStep === 'request' ? 'Request Recovery Code' : 'Update Password'}
              </button>
            </form>
          )}

          {mode === 'claim' && (
            <form onSubmit={handleClaimAdmin} className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-bold text-[#0F2347]">
                  Activate Production Admin Account
                </h2>
                <button type="button" onClick={() => setMode('login')} className="text-xs text-slate-600 underline">
                  Back to Login
                </button>
              </div>
              <p className="text-xs text-slate-600">
                Set a dedicated production password for <strong>DIVYABHARATHI MAHENDRAN</strong>.
              </p>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Admin Mail ID</label>
                <input
                  type="email"
                  required
                  value={claimEmail}
                  onChange={(e) => setClaimEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Choose Strong Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={claimPassword}
                  onChange={(e) => setClaimPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 bg-[#0F2347] text-white text-sm font-semibold rounded-xl"
              >
                Activate Admin Account
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
