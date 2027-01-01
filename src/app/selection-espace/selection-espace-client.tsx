"use client";

import Link from "next/link";
import { ArrowRight, GraduationCap, ShieldCheck, Store, UserRound } from "lucide-react";
import { SmartOneLogo } from "@/components/smartone/Logo";
import { cn } from "@/lib/utils";

export type SpaceCard = {
  key: string;
  title: string;
  subtitle: string;
  description: string;
  cta: string;
  href: string;
  /** Nom affiché quand une session existe déjà pour ce portail. */
  badge: string | null;
  theme: "blue" | "purple";
};

const THEMES = {
  blue: {
    icon: GraduationCap,
    iconBox: "bg-blue-100 text-blue-700 border-blue-200",
    ring: "hover:border-blue-400 focus-visible:ring-blue-500",
    cta: "bg-blue-700 hover:bg-blue-800 text-white",
    badge: "border-blue-200 bg-blue-50 text-blue-800",
    glow: "from-blue-100/60",
  },
  purple: {
    icon: ShieldCheck,
    iconBox: "bg-purple-100 text-purple-700 border-purple-200",
    ring: "hover:border-purple-400 focus-visible:ring-purple-500",
    cta: "bg-purple-700 hover:bg-purple-800 text-white",
    badge: "border-purple-200 bg-purple-50 text-purple-800",
    glow: "from-purple-100/60",
  },
} as const;

/** Page intermédiaire de sélection du portail : École ou Admin.
 *  Affichée depuis l'accueil (« Se connecter ») et après chaque déconnexion
 *  depuis la console d'administration ou l'espace école. */
export function SelectionEspaceClient({ cards }: { cards: SpaceCard[] }) {
  return (
    <div className="flex min-h-screen flex-col bg-gradient-to-b from-emerald-950 via-[#04231b] to-emerald-900">
      {/* En-tête */}
      <header className="flex items-center justify-between px-4 py-5 sm:px-8">
        <Link href="/" aria-label="SmartOne — accueil">
          <SmartOneLogo dark />
        </Link>
        <Link href="/" className="text-sm font-medium text-emerald-100/80 underline-offset-4 transition-colors hover:text-amber-300 hover:underline">
          ← Retour à l&apos;accueil
        </Link>
      </header>

      {/* Sélection du portail */}
      <main className="flex flex-1 items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-3xl">
          <div className="text-center text-white">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-200">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              Plateforme SmartOne
            </span>
            <h1 className="mt-5 text-3xl font-extrabold tracking-tight sm:text-4xl">
              Choisissez votre espace
            </h1>
            <p className="mx-auto mt-3 max-w-md text-base leading-relaxed text-emerald-100/80">
              Sélectionnez le portail auquel vous voulez accéder : école ou
              administration. Vous y serez redirigé après connexion.
            </p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2">
            {cards.map((card) => {
              const theme = THEMES[card.theme];
              const Icon = theme.icon;
              return (
                <Link
                  key={card.key}
                  href={card.href}
                  className={cn(
                    "group relative flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-white p-6 shadow-2xl transition-all hover:-translate-y-0.5 hover:shadow-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-emerald-950",
                    theme.ring,
                  )}
                >
                  <div className={cn("pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b to-transparent opacity-60", theme.glow)} />
                  <div className="relative flex items-start justify-between gap-3">
                    <span className={cn("flex h-12 w-12 items-center justify-center rounded-xl border", theme.iconBox)}>
                      <Icon className="h-6 w-6" aria-hidden="true" />
                    </span>
                    {card.badge && (
                      <span className={cn("inline-flex max-w-[55%] items-center truncate rounded-full border px-2.5 py-1 text-[11px] font-semibold", theme.badge)}>
                        {card.badge}
                      </span>
                    )}
                  </div>
                  <h2 className="relative mt-4 text-xl font-bold tracking-tight">{card.title}</h2>
                  <p className="relative mt-0.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    {card.subtitle}
                  </p>
                  <p className="relative mt-3 flex-1 text-sm leading-relaxed text-muted-foreground">
                    {card.description}
                  </p>
                  <span className={cn("relative mt-5 inline-flex items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-bold transition-colors", theme.cta)}>
                    {card.cta}
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
                  </span>
                </Link>
              );
            })}
          </div>

          {/* Autres portails (accès direct aux formulaires dédiés) */}
          <div className="mt-8 rounded-xl border border-white/10 bg-white/5 p-4">
            <p className="text-center text-xs font-semibold uppercase tracking-widest text-emerald-100/60">
              Autres connexions
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Link
                href="/login/resident"
                className="flex items-center justify-center gap-2 rounded-lg border border-white/10 px-3 py-2.5 text-sm font-bold text-emerald-100/90 transition-colors hover:border-emerald-400/50 hover:text-white"
              >
                <UserRound className="h-4 w-4" aria-hidden="true" />
                Résident
              </Link>
              <Link
                href="/login/commerce"
                className="flex items-center justify-center gap-2 rounded-lg border border-white/10 px-3 py-2.5 text-sm font-bold text-emerald-100/90 transition-colors hover:border-emerald-400/50 hover:text-white"
              >
                <Store className="h-4 w-4" aria-hidden="true" />
                Commerce
              </Link>
            </div>
          </div>
        </div>
      </main>

      <footer className="px-4 py-5 text-center text-xs text-emerald-100/50 sm:px-8">
        SAS SmartOne · Dakar, Sénégal · Résidences, écoles et commerces connectés
      </footer>
    </div>
  );
}
