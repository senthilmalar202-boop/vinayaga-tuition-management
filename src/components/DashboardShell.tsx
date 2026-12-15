import { useState, type ReactNode } from 'react';
import { Bell, LogOut, Menu, X, type LucideIcon } from 'lucide-react';
import { VinayagarLogo } from './VinayagarLogo.tsx';
import type { NotificationItem, UserAccount } from '../types.ts';

export interface NavTab {
  id: string;
  label: string;
  icon: LucideIcon;
  badge?: number;
}

interface DashboardShellProps {
  user: UserAccount;
  tabs: NavTab[];
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  notifications: NotificationItem[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onLogout: () => void;
  wsConnected: boolean;
  children: ReactNode;
}

export function DashboardShell({
  user,
  tabs,
  activeTab,
  onSelectTab,
  notifications,
  onMarkRead,
  onMarkAllRead,
  onLogout,
  wsConnected,
  children,
}: DashboardShellProps) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const unreadCount = notifications.filter((n) => !n.read).length;
  const activeTabTitle = tabs.find((t) => t.id === activeTab)?.label || 'Dashboard';

  return (
    <div className="min-h-screen bg-[#FAF7F0] flex">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-[#0F2347] text-slate-100 flex flex-col transition-transform duration-200 lg:translate-x-0 no-print ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-5 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <VinayagarLogo size="sm" />
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-white truncate">VINAYAGA TUITION</p>
              <p className="text-[11px] text-[#F5B700] truncate">Learn • Grow • Excel</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1.5 rounded-lg hover:bg-white/10"
            aria-label="Close sidebar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  onSelectTab(tab.id);
                  setSidebarOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors text-left ${
                  isActive
                    ? 'bg-[#F5B700] text-[#0F2347]'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span className="flex items-center gap-2.5 truncate">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{tab.label}</span>
                </span>
                {tab.badge && tab.badge > 0 ? (
                  <span
                    className={`font-mono text-[11px] px-1.5 py-0.5 rounded ${
                      isActive ? 'bg-[#0F2347] text-white' : 'bg-white/15 text-white'
                    }`}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="text-xs">
            <p className="font-semibold text-white truncate">{user.displayName}</p>
            <p className="text-slate-400 truncate capitalize">{user.role} Portal</p>
            <p className="text-[11px] text-slate-400 mt-1">Admin: DIVYABHARATHI MAHENDRAN</p>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-[#0F2347]"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <p className="text-xs text-slate-500 truncate">
                VINAYAGA TUITION / <span className="capitalize">{user.role}</span>
              </p>
              <h1 className="font-display text-lg font-bold text-[#0F2347] truncate">{activeTabTitle}</h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Live Socket State (Functional indicator for WebSocket stream) */}
            <span
              className="hidden md:inline-flex items-center gap-1.5 text-xs text-slate-500"
              title={wsConnected ? 'Real-time updates connected' : 'Connecting real-time updates'}
            >
              <span
                className={`w-2 h-2 rounded-full ${wsConnected ? 'bg-emerald-600' : 'bg-amber-500'}`}
              />
              <span>{wsConnected ? 'Live Sync' : 'Syncing'}</span>
            </span>

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative p-2 rounded-lg border border-slate-200 text-[#0F2347] hover:bg-slate-50"
                aria-label="Notifications"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-[#B91C1C] text-white font-mono text-[10px] font-bold rounded-full flex items-center justify-center">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl border border-slate-200 shadow-xl z-50 overflow-hidden">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                    <span className="font-display text-sm font-bold text-[#0F2347]">
                      Real-Time Notifications ({unreadCount})
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={onMarkAllRead}
                        className="text-xs font-semibold text-[#0F2347] hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-xs text-slate-500 text-center">No notifications yet.</p>
                    ) : (
                      notifications.slice(0, 20).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => onMarkRead(n.id)}
                          className={`w-full text-left p-3.5 hover:bg-slate-50 transition-colors ${
                            n.read ? 'bg-white' : 'bg-[#EFF6FF]/60'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-xs font-bold text-[#0F2347]">{n.title}</p>
                            {!n.read && <span className="text-[10px] font-semibold text-[#B45309]">New</span>}
                          </div>
                          <p className="text-xs text-slate-600 mt-1 leading-relaxed">{n.message}</p>
                          <p className="text-[10px] text-slate-400 mt-1 font-mono">
                            {new Date(n.createdAt).toLocaleString('en-IN')}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
