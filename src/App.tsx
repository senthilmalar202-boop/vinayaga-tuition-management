import { useCallback, useEffect, useRef, useState } from 'react';
import { signOut } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { PublicFooter } from './components/PublicFooter.tsx';
import { PublicHeader, type HomeSectionId, type PublicRoute } from './components/PublicHeader.tsx';
import { apiRequest, getAuthToken, setAuthToken } from './lib/api.ts';
import { auth } from './lib/firebase.ts';
import { AdminDashboard, type WorkspaceData } from './pages/AdminDashboard.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { LoginPage, type LoginSuccessOptions } from './pages/LoginPage.tsx';
import { StudentDashboard } from './pages/StudentDashboard.tsx';
import type { CenterSettings, ClassConfig, UserAccount } from './types.ts';

const DEFAULT_CENTER_SETTINGS: CenterSettings = {
  centerName: 'VINAYAGA TUITION',
  administratorName: 'DIVYABHARATHI MAHENDRAN',
  designation: 'Tuition Teacher & Administrator',
  tagline: 'Learn • Grow • Excel',
  phone: '95971 68863',
  whatsappNumber: '919597168863',
  officialEmail: 'darsin.2501028@srec.ac.in',
  website: 'www.vinayagatuition.com',
  address: 'Coimbatore, Tamil Nadu',
  dueDayOfMonth: 10,
  gstEnabled: false,
  gstRate: 0,
  demoMode: false,
  whatsappConfigured: false,
  razorpayConfigured: false,
  updatedAt: new Date().toISOString(),
};

const DEFAULT_CLASSES: ClassConfig[] = Array.from({ length: 12 }, (_, idx) => ({
  id: `cls_std_${idx + 1}`,
  standard: `Standard ${idx + 1}`,
  monthlyFee: idx < 2 ? 1200 : idx < 4 ? 1400 : idx < 7 ? 1800 : idx < 9 ? 2400 : idx === 9 ? 2800 : 3500,
  subjects: ['English', 'Tamil', 'Mathematics', 'Science', 'Social Science'],
  updatedAt: new Date().toISOString(),
}));

function buildFirebaseFallbackWorkspace(
  user: UserAccount,
  info: {
    settings: CenterSettings | null;
    classes: ClassConfig[];
  }
): WorkspaceData {
  return {
    user,
    settings: info.settings || DEFAULT_CENTER_SETTINGS,
    students: [],
    classes: info.classes.length > 0 ? info.classes : DEFAULT_CLASSES,
    batches: [],
    attendance: [],
    exams: [],
    marks: [],
    payments: [],
    receipts: [],
    notifications: [],
    announcements: [],
    inquiries: [],
    portalUsers: [user],
  };
}

