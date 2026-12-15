import { useCallback, useEffect, useRef, useState } from 'react';
import { signOut } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { PublicFooter } from './components/PublicFooter.tsx';
import { PublicHeader, type HomeSectionId, type PublicRoute } from './components/PublicHeader.tsx';
import { apiRequest, getAuthToken, setAuthToken } from './lib/api.ts';
import { auth } from './lib/firebase.ts';
import { AdminDashboard, type WorkspaceData } from './pages/AdminDashboard.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { StudentDashboard } from './pages/StudentDashboard.tsx';
import type { CenterSettings, ClassConfig, UserAccount } from './types.ts';

function AppContent() {
  const [route, setRoute] = useState<PublicRoute>('home');
  const [activeSection, setActiveSection] = useState<HomeSectionId>('home-section');

  const [publicInfo, setPublicInfo] = useState<{
    settings: CenterSettings | null;
    classes: ClassConfig[];
    stats: { activeStudents: number; standardsCount: number; batchesCount: number };
    adminClaimed: boolean;
  }>({
    settings: null,
    classes: [],
    stats: { activeStudents: 0, standardsCount: 12, batchesCount: 3 },
    adminClaimed: true,
  });

  const [workspace, setWorkspace] = useState<WorkspaceData | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [liveToast, setLiveToast] = useState<{ title: string; message: string } | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const navScrollLockUntilRef = useRef<number>(0);

  const loadPublicInfo = useCallback(async () => {
    try {
      const data = await apiRequest<typeof publicInfo>('/api/public/info');
      setPublicInfo(data);
    } catch {
      // Ignore transient boot check
    }
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!getAuthToken()) return;
    try {
      const data = await apiRequest<WorkspaceData>('/api/dashboard/workspace');
      setWorkspace(data);
    } catch {
      // Token may have expired
    }
  }, []);

  useEffect(() => {
    void loadPublicInfo();
  }, [loadPublicInfo]);

  // Real-time WebSocket subscription while authenticated
  useEffect(() => {
    const token = getAuthToken();
    const uid = workspace?.user?.uid;
    if (!token || !uid) {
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
  }, [workspace?.user?.uid, refreshWorkspace]);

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

  async function handleSuccessLogin(_user: UserAccount, token: string) {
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
            adminClaimed={publicInfo.adminClaimed}
            onSuccessLogin={(u, t) => void handleSuccessLogin(u, t)}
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
