import { useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { useNotifications } from '@/hooks/useNotifications';
import { usePageAccess } from '@/hooks/usePageAccess';
import { useApprovalsCount } from '@/hooks/useApprovalsCount';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  LayoutDashboard,
  Users,
  MessageSquare,
  Settings,
  Bell,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Target,
  FileText,
  UserCog,
  TrendingUp,
  X,
  ListChecks,
  Plane,
  PlaneTakeoff,
  ClipboardCheck,
  CalendarClock,
  Gauge,
  Goal,
} from 'lucide-react';
import pfMarkWhite from '@/assets/pf-mark-sand.png';
import pfLogoWhite from '@/assets/pf-logo-sand.png';
import { EditNameDialog } from '@/components/layout/EditNameDialog';

const salesNavItems = [
  { icon: LayoutDashboard, label: 'Dashboard', path: '/dashboard' },
  { icon: TrendingUp, label: 'Flights', path: '/leads' },
  { icon: Goal, label: 'Sales Target', path: '/sales-target' },
  { icon: Users, label: 'Accounts', path: '/crm' },
  { icon: Target, label: 'My KPIs', path: '/kpis' },
  { icon: MessageSquare, label: 'Messages', path: '/messages' },
  { icon: CalendarClock, label: 'Shift Schedule', path: '/shift-schedule' },
];

const opsNavItems = [
  { icon: LayoutDashboard, label: 'Dashboard', path: '/dashboard' },
  { icon: ListChecks, label: 'Request Queue', path: '/request-queue' },
  { icon: PlaneTakeoff, label: 'Flights', path: '/flights' },
  { icon: FileText, label: 'Quotations', path: '/quotations' },
  { icon: Plane, label: 'Aircraft & Operators', path: '/aircraft' },
  { icon: Target, label: 'My KPIs', path: '/kpis' },
  { icon: MessageSquare, label: 'Messages', path: '/messages' },
  { icon: CalendarClock, label: 'Shift Schedule', path: '/shift-schedule' },
];

// Senior Operations gets everything a regular Ops rep sees, plus the
// team-wide performance report (per Yousif's own request) - regular Ops
// doesn't get this item.
const seniorOpsNavItems = [
  ...opsNavItems,
  { icon: Gauge, label: 'Team Performance', path: '/team-performance' },
];

const adminNavItems = [
  { icon: LayoutDashboard, label: 'Dashboard', path: '/dashboard' },
  { icon: UserCog, label: 'Users', path: '/users' },
  { icon: TrendingUp, label: 'Flights', path: '/leads' },
  { icon: Goal, label: 'Sales Target', path: '/sales-target' },
  { icon: Users, label: 'Accounts', path: '/crm' },
  { icon: ListChecks, label: 'Request Queue', path: '/request-queue' },
  { icon: FileText, label: 'Quotations', path: '/quotations' },
  { icon: ClipboardCheck, label: 'Approvals', path: '/approvals' },
  { icon: Plane, label: 'Aircraft & Operators', path: '/aircraft' },
  { icon: Gauge, label: 'Team Performance', path: '/team-performance' },
  { icon: Target, label: 'KPIs', path: '/kpis' },
  { icon: MessageSquare, label: 'Messages', path: '/messages' },
  { icon: CalendarClock, label: 'Shift Schedule', path: '/shift-schedule' },
  { icon: Settings, label: 'Settings', path: '/settings' },
];

