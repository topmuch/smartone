"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Blocks,
  Building2,
  CreditCard,
  GraduationCap,
  Handshake,
  LayoutDashboard,
  Package,
  ScanLine,
  ScrollText,
  Settings,
  Store,
  Users,
  Megaphone,
  ReceiptText,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { SmartOneLogo } from "@/components/smartone/Logo";
import { LogoutButton, LogoutIconButton } from "@/components/smartone/LogoutButton";

const NAV_ITEMS = [
  { href: "/superadmin/tableau-de-bord", label: "Tableau de bord", icon: LayoutDashboard, exact: true },
  { href: "/superadmin", label: "Résidences", icon: Building2, exact: true },
  { href: "/superadmin/modules", label: "Modules", icon: Blocks, exact: false },
  { href: "/superadmin/packs", label: "Packs", icon: Package, exact: false },
  { href: "/superadmin/ecoles", label: "Écoles", icon: GraduationCap, exact: false },
  { href: "/superadmin/boutiques", label: "Boutiques", icon: Store, exact: false },
  { href: "/superadmin/scans", label: "Journal des scans", icon: ScanLine, exact: false },
  { href: "/superadmin/logs", label: "Logs", icon: ScrollText, exact: false },
  { href: "/superadmin/partenaires", label: "Partenaires", icon: Handshake, exact: false },
  { href: "/superadmin/facturation", label: "Facturation clients", icon: ReceiptText, exact: false },
  { href: "/superadmin/subscriptions", label: "Abonnements cité", icon: CreditCard, exact: false },
  { href: "/superadmin/users", label: "Utilisateurs", icon: Users, exact: false },
  { href: "/superadmin/communication", label: "Communication", icon: Megaphone, exact: false },
  { href: "/superadmin/settings", label: "Paramètres", icon: Settings, exact: false },
] as const;

function isActive(pathname: string, href: string, exact: boolean) {
  return exact ? pathname === href : pathname === href || pathname.startsWith(`${href}/`);
}

export function SuperAdminShell({
  adminName,
  children,
}: {
  adminName: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen bg-background">
      {/* Barre mobile */}
      <header className="sticky top-0 z-40 border-b border-sidebar-border bg-sidebar text-sidebar-foreground lg:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Link href="/" aria-label="SmartOne — accueil">
            <SmartOneLogo dark className="scale-90 origin-left" />
          </Link>
          <div className="flex items-center gap-1.5">
            <span className="rounded-full bg-sidebar-accent px-3 py-1 text-xs font-semibold text-sidebar-accent-foreground">
              Administration
            </span>
            <LogoutIconButton
              redirectTo="/selection-espace"
              className="text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            />
          </div>
        </div>
        <nav aria-label="Navigation administration" className="flex gap-1 overflow-x-auto px-3 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {NAV_ITEMS.map((item) => {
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
          <div className="mt-4 rounded-lg bg-sidebar-accent px-3 py-2">
            <p className="text-[10px] font-medium uppercase tracking-widest text-sidebar-foreground/60">
              Console
            </p>
            <p className="text-sm font-semibold text-sidebar-accent-foreground">Super-administrateur</p>
          </div>
        </div>
        <nav aria-label="Navigation administration" className="flex-1 space-y-1 px-3 py-2">
          {NAV_ITEMS.map((item) => {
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
        <div className="space-y-2 border-t border-sidebar-border px-3 py-4">
          <p className="truncate px-3 text-xs text-sidebar-foreground/50">Connecté : {adminName}</p>
          {/* Déconnexion bien visible : bordure rouge, action destructive. */}
          <LogoutButton
            redirectTo="/selection-espace"
            className="border border-red-200/60 font-semibold text-red-700 hover:border-red-300 hover:bg-red-50 hover:text-red-800 dark:border-red-900/60 dark:text-red-400 dark:hover:border-red-800 dark:hover:bg-red-950/40 dark:hover:text-red-300"
          />
        </div>
      </aside>

      <main className="p-4 lg:pl-64 lg:pr-6 lg:py-8">{children}</main>
    </div>
  );
}
