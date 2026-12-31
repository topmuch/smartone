"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookUser, Car, ClipboardList, History, ScanLine, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { href: "/guard", label: "Scanner", icon: ScanLine, exact: true },
  { href: "/guard/visiteurs", label: "Visiteurs", icon: BookUser, exact: false },
  { href: "/guard/plate", label: "Plaques", icon: Car, exact: false, moduleKey: "securite" },
  { href: "/guard/expected", label: "Attendus", icon: ClipboardList, exact: false, moduleKey: "invitations" },
  { href: "/guard/sos", label: "SOS", icon: ShieldAlert, exact: false, moduleKey: "sos" },
  { href: "/guard/history", label: "Historique", icon: History, exact: false },
] as const;

/** Navigation horizontale de la guérite (états actifs émeraude/ambre sur fond sombre).
 *  Filtrée par les modules actifs de la résidence : SOS (critique) reste toujours
 *  affiché ; « Plaques » suit la Sécurité avancée, « Attendus » les Invitations. */
export function GuardNav({ moduleStates }: { moduleStates?: Record<string, boolean> }) {
  const pathname = usePathname();
  const visible = NAV_LINKS.filter((link) => {
    if (!moduleStates || !("moduleKey" in link) || !link.moduleKey) return true;
    return moduleStates[link.moduleKey] !== false;
  });

  return (
    <nav aria-label="Navigation guérite" className="border-t border-white/10">
      <ul className={cn("mx-auto grid w-full max-w-2xl px-1", visible.length === 6 ? "grid-cols-6" : visible.length === 5 ? "grid-cols-5" : "grid-cols-4")}>
        {visible.map((link) => {
          const active = link.exact ? pathname === link.href : pathname.startsWith(link.href);
          const Icon = link.icon;
          return (
            <li key={link.href}>
              <Link
                href={link.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-12 flex-col items-center justify-center gap-0 border-b-2 px-0.5 text-[11px] font-semibold leading-none transition-colors",
                  active
                    ? "border-amber-400 bg-emerald-400/10 text-emerald-200"
                    : "border-transparent text-emerald-100/55 hover:bg-white/5 hover:text-emerald-100"
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
                {link.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
