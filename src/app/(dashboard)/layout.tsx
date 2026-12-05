'use client';

import React, { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  TrendingUp,
  LayoutDashboard,
  Wallet,
  Tag,
  Receipt,
  FileSpreadsheet,
  Target,
  Repeat,
  CreditCard,
  Landmark,
  Briefcase,
  Compass,
  BrainCircuit,
  Bot,
  Settings,
  LogOut,
  User,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Download,
  Sun,
  Moon,
} from 'lucide-react';
import { ThemeToggle, useTheme } from '@/components/theme/ThemeProvider';
import { isPwaInstalled } from '@/components/pwa/PwaRegistrar';
import { BrandLogo } from '@/components/ui/BrandLogo';

interface AuthUserProfile {
  id: string;
  name: string;
  email: string;
  currency: string;
  timezone: string;
}

interface NavItem {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'core' | 'finance' | 'tools';
}

const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', href: '/dashboard', icon: LayoutDashboard, group: 'core' },
  { label: 'Transactions', href: '/transactions', icon: Receipt, group: 'core' },
  { label: 'Intelligence', href: '/intelligence', icon: BrainCircuit, group: 'core' },
  { label: 'Zera', href: '/assistant', icon: Bot, group: 'core' },
  { label: 'Accounts', href: '/accounts', icon: Wallet, group: 'finance' },
  { label: 'Budgets', href: '/budgets', icon: Target, group: 'finance' },
  { label: 'Recurring', href: '/recurring-transactions', icon: Repeat, group: 'finance' },
  { label: 'Subscriptions', href: '/subscriptions', icon: CreditCard, group: 'finance' },
  { label: 'Loans', href: '/loans', icon: Landmark, group: 'finance' },
  { label: 'Investments', href: '/investments', icon: TrendingUp, group: 'finance' },
  { label: 'Assets', href: '/assets', icon: Briefcase, group: 'finance' },
  { label: 'Goals', href: '/goals', icon: Compass, group: 'finance' },
  { label: 'Categories', href: '/categories', icon: Tag, group: 'tools' },
  { label: 'Imports', href: '/imports', icon: FileSpreadsheet, group: 'tools' },
  { label: 'Settings', href: '/settings', icon: Settings, group: 'tools' },
];

const MOBILE_PRIMARY_TABS = NAV_ITEMS.filter((item) => item.group === 'core');
const MOBILE_MORE_ITEMS = NAV_ITEMS.filter((item) => item.group !== 'core');

function subscribeSidebar(cb: () => void) {
  window.addEventListener('wealthos:sidebar-change', cb);
  window.addEventListener('storage', cb);
  return () => {
    window.removeEventListener('wealthos:sidebar-change', cb);
    window.removeEventListener('storage', cb);
  };
}

function getSidebarSnapshot(): boolean {
  try {
    return localStorage.getItem('wealthos_sidebar_collapsed') === 'true';
  } catch {
    return false;
  }
}

function subscribePwaInstall(cb: () => void) {
  window.addEventListener('wealthos:pwa-install-available', cb);
  window.addEventListener('wealthos:pwa-installed', cb);
  const mq =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(display-mode: standalone)')
      : null;
  mq?.addEventListener('change', cb);
  return () => {
    window.removeEventListener('wealthos:pwa-install-available', cb);
    window.removeEventListener('wealthos:pwa-installed', cb);
    mq?.removeEventListener('change', cb);
  };
}

function getPwaInstallSnapshot(): boolean {
  return (
    typeof window !== 'undefined' &&
    !isPwaInstalled() &&
    Boolean(window.__wealthosInstallPrompt)
  );
}

