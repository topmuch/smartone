"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Bus,
  Clock,
  GraduationCap,
  Home,
  LayoutDashboard,
  Megaphone,
  ReceiptText,
  ScanLine,
  ScrollText,
  Settings,
  Store,
  UserCog,
  Utensils,
  Users,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { SmartOneLogo } from "@/components/smartone/Logo";
import { LogoutButton, LogoutIconButton } from "@/components/smartone/LogoutButton";
import { ThemeToggle } from "@/components/smartone/ThemeToggle";

type NavItem = { href: string; label: string; icon: LucideIcon; exact?: boolean; moduleKey?: string; anyOf?: string[]; roles?: string[] };

const SCHOOL_NAV: NavItem[] = [
  { href: "/school", label: "Tableau de bord", icon: LayoutDashboard, exact: true, roles: ["DIRECTEUR"] },
  { href: "/school/annonces", label: "Annonces", icon: Megaphone, roles: ["DIRECTEUR"] },
  { href: "/school/sorties", label: "Sorties scolaires", icon: Bus, roles: ["DIRECTEUR", "ENSEIGNANT"] },
  { href: "/school/eleves", label: "Élèves & classes", icon: Users, roles: ["DIRECTEUR"] },
  { href: "/school/comptes", label: "Comptes", icon: UserCog, roles: ["DIRECTEUR"] },
  { href: "/school/cantine-bus", label: "Cantine & Bus", icon: Utensils, anyOf: ["cantine", "bus"], roles: ["DIRECTEUR"] },
  { href: "/school/enseignant", label: "Ma classe", icon: BookOpen, roles: ["ENSEIGNANT"] },
  { href: "/school/vigile", label: "Scanner (vigile)", icon: ScanLine, roles: ["DIRECTEUR", "GARDIEN", "ENSEIGNANT"] },
  { href: "/school/logs", label: "Logs", icon: ScrollText, roles: ["DIRECTEUR"] },
  { href: "/school/parametres", label: "Paramètres", icon: Settings, roles: ["DIRECTEUR"] },
];

const BUSINESS_NAV: NavItem[] = [
  { href: "/business", label: "Tableau de bord", icon: LayoutDashboard, exact: true },
  { href: "/business/employes", label: "Employés & boutiques", icon: Users, moduleKey: "employes" },
  { href: "/business/paie", label: "Paie du mois", icon: ReceiptText, moduleKey: "paie" },
];

const PRODUCTS = {
  school: {
    label: "Smart School",
    badge: "Espace école",
    icon: GraduationCap,
    nav: SCHOOL_NAV,
  },
  business: {
    label: "Smart Business",
    badge: "Espace commerce",
    icon: Store,
    nav: BUSINESS_NAV,
  },
} as const;

function isActive(pathname: string, item: NavItem) {
  return item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);
}

/**
 * Coquille des espaces pro (Smart School, Smart Business) — même ergonomie que
 * le dashboard syndic : sidebar émeraude fixe à gauche sur desktop, barre
 * supérieure + navigation horizontale sur mobile, bascule thème clair/sombre.
 */
export function ProShell({
  product,
  userName,
  moduleStates,
  /** Rôle du membre dans l'organisation (school) : filtre le menu — un
   *  enseignant ne voit que « Ma classe », un gardien que le scan. */
  schoolRole,
  /** Logo de l'organisation (école / commerce) — défini dans Paramètres.
   *  Affiché dans la sidebar à côté de la marque SmartOne. */
  orgLogo,
  orgName,
  children,
}: {
  product: keyof typeof PRODUCTS;
  userName: string;
  /** Modules actifs de l'organisation — le menu n'affiche que les modules actifs. */
  moduleStates?: Record<string, boolean>;
  schoolRole?: string;
  orgLogo?: string | null;
  orgName?: string | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const conf = PRODUCTS[product];
  const ProductIcon = conf.icon;
  const visibleNav = conf.nav.filter((item) => {
    if (item.roles?.length && schoolRole && !item.roles.includes(schoolRole)) return false;
    if (!moduleStates) return true;
    if (item.anyOf?.length) return item.anyOf.some((k) => moduleStates[k] !== false);
    if (!item.moduleKey) return true;
    return moduleStates[item.moduleKey] !== false;
  });

  // Thème école : palette premium (vert bouteille + crème) avec sidebar vert
  // foncé comme la page d'accueil — logo clair et mode sombre disponibles.
  const isSchool = product === "school";

  return (
    <div className={cn("min-h-screen bg-background", isSchool && "theme-ecole")}>
      {/* Barre mobile */}
      <header className="sticky top-0 z-40 border-b border-sidebar-border bg-sidebar text-sidebar-foreground lg:hidden">
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <Link href="/" aria-label="SmartOne — accueil">
            <SmartOneLogo dark className="scale-90 origin-left" />
          </Link>
          <div className="flex items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-sidebar-accent px-3 py-1 text-xs font-semibold text-sidebar-accent-foreground">
              <ProductIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {conf.badge}
            </span>
            <ThemeToggle className="text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
            <LogoutIconButton redirectTo={product === "school" ? "/selection-espace" : "/login"} className="text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
          </div>
        </div>
        <nav aria-label={`Navigation ${conf.label}`} className="flex gap-1 overflow-x-auto px-3 pb-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = isActive(pathname, item);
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
          {orgLogo ? (
            <div className="mt-4 flex items-center gap-2.5 rounded-lg bg-sidebar-accent px-3 py-2.5">
              <img src={orgLogo} alt={`Logo ${orgName ?? conf.label}`} className="size-12 shrink-0 rounded-lg object-cover ring-1 ring-white/30" />
              <div className="min-w-0">
                <p className="text-[10px] font-medium uppercase tracking-widest text-sidebar-foreground/60">{conf.badge}</p>
                <p className="truncate text-sm font-semibold text-sidebar-accent-foreground">{orgName ?? conf.label}</p>
              </div>
            </div>
          ) : (
            <div className="mt-4 rounded-lg bg-sidebar-accent px-3 py-2">
              <p className="text-[10px] font-medium uppercase tracking-widest text-sidebar-foreground/60">{conf.badge}</p>
              <p className="truncate text-sm font-semibold text-sidebar-accent-foreground">{orgName ?? conf.label}</p>
            </div>
          )}
        </div>
        <nav aria-label={`Navigation ${conf.label}`} className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = isActive(pathname, item);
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
            <span className="text-xs font-medium text-sidebar-foreground/60">Mode sombre</span>
            <ThemeToggle className="text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" />
          </div>
          {isSchool ? null : (
            <Link
              href="/"
              className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-sidebar-foreground/80 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            >
              <Home className="h-4.5 w-4.5" />
              Retour au site
            </Link>
          )}
          <p className="truncate px-3 pt-2 text-xs text-sidebar-foreground/50">Connecté : {userName}</p>
          <LogoutButton redirectTo={product === "school" ? "/selection-espace" : "/login"} className="mt-1" />
        </div>
      </aside>

      <main className="p-4 lg:pl-64 lg:pr-6 lg:py-8">{children}</main>
    </div>
  );
}
