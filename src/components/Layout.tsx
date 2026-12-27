import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Activity,
  BarChart3,
  BedDouble,
  Bell,
  Boxes,
  Check,
  GitBranch,
  LayoutDashboard,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Stethoscope,
  TrendingUp,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { HospitalNotification, NavSection } from '../lib/types.ts';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'patients', label: 'Patient Management', icon: Users },
  { id: 'beds', label: 'Bed Management', icon: BedDouble },
  { id: 'staff', label: 'Staff Management', icon: UserCog },
  { id: 'equipment', label: 'Equipment Management', icon: Stethoscope },
  { id: 'inventory', label: 'Inventory Management', icon: Boxes },
  { id: 'predictions', label: 'AI Predictions', icon: TrendingUp },
  { id: 'allocations', label: 'Resource Allocation', icon: GitBranch },
  { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const DEFAULT_AVATAR = '/src/assets/images/avatar_chief_admin_1798377923753.jpg';

export function Layout({
  activeNav,
  onNavigate,
  notificationVersion,
  children,
}: {
  activeNav: NavSection;
  onNavigate: (section: NavSection) => void;
  notificationVersion: number;
  children: ReactNode;
}) {
  const { user, logout, apiFetch } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState<HospitalNotification[]>([]);
  const [avatarError, setAvatarError] = useState(false);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const loadNotifications = async () => {
    try {
      const data = await apiFetch<{ notifications: HospitalNotification[] }>('/api/notifications');
      setNotifications(data.notifications);
    } catch {
      // Quietly handle notification polling errors
    }
  };

  useEffect(() => {
    loadNotifications();
  }, [notificationVersion, activeNav]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) setNotifOpen(false);
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const activeLabel = NAV_ITEMS.find((i) => i.id === activeNav)?.label ?? 'Dashboard';

  const markRead = async (id: number, isRead: boolean) => {
    try {
      await apiFetch(`/api/notifications/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isRead }),
      });
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead } : n)));
    } catch {
      // ignore
    }
  };

  const markAllRead = async () => {
    try {
      await apiFetch('/api/notifications/mark-all-read', { method: 'POST' });
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
    } catch {
      // ignore
    }
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-[#0F2942] text-slate-100 select-none">
      <div className="h-16 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNavigate('dashboard');
            setSidebarOpen(false);
          }}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <div className="w-8 h-8 rounded-lg bg-[#0D9488] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 text-white" />
          </div>
          <span className="text-base font-semibold tracking-tight text-white whitespace-nowrap font-[var(--font-display)]">
            Meridian Care
          </span>
        </button>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1.5 text-slate-300 hover:text-white rounded-md"
          aria-label="Close navigation menu"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-0.5" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeNav === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onNavigate(item.id);
                setSidebarOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-left cursor-pointer ${
                active
                  ? 'bg-[#163A5C] text-white'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${active ? 'text-[#2DD4BF]' : 'text-slate-400'}`}
                aria-hidden="true"
              />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 shrink-0">
        <div className="flex items-center gap-2 text-xs text-slate-300">
          <Activity className="w-3.5 h-3.5 text-[#2DD4BF] shrink-0" aria-hidden="true" />
          <span className="truncate">{user?.roleLabel ?? 'Staff'} Access</span>
        </div>
        <button
          type="button"
          onClick={logout}
          className="mt-3 w-full flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-200 bg-white/5 hover:bg-white/10 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F6F8FA]">
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:fixed lg:inset-y-0 lg:left-0 z-30 no-print">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-[#091A2B]/50"
            onClick={() => setSidebarOpen(false)}
          />
          <aside className="relative w-64 max-w-[85vw] h-full z-10">{sidebarContent}</aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 lg:pl-64 min-w-0 flex flex-col">
        {/* Top Header Bar */}
        <header className="sticky top-0 z-20 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-[#0F2942] rounded-lg hover:bg-slate-100"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 whitespace-nowrap">Meridian Care</span>
              <span className="hidden sm:inline text-slate-300" aria-hidden="true">/</span>
              <span className="font-semibold text-[#0F2942] truncate">{activeLabel}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Notification popover */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((prev) => !prev);
                  setProfileOpen(false);
                }}
                className="relative p-2 text-slate-600 hover:text-[#0F2942] hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                aria-label={`Notifications (${unreadCount} unread)`}
              >
                <Bell className="w-5 h-5" />
                {unreadCount > 0 && (
                  <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#B91C1C] text-white text-[10px] font-semibold leading-4 text-center tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-2">
                    <div className="text-sm font-semibold text-[#0F2942]">
                      Alerts &amp; Notifications
                    </div>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={markAllRead}
                        className="text-xs font-medium text-[#0D9488] hover:text-[#0F766E] whitespace-nowrap cursor-pointer"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                    {notifications.length === 0 ? (
                      <p className="py-8 px-4 text-sm text-slate-500 text-center">
                        No alerts recorded.
                      </p>
                    ) : (
                      notifications.slice(0, 12).map((n) => (
                        <div
                          key={n.id}
                          className={`px-4 py-3 text-sm ${n.isRead ? 'bg-white' : 'bg-[#F8FAFC]'}`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-xs">
                                <span
                                  className={`font-medium ${
                                    n.severity === 'Critical'
                                      ? 'text-[#B91C1C]'
                                      : n.severity === 'Warning'
                                        ? 'text-[#B45309]'
                                        : 'text-[#0F766E]'
                                  }`}
                                >
                                  {n.severity}
                                </span>
                                <span className="text-slate-300" aria-hidden="true">·</span>
                                <span className="text-slate-500">{n.category}</span>
                              </div>
                              <p className="mt-0.5 font-medium text-[#0F2942] leading-snug">{n.title}</p>
                              <p className="mt-1 text-xs text-slate-600 leading-relaxed">{n.message}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => markRead(n.id, !n.isRead)}
                              className="p-1 text-slate-400 hover:text-[#0D9488] rounded shrink-0 cursor-pointer"
                              title={n.isRead ? 'Mark unread' : 'Mark read'}
                              aria-label={n.isRead ? 'Mark unread' : 'Mark read'}
                            >
                              <Check className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="h-6 w-px bg-slate-200 hidden sm:block" aria-hidden="true" />

            {/* Profile menu */}
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((prev) => !prev);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2.5 p-1 pr-2 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
              >
                {!avatarError ? (
                  <img
                    src={user?.avatarUrl || DEFAULT_AVATAR}
                    alt={user?.fullName ?? 'Account'}
                    referrerPolicy="no-referrer"
                    onError={() => setAvatarError(true)}
                    className="w-8 h-8 rounded-full object-cover object-top border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-[#0F2942] text-white text-xs font-semibold flex items-center justify-center shrink-0">
                    {(user?.fullName ?? 'U').slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="hidden sm:block text-left min-w-0 max-w-[140px]">
                  <div className="text-xs font-semibold text-[#0F2942] truncate">
                    {user?.fullName ?? 'Account'}
                  </div>
                  <div className="text-[11px] text-slate-500 truncate">{user?.roleLabel}</div>
                </div>
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-white border border-slate-200 rounded-xl shadow-xl py-1.5 z-40">
                  <div className="px-4 py-2 border-b border-slate-100">
                    <div className="text-xs font-semibold text-[#0F2942] truncate">{user?.fullName}</div>
                    <div className="text-xs text-slate-500 truncate">{user?.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onNavigate('settings');
                    }}
                    className="w-full px-4 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 flex items-center gap-2 cursor-pointer"
                  >
                    <Settings className="w-4 h-4 text-slate-400" />
                    Settings &amp; Profile
                  </button>
                  <button
                    type="button"
                    onClick={logout}
                    className="w-full px-4 py-2 text-left text-sm text-[#B91C1C] hover:bg-red-50 flex items-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-4 h-4" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1480px] w-full mx-auto print-container">
          {children}
        </main>
      </div>
    </div>
  );
}