function DashboardLayoutContent({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();

  const [profile, setProfile] = useState<AuthUserProfile | null>(null);
  const [moreOpenPathname, setMoreOpenPathname] = useState<string | null>(null);
  const isMoreOpen = moreOpenPathname === pathname;
  const [isSheetClosing, setIsSheetClosing] = useState(false);
  const [isSheetExpanded, setIsSheetExpanded] = useState(false);
  const [sheetDragY, setSheetDragY] = useState(0);
  const [isSheetDragging, setIsSheetDragging] = useState(false);
  const sheetContentRef = useRef<HTMLDivElement | null>(null);
  const touchStartYRef = useRef<number | null>(null);
  const touchStartTimeRef = useRef<number>(0);
  const rawDeltaYRef = useRef<number>(0);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetSheetGesture = () => {
    setIsSheetExpanded(false);
    setSheetDragY(0);
    setIsSheetDragging(false);
    touchStartYRef.current = null;
    rawDeltaYRef.current = 0;
  };

  const closeMoreDrawer = () => {
    if (isSheetClosing) return;
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsSheetDragging(false);
    setSheetDragY(0);
    touchStartYRef.current = null;
    rawDeltaYRef.current = 0;
    setIsSheetClosing(true);
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setMoreOpenPathname(null);
      setIsSheetClosing(false);
      resetSheetGesture();
    }, 260);
  };

  const setIsMoreOpen = (open: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof open === 'function' ? open(isMoreOpen) : open;
    if (!next) {
      closeMoreDrawer();
      return;
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setIsSheetClosing(false);
    setMoreOpenPathname(pathname);
    resetSheetGesture();
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  const handleSheetTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length !== 1) return;
    touchStartYRef.current = e.touches[0].clientY;
    touchStartTimeRef.current = performance.now();
    rawDeltaYRef.current = 0;
  };

  const handleSheetTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStartYRef.current === null || e.touches.length !== 1) return;
    const deltaY = e.touches[0].clientY - touchStartYRef.current;
    rawDeltaYRef.current = deltaY;

    if (!isSheetExpanded) {
      setIsSheetDragging(true);
      setSheetDragY(deltaY >= 0 ? deltaY : Math.max(-36, deltaY * 0.3));
      return;
    }

    const scrollTop = sheetContentRef.current?.scrollTop ?? 0;
    if (deltaY > 0 && scrollTop <= 0) {
      setIsSheetDragging(true);
      setSheetDragY(deltaY);
    }
  };

  const handleSheetTouchEnd = () => {
    if (touchStartYRef.current === null) return;
    const deltaY = rawDeltaYRef.current;
    const elapsedMs = Math.max(1, performance.now() - touchStartTimeRef.current);
    const velocity = deltaY / elapsedMs;

    touchStartYRef.current = null;
    rawDeltaYRef.current = 0;
    setIsSheetDragging(false);

    if (!isSheetExpanded) {
      if (deltaY <= -60) {
        setIsSheetExpanded(true);
        setSheetDragY(0);
      } else if (deltaY >= 100 || (deltaY > 40 && velocity > 0.55)) {
        closeMoreDrawer();
      } else {
        setSheetDragY(0);
      }
      return;
    }

    if (deltaY >= 180 || (deltaY > 80 && velocity > 0.75)) {
      closeMoreDrawer();
    } else if (deltaY >= 70) {
      setIsSheetExpanded(false);
      setSheetDragY(0);
    } else {
      setSheetDragY(0);
    }
  };
  const isSidebarCollapsed = useSyncExternalStore(
    subscribeSidebar,
    getSidebarSnapshot,
    () => false
  );
  const canInstallPwa = useSyncExternalStore(
    subscribePwaInstall,
    getPwaInstallSnapshot,
    () => false
  );
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useEffect(() => {
    async function fetchMe() {
      try {
        const response = await fetch('/api/v1/auth/me');
        if (!response.ok) {
          router.push('/login');
          return;
        }

        const data = await response.json();
        if (data.success && data.data) {
          setProfile(data.data.user);
        } else {
          router.push('/login');
        }
      } catch {
        router.push('/login');
      }
    }

    fetchMe();
  }, [router]);

  const isMoreDrawerMounted = isMoreOpen || isSheetClosing;

  useEffect(() => {
    if (!isMoreDrawerMounted) return;

    const scrollY = window.scrollY;
    const html = document.documentElement;
    const body = document.body;

    const prevHtmlOverflow = html.style.overflow;
    const prevHtmlOverscrollBehavior = html.style.overscrollBehavior;
    const prevBodyOverflow = body.style.overflow;
    const prevBodyOverscrollBehavior = body.style.overscrollBehavior;
    const prevBodyPosition = body.style.position;
    const prevBodyTop = body.style.top;
    const prevBodyLeft = body.style.left;
    const prevBodyRight = body.style.right;
    const prevBodyWidth = body.style.width;

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    body.style.position = 'fixed';
    body.style.top = `-${scrollY}px`;
    body.style.left = '0';
    body.style.right = '0';
    body.style.width = '100%';

    return () => {
      html.style.overflow = prevHtmlOverflow;
      html.style.overscrollBehavior = prevHtmlOverscrollBehavior;
      body.style.overflow = prevBodyOverflow;
      body.style.overscrollBehavior = prevBodyOverscrollBehavior;
      body.style.position = prevBodyPosition;
      body.style.top = prevBodyTop;
      body.style.left = prevBodyLeft;
      body.style.right = prevBodyRight;
      body.style.width = prevBodyWidth;
      window.scrollTo(0, scrollY);
    };
  }, [isMoreDrawerMounted]);

  const toggleSidebar = () => {
    const next = !isSidebarCollapsed;
    try {
      localStorage.setItem('wealthos_sidebar_collapsed', String(next));
      window.dispatchEvent(new CustomEvent('wealthos:sidebar-change'));
    } catch {
      // Ignore storage access errors
    }
  };

  const handleInstallPwa = async () => {
    const promptEvent = window.__wealthosInstallPrompt;
    if (!promptEvent) return;
    await promptEvent.prompt();
    await promptEvent.userChoice;
    window.__wealthosInstallPrompt = null;
    window.dispatchEvent(new CustomEvent('wealthos:pwa-installed'));
  };

  const handleLogout = async () => {
    setIsLoggingOut(true);
    try {
      await fetch('/api/v1/auth/logout', { method: 'POST' });
      router.push('/login');
      router.refresh();
    } catch {
      router.push('/login');
    }
  };

  const activeItem =
    NAV_ITEMS.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`)) ??
    NAV_ITEMS[0];
  const isMoreRouteActive = MOBILE_MORE_ITEMS.some(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  );

  const groupedSections: Array<{ key: NavItem['group']; label: string }> = [
    { key: 'core', label: 'Overview' },
    { key: 'finance', label: 'Money & Planning' },
    { key: 'tools', label: 'Workspace' },
  ];

  return (
    <div className="wealthos-shell min-h-dvh bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex flex-col md:flex-row transition-colors duration-200 overflow-x-clip">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden md:flex flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shrink-0 sticky top-0 h-screen justify-between transition-[width] duration-200 ${isSidebarCollapsed ? 'w-[76px]' : 'w-64'
          }`}
      >
        <div className="p-3.5 space-y-4 flex-1 overflow-y-auto">
          {/* Logo & Collapse */}
          <div className={`flex items-center ${isSidebarCollapsed ? 'justify-center' : 'justify-between gap-2'}`}>
            <Link
              href="/dashboard"
              title="WealthOS Dashboard"
              className="flex items-center gap-2.5 group min-w-0"
            >
              <BrandLogo size="md" />
              {!isSidebarCollapsed && (
                <div className="min-w-0">
                  <span className="text-base font-bold tracking-tight text-slate-900 dark:text-white block truncate">
                    WealthOS
                  </span>
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                    Personal Finance
                  </span>
                </div>
              )}
            </Link>
            {!isSidebarCollapsed && (
              <div className="flex items-center gap-1 shrink-0">
                <ThemeToggle compact />
                <button
                  type="button"
                  onClick={toggleSidebar}
                  aria-label="Collapse sidebar"
                  title="Collapse sidebar"
                  className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <PanelLeftClose className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {
            isSidebarCollapsed && (
              <div className="flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={toggleSidebar}
                  aria-label="Expand sidebar"
                  title="Expand sidebar"
                  className="w-10 h-10 flex items-center justify-center rounded-xl text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
                <ThemeToggle compact />
              </div>
            )
          }

          {/* Grouped Navigation Links */}
          <nav aria-label="Primary Navigation" className="space-y-4">
            {groupedSections.map((section) => {
              const items = NAV_ITEMS.filter((i) => i.group === section.key);
              return (
                <div key={section.key} className="space-y-1">
                  {!isSidebarCollapsed && (
                    <p className="px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                      {section.label}
                    </p>
                  )}
                  {items.map((item) => {
                    const Icon = item.icon;
                    const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        title={isSidebarCollapsed ? item.label : undefined}
                        aria-label={item.label}
                        className={`flex items-center ${isSidebarCollapsed ? 'justify-center px-2 py-2.5' : 'gap-3 px-3 py-2'
                          } rounded-xl text-sm font-medium transition-colors ${isActive
                            ? 'bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30 font-semibold'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:bg-slate-800/60 border border-transparent'
                          }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                            }`}
                        />
                        {!isSidebarCollapsed && <span className="truncate">{item.label}</span>}
                      </Link>
                    );
                  })}
                </div>
              );
            })}
          </nav>
        </div>

        {/* User Card & Logout */}
        <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/40">
          <div className={`flex items-center ${isSidebarCollapsed ? 'flex-col gap-2' : 'justify-between gap-2'}`}>
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-blue-50 dark:bg-slate-800 border border-blue-200 dark:border-slate-700 flex items-center justify-center text-xs font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                {profile?.name?.charAt(0).toUpperCase() || <User className="w-3.5 h-3.5" />}
              </div>
              {!isSidebarCollapsed && (
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {profile?.name || 'Loading...'}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                    {profile?.currency || 'INR'}
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={handleLogout}
              disabled={isLoggingOut}
              title="Sign Out"
              aria-label="Sign Out"
              className="p-2 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 rounded-lg transition-colors cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Compact App Bar */}
      <header className="md:hidden sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#111827]/95 backdrop-blur-md pt-safe">
        <div className="flex items-center justify-between px-3.5 h-13">
          <Link href="/dashboard" className="flex items-center gap-2.5 min-w-0">
            <BrandLogo size="sm" />
            <div className="min-w-0">
              <span className="text-sm font-bold text-slate-900 dark:text-white block truncate leading-tight">
                {activeItem.label}
              </span>
              <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 block leading-tight">
                WealthOS
              </span>
            </div>
          </Link>
        </div>
      </header>

      {/* Main Dynamic Viewport */}
      <main className="flex-1 flex flex-col min-w-0 overflow-x-clip">
        {children}
      </main>

      {/* Mobile Floating Dock Navigation (hidden on /assistant so chat composer owns the bottom edge) */}
      {!(pathname === '/assistant' || pathname?.startsWith('/assistant/')) && (
        <nav
          aria-label="Mobile Primary Navigation"
          className="md:hidden fixed inset-x-0 bottom-[max(0.75rem,env(safe-area-inset-bottom,0px))] z-40 pointer-events-none flex justify-center px-2.5"
        >
          <div className="pointer-events-auto flex items-center justify-between gap-0.5 sm:gap-1.5 px-2 py-1.5 rounded-full border border-slate-200/90 dark:border-slate-700/80 bg-white/92 dark:bg-[#111827]/92 backdrop-blur-xl shadow-[0_8px_30px_rgba(15,23,42,0.12)] dark:shadow-[0_10px_32px_rgba(0,0,0,0.45)] max-w-[calc(100vw-1.25rem)]">
            {MOBILE_PRIMARY_TABS.map((item) => {
              const Icon = item.icon;
              const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? 'page' : undefined}
                  className={`flex flex-col items-center justify-center gap-0.5 min-w-[54px] sm:min-w-[64px] min-h-[46px] px-1.5 sm:px-2.5 py-1 rounded-full transition-all duration-200 ${isActive
                    ? 'text-blue-600 dark:text-blue-400 font-semibold'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                >
                  <div
                    className={`w - 9 h - 7 flex items - center justify - center rounded - full transition - colors duration - 200 ${isActive ? 'bg-blue-600/12 dark:bg-blue-500/20' : ''
                      }`}
                  >
                    <Icon className="w-[18px] h-[18px]" />
                  </div>
                  <span className="text-[9.5px] sm:text-[10px] tracking-tight leading-none truncate max-w-[56px] sm:max-w-[68px]">
                    {item.label}
                  </span>
                </Link>
              );
            })}

            <button
              type="button"
              onClick={() => setIsMoreOpen((prev) => !prev)}
              aria-expanded={isMoreOpen}
              aria-label="More navigation modules"
              className={`flex flex-col items-center justify-center gap-0.5 min-w-[54px] sm:min-w-[64px] min-h-[46px] px-1.5 sm:px-2.5 py-1 rounded-full transition-all duration-200 cursor-pointer ${isMoreOpen || isMoreRouteActive
                ? 'text-blue-600 dark:text-blue-400 font-semibold'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
            >
              <div
                className={`w-9 h-7 flex items-center justify-center rounded-full transition-colors duration-200 ${isMoreOpen || isMoreRouteActive ? 'bg-blue-600/12 dark:bg-blue-500/20' : ''
                  }`}
              >
                <MoreHorizontal className="w-[18px] h-[18px]" />
              </div>
              <span className="text-[9.5px] sm:text-[10px] tracking-tight leading-none">
                More
              </span>
            </button>
          </div>
        </nav>
      )}

      {/* Mobile More Modules Bottom Sheet */}
      {(isMoreOpen || isSheetClosing) && (
        <div
          className={`md:hidden fixed inset-0 z-50 flex items-end bg-transparent backdrop-blur-md touch-none overscroll-none transition-opacity duration-200 ${isSheetClosing ? 'opacity-0 pointer-events-none' : 'opacity-100'
            }`}
          role="dialog"
          aria-modal="true"
          aria-label="All Modules Navigation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeMoreDrawer();
          }}
        >
          <div
            onTouchStart={handleSheetTouchStart}
            onTouchMove={handleSheetTouchMove}
            onTouchEnd={handleSheetTouchEnd}
            onTouchCancel={handleSheetTouchEnd}
            style={{
              transform: isSheetClosing
                ? 'translateY(100%)'
                : sheetDragY !== 0
                  ? `translateY(${sheetDragY}px)`
                  : undefined,
              transition: isSheetClosing
                ? 'transform 260ms cubic-bezier(0.32, 0.72, 0, 1)'
                : undefined,
            }}
            className={`w-full bg-white dark:bg-[#111827] border-t border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden pb-safe overscroll-contain ${isSheetExpanded
              ? 'h-[100dvh] rounded-none pt-safe touch-pan-y'
              : 'h-[74dvh] max-h-[74dvh] rounded-t-3xl touch-none'
              } ${isSheetDragging
                ? 'transition-none'
                : isSheetClosing
                  ? ''
                  : 'transition-all duration-200 ease-out'
              }`}
          >
            <div className="flex justify-center pt-3 pb-1.5 shrink-0" aria-hidden="true">
              <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
            </div>

            <div className="px-4 pb-3 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">All Modules</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {profile?.name ? `${profile.name} · ${profile.currency}` : 'WealthOS Navigation'}
              </p>
            </div>

            <div
              ref={sheetContentRef}
              className={`flex-1 p-4 space-y-5 overscroll-contain ${isSheetExpanded ? 'overflow-y-auto touch-pan-y' : 'overflow-hidden touch-none'
                }`}
            >
              <div className="grid grid-cols-2 gap-2.5">
                {MOBILE_MORE_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={closeMoreDrawer}
                      className={`flex items-center gap-3 px-3.5 py-3 min-h-[48px] rounded-xl border text-sm font-medium transition-colors ${isActive
                        ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30 font-semibold'
                        : 'bg-slate-50/70 dark:bg-slate-900/50 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${isActive ? 'text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                          }`}
                      />
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                })}
              </div>

              {/* App & Appearance */}
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  App &amp; Appearance
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTheme('light')}
                    aria-pressed={resolvedTheme === 'light'}
                    className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${resolvedTheme === 'light'
                      ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30'
                      : 'bg-slate-50/70 dark:bg-slate-900/50 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                      }`}
                  >
                    <Sun className="w-4 h-4 shrink-0" />
                    <span>Light Mode</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTheme('dark')}
                    aria-pressed={resolvedTheme === 'dark'}
                    className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${resolvedTheme === 'dark'
                      ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/30'
                      : 'bg-slate-50/70 dark:bg-slate-900/50 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                      }`}
                  >
                    <Moon className="w-4 h-4 shrink-0" />
                    <span>Dark Mode</span>
                  </button>
                </div>

                {canInstallPwa && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsMoreOpen(false);
                      void handleInstallPwa();
                    }}
                    aria-label="Install WealthOS App"
                    className="w-full min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>Install WealthOS App</span>
                  </button>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-blue-50 dark:bg-slate-800 border border-blue-200 dark:border-slate-700 flex items-center justify-center text-sm font-semibold text-blue-600 dark:text-blue-400 shrink-0">
                    {profile?.name?.charAt(0).toUpperCase() || <User className="w-4 h-4" />}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                      {profile?.name || 'User'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {profile?.email || ''}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleLogout}
                  disabled={isLoggingOut}
                  className="min-h-[44px] px-4 rounded-xl flex items-center gap-2 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-500/10 border border-rose-200/70 dark:border-rose-500/20 cursor-pointer shrink-0"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )
      }
    </div >
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh bg-[#F8FAFC] dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 flex items-center justify-center text-sm">
          Loading workspace...
        </div>
      }
    >
      <DashboardLayoutContent>{children}</DashboardLayoutContent>
    </Suspense>
  );
}
