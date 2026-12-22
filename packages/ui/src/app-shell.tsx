"use client";
import { RouterLink } from "./router-link";
import { ToastProvider } from "./overlays";

import {
  BarChart3,
  Bell,
  Sparkles,
  Building2,
  CalendarDays,
  ClipboardCheck,
  Dumbbell,
  ListChecks,
  ListTodo,
  Magnet,
  HeartPulse,
  Activity,
  Gift,
  Trophy,
  Megaphone,
  MessagesSquare,
  Workflow,
  ScanLine,
  FileText,
  Wallet,
  Contact,
  ClipboardList,
  CreditCard,
  LayoutDashboard,
  Menu,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "./cn";
import { ZemmerLogo } from "./zemmer-logo";

/** Icons by name, so server components can pass nav items (functions can't cross to the client). */
export const NAV_ICONS = {
  dashboard: LayoutDashboard,
  branches: Building2,
  staff: Users,
  settings: Settings,
  audit: ClipboardList,
  plans: CreditCard,
  support: ShieldCheck,
  account: UserCog,
  platform: SlidersHorizontal,
  members: Contact,
  invoices: FileText,
  payments: Wallet,
  bell: Bell,
  scan: ScanLine,
  attendance: ListChecks,
  classes: CalendarDays,
  pt: Dumbbell,
  myday: ClipboardCheck,
  leads: Magnet,
  tasks: ListTodo,
  inbox: MessagesSquare,
  campaigns: Megaphone,
  automations: Workflow,
  retention: HeartPulse,
  fitness: Activity,
  engagement: Trophy,
  rewards: Gift,
  reports: BarChart3,
  copilot: Sparkles,
} satisfies Record<string, LucideIcon>;

export type NavItem = {
  href: string;
  label: string;
  icon: keyof typeof NAV_ICONS;
};

export type AppShellProps = {
  brand: string;
  /** Small label under the brand, e.g. the tenant name. */
  subtitle?: string;
  nav: NavItem[];
  /** Current page path, updated by the host router. */
  currentPath: string;
  /** Header slots: tenant/branch switchers, profile menu, … */
  headerStart?: ReactNode;
  headerEnd?: ReactNode;
  /** Full-width notices above the content (trial, suspension, support access). */
  banner?: ReactNode;
  /** Preview inside another page: no <main> landmark and no skip link. */
  embedded?: boolean;
  children: ReactNode;
};

function isActive(currentPath: string, href: string) {
  return href === "/"
    ? currentPath === "/"
    : currentPath === href || currentPath.startsWith(`${href}/`);
}

/** Responsive layout: sidebar on desktop, slide-in drawer on mobile. */
export function AppShell({
  brand,
  subtitle,
  nav,
  currentPath,
  headerStart,
  headerEnd,
  banner,
  embedded = false,
  children,
}: AppShellProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // A long menu scrolls inside the sidebar; keep the current page's link in view (it may sit
  // below the fold on a laptop screen).
  const sidebarRef = useRef<HTMLElement>(null);
  useEffect(() => {
    sidebarRef.current
      ?.querySelector('[aria-current="page"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [currentPath]);

  const navList = (
    <nav
      aria-label="Main"
      className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain p-3"
    >
      {nav.map((item) => {
        const Icon = NAV_ICONS[item.icon];
        const active = isActive(currentPath, item.href);
        return (
          <RouterLink
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            onClick={() => setOpen(false)}
            className={cn(
              "flex shrink-0 items-center gap-3 rounded-md px-3 py-1.5 text-sm font-medium [@media(min-height:56rem)]:py-2",
              active
                ? "bg-primary text-primary-foreground"
                : "text-foreground hover:bg-background",
            )}
          >
            <Icon aria-hidden="true" className="size-4 shrink-0" />
            <span className="truncate">{item.label}</span>
          </RouterLink>
        );
      })}
    </nav>
  );

  const brandBlock = (
    <div className="flex shrink-0 flex-col gap-1 px-6 py-4">
      {/* The platform logo; `brand` is its accessible name (e.g. "Zemmer Platform"). */}
      <ZemmerLogo title={brand} className="h-7 w-auto self-start" />
      {subtitle && (
        <span className="truncate text-xs text-muted">{subtitle}</span>
      )}
    </div>
  );

  return (
    <ToastProvider>
      <div className="min-h-dvh">
        {!embedded && (
          <a
            href="#main"
            className="sr-only rounded-md bg-surface px-3 py-2 focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50"
          >
            Skip to content
          </a>
        )}

        <aside
          ref={sidebarRef}
          className="fixed inset-y-0 left-0 hidden w-64 flex-col border-r border-border bg-surface lg:flex"
        >
          {brandBlock}
          {navList}
        </aside>

        {open && (
          <div
            className="fixed inset-0 z-40 lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
          >
            <button
              type="button"
              aria-label="Close menu"
              className="absolute inset-0 bg-foreground/40"
              onClick={() => setOpen(false)}
            />
            <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85%] flex-col bg-surface shadow-lg">
              <div className="flex shrink-0 items-center justify-between pr-3">
                {brandBlock}
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setOpen(false)}
                  className="rounded-md p-2 hover:bg-background"
                >
                  <X aria-hidden="true" className="size-5" />
                </button>
              </div>
              {navList}
            </div>
          </div>
        )}

        <div className="flex min-h-dvh flex-col lg:pl-64">
          <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-border bg-surface px-3 sm:px-6">
            <button
              type="button"
              aria-label="Open menu"
              aria-expanded={open}
              onClick={() => setOpen(true)}
              className="rounded-md p-2 hover:bg-background lg:hidden"
            >
              <Menu aria-hidden="true" className="size-5" />
            </button>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {headerStart}
            </div>
            <div className="flex items-center gap-2">{headerEnd}</div>
          </header>
          {banner}
          {embedded ? (
            <div className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</div>
          ) : (
            <main
              id="main"
              className="dashboard-content min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8"
            >
              {children}
            </main>
          )}
        </div>
      </div>
    </ToastProvider>
  );
}
