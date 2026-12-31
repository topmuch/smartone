"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleUserRound, Home, QrCode, Users, Wrench } from "lucide-react";
import { cn } from "@/lib/utils";

const ITEMS: { href: string; label: string; icon: typeof Home; moduleKey?: string }[] = [
  { href: "/app", label: "Accueil", icon: Home },
  { href: "/app/house", label: "Ma Maison", icon: Users },
  { href: "/app/invite", label: "Inviter", icon: QrCode, moduleKey: "invitations" },
  { href: "/app/services", label: "Services", icon: Wrench },
  { href: "/app/profile", label: "Profil", icon: CircleUserRound },
];

/** Barre de navigation basse (mobile-first, utilisable sur desktop).
 *  `moduleStates` : modules actifs de la résidence — l'entrée « Inviter »
 *  disparaît si le module Invitations est désactivé (menu et écran). */
export default function BottomNav({ moduleStates }: { moduleStates?: Record<string, boolean> }) {
  const pathname = usePathname();
  const visible = ITEMS.filter((item) => {
    if (!item.moduleKey) return true;
    if (!moduleStates) return true;
    return moduleStates[item.moduleKey] !== false;
  });

  return (
    <nav
      aria-label="Navigation principale"
      className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/90"
    >
      <div className={cn("mx-auto grid w-full max-w-2xl", visible.length === 5 ? "grid-cols-5" : visible.length === 4 ? "grid-cols-4" : "grid-cols-3")}>
        {visible.map((item) => {
          const active = item.href === "/app" ? pathname === "/app" : pathname.startsWith(item.href);
          const Icon = item.icon;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] font-medium transition-colors md:text-xs",
                active ? "text-emerald-700" : "text-stone-500 hover:text-stone-800"
              )}
            >
              <Icon className="h-5 w-5" aria-hidden="true" />
              <span className="leading-none">{item.label}</span>
              <span
                aria-hidden="true"
                className={cn("h-1 w-1 rounded-full", active ? "bg-amber-500" : "bg-transparent")}
              />
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