interface SidebarProps {
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

export function Sidebar({ mobileOpen = false, onMobileClose }: SidebarProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [editNameOpen, setEditNameOpen] = useState(false);
  const { user, logout, effectiveRole } = useAuth();
  const { unreadCount } = useNotifications();
  const approvalsCount = useApprovalsCount();
  const navigate = useNavigate();
  const location = useLocation();

  const isAdminOrSuperAdmin = effectiveRole === 'admin' || effectiveRole === 'super_admin';
  const { data: pageAccess = [] } = usePageAccess();
  const closedPaths = new Set(pageAccess.filter((p) => !p.enabled).map((p) => p.path));

  const rawNavItems = isAdminOrSuperAdmin
    ? adminNavItems
    : effectiveRole === 'senior_operations'
    ? seniorOpsNavItems
    : effectiveRole === 'operations'
    ? opsNavItems
    : salesNavItems;

  // Admin's own nav always shows everything, closed or not, so they can
  // still reach a page to reopen it. Sales/Ops only see what's actually
  // open — matches what they'd really get if they tried to navigate
  // there directly.
  const navItems = isAdminOrSuperAdmin ? rawNavItems : rawNavItems.filter((item) => !closedPaths.has(item.path));

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const handleNavigate = (path: string) => {
    navigate(path);
    onMobileClose?.();
  };

  return (
    <>
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={onMobileClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          'fixed left-0 top-0 z-40 h-screen bg-sidebar text-sidebar-foreground transition-all duration-300 flex flex-col',
          collapsed ? 'md:w-20' : 'md:w-64',
          'w-64',
          mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        )}
      >
        {/* Logo */}
        <div className="flex h-16 items-center justify-between px-4 border-b border-sidebar-border">
          <div className="flex items-center gap-2.5 flex-1 min-w-0 overflow-hidden">
            {collapsed ? (
              <img src={pfMarkWhite} alt="Private Fleet" className="h-9 w-9 shrink-0 object-contain" />
            ) : (
              <img src={pfLogoWhite} alt="Private Fleet" className="h-9 w-auto shrink-0 object-contain" />
            )}
          </div>
          {/* Mobile close */}
          <Button
            variant="ghost"
            size="icon"
            onClick={onMobileClose}
            className="text-sidebar-foreground hover:bg-accent/20 md:hidden"
          >
            <X className="h-5 w-5" />
          </Button>
          {/* Desktop collapse */}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setCollapsed(!collapsed)}
            className="text-sidebar-foreground hover:bg-accent/20 hidden md:inline-flex"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </Button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 py-4 px-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const isActive = location.pathname === item.path;
            return (
              <button
                key={item.path}
                onClick={() => handleNavigate(item.path)}
                className={cn(
                  'w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all duration-200',
                  isActive
                    ? 'bg-accent text-accent-foreground shadow-blue'
                    : 'text-sidebar-foreground/70 hover:bg-accent/20 hover:text-sidebar-foreground'
                )}
              >
                <div className="relative shrink-0">
                  <item.icon className="h-5 w-5" />
                  {item.path === '/approvals' && approvalsCount > 0 && (
                    <span className="absolute -top-1.5 -right-1.5 h-4 w-4 rounded-full bg-accent text-[10px] font-bold text-accent-foreground flex items-center justify-center">
                      {approvalsCount > 9 ? '9+' : approvalsCount}
                    </span>
                  )}
                </div>
                <span className={cn('font-medium', collapsed && 'md:hidden')}>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Bottom section */}
        <div className="p-3 border-t border-sidebar-border space-y-2">
          <button
            onClick={() => handleNavigate('/notifications')}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sidebar-foreground/70 hover:bg-accent/20 hover:text-sidebar-foreground transition-all duration-200"
          >
            <div className="relative">
              <Bell className="h-5 w-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-accent text-[10px] font-bold text-accent-foreground flex items-center justify-center">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </div>
            <span className={cn('font-medium', collapsed && 'md:hidden')}>Notifications</span>
          </button>

          {user && (
            <button
              type="button"
              onClick={() => setEditNameOpen(true)}
              title="Edit your name"
              className={cn(
                'w-full flex items-center gap-3 px-3 py-2 rounded-lg text-left hover:bg-sidebar-accent/50 transition-colors',
                collapsed && 'md:hidden'
              )}
            >
              <div className="h-9 w-9 rounded-full bg-accent/20 flex items-center justify-center shrink-0">
                <span className="text-sm font-semibold">{user.name.charAt(0)}</span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{user.name}</p>
                <p className="text-xs text-sidebar-foreground/50 capitalize">
                  {effectiveRole === 'super_admin' ? 'Super Admin' : effectiveRole}
                </p>
              </div>
            </button>
          )}

          <button
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sidebar-foreground/70 hover:bg-destructive/20 hover:text-destructive transition-all duration-200"
          >
            <LogOut className="h-5 w-5" />
            <span className={cn('font-medium', collapsed && 'md:hidden')}>Sign Out</span>
          </button>
        </div>
      </aside>

      <EditNameDialog open={editNameOpen} onOpenChange={setEditNameOpen} />
    </>
  );
}