function AppContent() {
  const [route, setRoute] = useState<PublicRoute>('home');
  const [activeSection, setActiveSection] = useState<HomeSectionId>('home-section');
  const [backendAvailable, setBackendAvailable] = useState(false);

  const [publicInfo, setPublicInfo] = useState<{
    settings: CenterSettings | null;
    classes: ClassConfig[];
    stats: { activeStudents: number; standardsCount: number; batchesCount: number };
    adminClaimed: boolean;
  }>({
    settings: DEFAULT_CENTER_SETTINGS,
    classes: DEFAULT_CLASSES,
    stats: { activeStudents: 0, standardsCount: 12, batchesCount: 3 },
    adminClaimed: true,
  });

  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [liveToast, setLiveToast] = useState<{ title: string; message: string } | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const navScrollLockUntilRef = useRef<number>(0);

  const loadPublicInfo = useCallback(async () => {
    if (typeof window !== 'undefined' && window.location.hostname.endsWith('.vercel.app')) {
      setBackendAvailable(false);
      return;
    }
    try {
      const resp = await fetch('/api/public/info');
      const contentType = resp.headers.get('content-type') || '';
      if (!resp.ok || !contentType.includes('application/json')) {
        setBackendAvailable(false);
        return;
      }
      const data = (await resp.json()) as typeof publicInfo;
      if (data && typeof data === 'object' && 'settings' in data) {
        setBackendAvailable(true);
        setPublicInfo(data);
      }
    } catch {
      setBackendAvailable(false);
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!backendAvailable || !getAuthToken()) return;
    try {
      const data = await apiRequest<WorkspaceData>('/api/dashboard/workspace');
      setWorkspace(data);
    } catch {
      // Token may have expired or backend unavailable
    }
  }, [backendAvailable]);

  useEffect(() => {
    void loadPublicInfo();
  }, [loadPublicInfo]);

  // Real-time WebSocket subscription while authenticated against Express backend
  useEffect(() => {
    const token = getAuthToken();
    const uid = workspace?.user?.uid;
    if (!backendAvailable || !token || !uid) {
      setWsConnected(false);
      return;
    }

    let closed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

    function connect() {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token: getAuthToken() }));
      };

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data) as {
            type: string;
            payload?: { title?: string; message?: string };
          };
          if (msg.type === 'auth:ok') {
            setWsConnected(true);
            return;
          }
          if (msg.type === 'notification:new' && msg.payload) {
            setLiveToast({
              title: msg.payload.title || 'Update Received',
              message: msg.payload.message || '',
            });
            setTimeout(() => setLiveToast(null), 6000);
          }
          if (
            [
              'notification:new',
              'marks:updated',
              'attendance:updated',
              'subjects:updated',
              'payment:verified',
              'announcement:new',
              'admission:created',
              'student:updated',
            ].includes(msg.type)
          ) {
            void refreshWorkspace();
          }
        } catch {
          // Ignore malformed message
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closed && getAuthToken()) {
          reconnectTimer = setTimeout(connect, 2500);
        }
      };
    }

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) wsRef.current.close();
      setWsConnected(false);
    };
  }, [backendAvailable, workspace?.user?.uid, refreshWorkspace]);

  function handleNavigate(nextRoute: PublicRoute, sectionId?: HomeSectionId) {
    const switchingFromLogin = route !== nextRoute;
    setRoute(nextRoute);

    if (nextRoute === 'home') {
      const targetId = sectionId || 'home-section';
      setActiveSection(targetId);
      navScrollLockUntilRef.current = Date.now() + 750;
      const scrollToTarget = () => {
        if (targetId === 'home-section') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        } else {
          document.getElementById(targetId)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      };
      if (switchingFromLogin) {
        setTimeout(scrollToTarget, 60);
      } else {
        scrollToTarget();
      }
      return;
    }

    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSuccessLogin(
    user: UserAccount,
    token: string,
    options?: LoginSuccessOptions
  ) {
    if (options?.authSource === 'firebase') {
      if (backendAvailable && options.backendToken) {
        setAuthToken(options.backendToken);
        try {
          const data = await apiRequest<WorkspaceData>('/api/dashboard/workspace');
          setWorkspace(data);
          window.scrollTo({ top: 0 });
          return;
        } catch {
          // Fall back cleanly to Firebase workspace
        }
      }
      setAuthToken(null);
      setWorkspace(buildFirebaseFallbackWorkspace(user, publicInfo));
      window.scrollTo({ top: 0 });
      return;
    }

    setAuthToken(token);
    const data = await apiRequest<WorkspaceData>('/api/dashboard/workspace');
    setWorkspace(data);
    window.scrollTo({ top: 0 });
  }

  async function handleLogout() {
    setAuthToken(null);
    setWorkspace(null);
    setWsConnected(false);
    try {
      await signOut(auth);
    } catch {
      // Ignore if signed in via institutional credentials
    }
    setRoute('home');
    setActiveSection('home-section');
    window.scrollTo({ top: 0 });
  }

  // Authenticated Role Dashboards
  if (workspace) {
    const role = workspace.user.role;
    const toastNode = liveToast && (
      <div className="fixed bottom-5 right-5 z-50 max-w-sm bg-[#0F2347] text-white p-4 rounded-xl shadow-2xl border border-[#F5B700]/60 no-print">
        <p className="text-xs font-bold text-[#F5B700]">{liveToast.title}</p>
        <p className="text-xs text-slate-200 mt-1">{liveToast.message}</p>
      </div>
    );

    if (role === 'admin' || role === 'staff') {
      return (
        <>
          <AdminDashboard
            workspace={workspace}
            wsConnected={wsConnected}
            onRefresh={refreshWorkspace}
            onLogout={() => void handleLogout()}
          />
          {toastNode}
        </>
      );
    }

    if (role === 'student') {
      return (
        <>
          <StudentDashboard
            workspace={workspace}
            wsConnected={wsConnected}
            onRefresh={refreshWorkspace}
            onLogout={() => void handleLogout()}
          />
          {toastNode}
        </>
      );
    }

    return null;
  }

  // Public Website Pages
  return (
    <div className="min-h-screen flex flex-col bg-[#FFFDF7]">
      <PublicHeader
        currentRoute={route}
        activeSection={activeSection}
        onNavigate={handleNavigate}
      />
      <main className="flex-1">
        {route === 'home' && (
          <HomePage
            settings={publicInfo.settings}
            classes={publicInfo.classes}
            stats={publicInfo.stats}
            onActiveSectionChange={setActiveSection}
            navScrollLockUntilRef={navScrollLockUntilRef}
          />
        )}
        {route === 'login' && (
          <LoginPage
            backendAvailable={backendAvailable}
            officialAdminEmail={publicInfo.settings?.officialEmail}
            onSuccessLogin={(u, t, opts) => handleSuccessLogin(u, t, opts)}
          />
        )}
      </main>
      <PublicFooter settings={publicInfo.settings} onNavigate={handleNavigate} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppContent />
    </ErrorBoundary>
  );
}
