"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BookUser, Car, ClipboardList, History, ScanLine, ShieldAlert } from "lucide-react";
import { cn } from "@/lib/utils";

const NAV_LINKS = [
  { href: "/guard", label: "Scanner", icon: ScanLine, exact: true },
  { href: "/guard/visiteurs", label: "Visiteurs", icon: BookUser, exact: false },
  { href: "/guard/plate", label: "Plaques", icon: Car, exact: false },
  { href: "/guard/expected", label: "Attendus", icon: ClipboardList, exact: false },
  { href: "/guard/sos", label: "SOS", icon: ShieldAlert, exact: false },
  { href: "/guard/history", label: "Historique", icon: History, exact: false },
] as const;

/** Navigation horizontale de la guérite (états actifs émeraude/ambre sur fond sombre). */
export function GuardNav() {
  const pathname = usePathname();

  return (
    <nav aria-label="Navigation guérite" className="border-t border-white/10">
      <ul className="mx-auto grid w-full max-w-2xl grid-cols-6 px-1">
        {NAV_LINKS.map((link) => {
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
