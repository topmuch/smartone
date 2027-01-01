"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Building2,
  CalendarDays,
  ClipboardList,
  Crown,
  DoorOpen,
  GraduationCap,
  Home,
  LayoutDashboard,
  Megaphone,
  ReceiptText,
  ScrollText,
  Settings,
  Shield,
  ShieldAlert,
  ShoppingBag,
  Store,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { SmartOneLogo } from "@/components/smartone/Logo";
import { LogoutButton, LogoutIconButton } from "@/components/smartone/LogoutButton";
import { ThemeToggle } from "@/components/smartone/ThemeToggle";

const NAV_ITEMS = [
  { href: "/manager", label: "Tableau de bord", icon: LayoutDashboard, exact: true },
  { href: "/manager/housings", label: "Logements", icon: DoorOpen, exact: false },
  { href: "/manager/guards", label: "Gardiens", icon: Shield, exact: false },
  { href: "/manager/announcements", label: "Annonces", icon: Megaphone, exact: false, moduleKey: "annonces" },
  { href: "/manager/reports", label: "Signalements", icon: ClipboardList, exact: false, moduleKey: "signalements" },
  { href: "/manager/espaces", label: "Espaces communs", icon: Building2, exact: false, moduleKey: "espaces" },
  { href: "/manager/factures", label: "Factures & paiements", icon: ReceiptText, exact: false, moduleKey: "factures" },
  { href: "/manager/classifieds", label: "Modération", icon: Store, exact: false, moduleKey: "classifieds" },
  { href: "/manager/lessons", label: "Cours à domicile", icon: GraduationCap, exact: false, moduleKey: "cours" },
  { href: "/manager/marketplace", label: "Marketplace", icon: ShoppingBag, exact: false, moduleKey: "marketplace" },
  { href: "/manager/community", label: "Communauté", icon: CalendarDays, exact: false, moduleKey: "communaute" },
  { href: "/manager/security", label: "Sécurité", icon: ShieldAlert, exact: false, moduleKey: "securite" },
  { href: "/manager/main-courante", label: "Main courante", icon: ScrollText, exact: false },
  { href: "/manager/sos", label: "Historique SOS", icon: ShieldAlert, exact: false, moduleKey: "sos" },
  { href: "/manager/stats", label: "Statistiques", icon: BarChart3, exact: false },
  { href: "/manager/parametres", label: "Paramètres", icon: Settings, exact: true },
] as const;

function isActive(pathname: string, href: string, exact: boolean) {
  return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function ManagerShell({
  residenceName,
  managerName,
  hasResidence,
  moduleStates,
  residenceLogo,
  children,
}: {
  residenceName: string | null;
  managerName: string;
  hasResidence: boolean;
  moduleStates?: Record<string, boolean>;
  residenceLogo?: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  // Menu filtré par les modules activés pour LA résidence du syndic.
  const visible = NAV_ITEMS.filter((item) => {
    if (!moduleStates || !("moduleKey" in item) || !item.moduleKey) return true;
    return moduleStates[item.moduleKey] !== false;
  });

  return (
    <div className="min-h-screen bg-background">
      {/* Barre mobile */}
      <header className="sticky top-0 z-40 border-b border-sidebar-border bg-sidebar text-sidebar-foreground lg:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Link href="/" aria-label="SmartOne — accueil">
            <SmartOneLogo dark className="scale-90 origin-left" />
          </Link>
          <div className="flex items-center gap-1.5">
            {hasResidence && (
              <span className="max-w-[45%] truncate rounded-full bg-sidebar-accent px-3 py-1 text-xs font-semibold text-sidebar-accent-foreground">
                {residenceName}
              </span>
            )}
            <ThemeToggle className="text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
            <LogoutIconButton className="text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
          </div>
        </div>
        <nav aria-label="Navigation syndic" className="flex gap-1 overflow-x-auto px-3 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {visible.map((item) => {
            const Icon = item.icon;
            const active = isActive(pathname, item.href, item.exact);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold transition-colors",
                  active
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "bg-sidebar-accent text-sidebar-accent-foreground/80"
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      {/* Sidebar desktop */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-60 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground lg:flex">
        <div className="px-4 pb-4 pt-6">
          <Link href="/" aria-label="SmartOne — accueil">
            <SmartOneLogo dark />
          </Link>
          {hasResidence && (
            <div className="mt-4 flex items-center gap-2.5 rounded-lg bg-sidebar-accent px-3 py-2">
              {residenceLogo ? (
                <img src={residenceLogo} alt={`Logo ${residenceName}`} className="size-9 shrink-0 rounded-lg object-cover ring-1 ring-white/30" />
              ) : null}
              <div className="min-w-0">
                <p className="text-[10px] font-medium uppercase tracking-widest text-sidebar-foreground/60">Résidence</p>
                <p className="truncate text-sm font-semibold text-sidebar-accent-foreground">{residenceName}</p>
              </div>
            </div>
          )}
        </div>
        <nav aria-label="Navigation syndic" className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {visible.map((item) => {
            const Icon = item.icon;
            const active = isActive(pathname, item.href, item.exact);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  active
                    ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-sm"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                {item.label}
              </Link>
            );
          })}
        </nav>
        <div className="space-y-1 border-t border-sidebar-border px-3 py-4">
          <div className="flex items-center justify-between gap-2 px-1 pb-1">
            <span className="text-xs font-medium text-sidebar-foreground/60">Thème</span>
            <ThemeToggle className="text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
          </div>
          <Link
            href="/"
            className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
          >
            <Home className="h-4.5 w-4.5" />
            Retour au site
          </Link>
          <p className="truncate px-3 pt-2 text-xs text-sidebar-foreground/50">Connecté : {managerName}</p>
          <LogoutButton className="mt-1" />
        </div>
      </aside>

      <main className="p-4 lg:pl-64 lg:pr-6 lg:py-8">{children}</main>
    </div>
  );
}
