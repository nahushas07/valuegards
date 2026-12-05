/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import {
  Activity,
  ArrowLeftRight,
  BarChart3,
  Bell,
  Calendar,
  ChevronLeft,
  ChevronRight,
  CreditCard,
  FileSpreadsheet,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  PiggyBank,
  Receipt,
  Repeat,
  Settings,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { auth } from './lib/firebase.ts';
import { apiRequest, clearAuthMemory, getAuthMode, setFirebaseAuthMode } from './lib/api.ts';
import type { FinancialOverview, NavSection, UserProfile } from './types/finance.ts';
import { BrandLogo } from './components/BrandLogo.tsx';
import { AuthScreen } from './components/AuthScreen.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { TransactionsPage } from './pages/TransactionsPage.tsx';
import { IncomePage } from './pages/IncomePage.tsx';
import { ExpensesPage } from './pages/ExpensesPage.tsx';
import { BudgetsPage } from './pages/BudgetsPage.tsx';
import { SubscriptionsPage } from './pages/SubscriptionsPage.tsx';
import { LoansPage } from './pages/LoansPage.tsx';
import { BillsPage } from './pages/BillsPage.tsx';
import { CalendarPage } from './pages/CalendarPage.tsx';
import { GoalsPage } from './pages/GoalsPage.tsx';
import { FinancialHealthPage } from './pages/FinancialHealthPage.tsx';
import { AnalyticsPage } from './pages/AnalyticsPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { NotificationsPage } from './pages/NotificationsPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'transactions', label: 'Transactions', icon: ArrowLeftRight },
  { id: 'income', label: 'Income', icon: TrendingUp },
  { id: 'expenses', label: 'Expenses', icon: TrendingDown },
  { id: 'budgets', label: 'Budgets', icon: Wallet },
  { id: 'subscriptions', label: 'Subscriptions', icon: Repeat },
  { id: 'loans', label: 'Loans & EMI', icon: Landmark },
  { id: 'bills', label: 'Bills & Payments', icon: Receipt },
  { id: 'calendar', label: 'Payment Calendar', icon: Calendar },
  { id: 'goals', label: 'Savings Goals', icon: PiggyBank },
  { id: 'health', label: 'Financial Health', icon: Activity },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'reports', label: 'Reports', icon: FileSpreadsheet },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'settings', label: 'Profile & Settings', icon: Settings },
];

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [overview, setOverview] = useState<FinancialOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    try {
      const data = await apiRequest<FinancialOverview>('/api/overview');
      setOverview(data);
    } catch (err) {
      console.error('Overview load error:', err);
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  // Listen for Firebase Auth sign-in persistence across reloads
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (fbUser && getAuthMode() !== 'session') {
        try {
          setFirebaseAuthMode();
          const me = await apiRequest<{ user: UserProfile }>('/api/auth/me');
          setUser(me.user);
        } catch (err) {
          console.error('Failed to sync Firebase user:', err);
          setUser(null);
        }
      }
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (user) {
      loadOverview();
    } else {
      setOverview(null);
    }
  }, [user, loadOverview]);

  const handleLogout = async () => {
    try {
      if (auth.currentUser) {
        await signOut(auth);
      }
    } catch {
      // Ignore Firebase sign-out errors
    }
    clearAuthMemory();
    setUser(null);
    setOverview(null);
    setActiveSection('dashboard');
    setMobileMenuOpen(false);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#111210] flex items-center justify-center">
        <div className="space-y-4 text-center">
          <BrandLogo size="lg" />
          <p className="text-xs text-[#77776F]">Initializing workspace...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={(u) => {
          setUser(u);
          setActiveSection('dashboard');
        }}
      />
    );
  }

  const unreadCount = overview?.summary.unreadNotificationsCount ?? 0;
  const activeNavMeta = NAV_ITEMS.find((n) => n.id === activeSection) || NAV_ITEMS[0];

  const handleSelectNav = (id: NavSection) => {
    setActiveSection(id);
    setMobileMenuOpen(false);
  };

  return (
    <div className="min-h-screen bg-[#111210] text-[#F3F0E8] flex">
      {/* Desktop Fixed Sidebar */}
      <aside
        className={`hidden lg:flex flex-col fixed inset-y-0 left-0 z-30 bg-[#181916] border-r border-[#34352F] transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[252px]'
        }`}
      >
        <div className="h-16 px-4 flex items-center justify-between border-b border-[#34352F]">
          <button
            type="button"
            onClick={() => handleSelectNav('dashboard')}
            className="text-left focus-visible:outline-none cursor-pointer"
            aria-label="VALUEGUARDS Dashboard"
          >
            <BrandLogo compact={sidebarCollapsed} size="md" />
          </button>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={sidebarCollapsed ? 'Expand navigation' : 'Collapse navigation'}
            className="p-1.5 text-[#77776F] hover:text-[#F3F0E8] hover:bg-[#272823] rounded cursor-pointer"
          >
            {sidebarCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-3 px-2.5 space-y-0.5" aria-label="Primary navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectNav(item.id)}
                title={sidebarCollapsed ? item.label : undefined}
                className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded text-sm transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#272823] text-[#F3F0E8] font-medium'
                    : 'text-[#A5A49A] hover:text-[#F3F0E8] hover:bg-[#20211E]'
                }`}
              >
                <span className="inline-flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? 'text-[#C6A66A]' : 'text-[#77776F]'}`}
                  />
                  {!sidebarCollapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
                </span>
                {!sidebarCollapsed && item.id === 'notifications' && unreadCount > 0 && (
                  <span className="text-xs font-mono tabular-nums text-[#C6A66A] shrink-0">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#34352F]">
          <button
            type="button"
            onClick={handleLogout}
            title={sidebarCollapsed ? 'Sign Out' : undefined}
            className="w-full flex items-center gap-3 px-3 py-2 rounded text-sm text-[#A5A49A] hover:text-[#F3F0E8] hover:bg-[#272823] transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4 shrink-0 text-[#77776F]" />
            {!sidebarCollapsed && <span className="whitespace-nowrap">Sign Out</span>}
          </button>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/75"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-[#181916] border-r border-[#34352F] flex flex-col h-full">
            <div className="h-14 px-4 flex items-center justify-between border-b border-[#34352F]">
              <BrandLogo size="md" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="p-2 text-[#A5A49A] hover:text-[#F3F0E8] cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNav(item.id)}
                    className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded text-sm cursor-pointer ${
                      active
                        ? 'bg-[#272823] text-[#F3F0E8] font-medium'
                        : 'text-[#A5A49A] hover:text-[#F3F0E8]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-3">
                      <Icon className={`w-4 h-4 ${active ? 'text-[#C6A66A]' : 'text-[#77776F]'}`} />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span className="text-xs font-mono tabular-nums text-[#C6A66A]">
                        {unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-[#34352F]">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded text-sm text-[#A5A49A] hover:text-[#F3F0E8] hover:bg-[#272823] cursor-pointer"
              >
                <LogOut className="w-4 h-4 text-[#77776F]" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div
        className={`flex-1 flex flex-col min-w-0 transition-[margin] duration-200 ${
          sidebarCollapsed ? 'lg:ml-[72px]' : 'lg:ml-[252px]'
        }`}
      >
        {/* Clean Top Navigation Header */}
        <header className="sticky top-0 z-20 h-14 sm:h-16 bg-[#111210]/95 backdrop-blur-sm border-b border-[#34352F] px-4 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-[#A5A49A] hover:text-[#F3F0E8] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden">
              <BrandLogo size="sm" />
            </div>
            <div className="hidden lg:flex items-center gap-2 text-xs text-[#A5A49A] min-w-0">
              <span>VALUEGUARDS</span>
              <span className="text-[#77776F]">/</span>
              <span className="text-[#F3F0E8] font-medium truncate">{activeNavMeta.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {user.isDemo && (
              <span className="hidden sm:inline text-xs text-[#D2A65F] whitespace-nowrap">
                Demo Account · Sample Data
              </span>
            )}

            <button
              type="button"
              onClick={() => handleSelectNav('notifications')}
              aria-label="Open notifications"
              className="inline-flex items-center gap-1.5 text-xs text-[#A5A49A] hover:text-[#F3F0E8] py-1.5 px-2 rounded hover:bg-[#20211E] cursor-pointer whitespace-nowrap"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="font-mono tabular-nums text-[#C6A66A] font-medium">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleSelectNav('settings')}
              className="inline-flex items-center gap-2 text-xs text-[#F3F0E8] hover:text-[#D8C69E] py-1.5 px-2 rounded hover:bg-[#20211E] cursor-pointer max-w-[190px]"
            >
              <CreditCard className="w-3.5 h-3.5 text-[#C6A66A] shrink-0 hidden sm:block" />
              <span className="truncate">{user.fullName}</span>
            </button>
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-8 py-6 sm:py-8">
          {activeSection === 'dashboard' && (
            <DashboardPage
              user={user}
              overview={overview}
              loading={overviewLoading}
              onRefresh={loadOverview}
              onNavigate={handleSelectNav}
            />
          )}
          {activeSection === 'transactions' && (
            <TransactionsPage user={user} onDataChanged={loadOverview} />
          )}
          {activeSection === 'income' && <IncomePage user={user} onDataChanged={loadOverview} />}
          {activeSection === 'expenses' && <ExpensesPage user={user} onDataChanged={loadOverview} />}
          {activeSection === 'budgets' && <BudgetsPage user={user} onDataChanged={loadOverview} />}
          {activeSection === 'subscriptions' && (
            <SubscriptionsPage user={user} onDataChanged={loadOverview} />
          )}
          {activeSection === 'loans' && <LoansPage user={user} onDataChanged={loadOverview} />}
          {activeSection === 'bills' && <BillsPage user={user} onDataChanged={loadOverview} />}
          {activeSection === 'calendar' && <CalendarPage user={user} onDataChanged={loadOverview} />}
          {activeSection === 'goals' && <GoalsPage user={user} onDataChanged={loadOverview} />}
          {activeSection === 'health' && <FinancialHealthPage user={user} overview={overview} />}
          {activeSection === 'analytics' && <AnalyticsPage user={user} overview={overview} />}
          {activeSection === 'reports' && <ReportsPage user={user} />}
          {activeSection === 'notifications' && (
            <NotificationsPage
              user={user}
              onUserUpdated={setUser}
              onDataChanged={loadOverview}
            />
          )}
          {activeSection === 'settings' && (
            <SettingsPage
              user={user}
              onUserUpdated={setUser}
              onAccountDeleted={handleLogout}
            />
          )}
        </main>
      </div>
    </div>
  );
}
