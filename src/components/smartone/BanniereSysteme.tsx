"use client";

import { useEffect, useState } from "react";
import { Megaphone, TriangleAlert, Wrench } from "lucide-react";

type Banniere = { actif: boolean; type: "INFO" | "MAINTENANCE" | "PROMO"; message: string };

/** Bannière plateforme (maintenance, nouveauté, promo) pilotée par le superadmin.
 *  Affichée en haut de toutes les pages tant qu'elle est active. */
export default function BanniereSysteme() {
  const [banniere, setBanniere] = useState<Banniere | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/core/banniere")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: Banniere | null) => {
        if (alive && j?.actif && j.message) setBanniere(j);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!banniere?.actif || !banniere.message) return null;

  const style =
    banniere.type === "MAINTENANCE"
      ? "bg-amber-100 text-amber-950 border-amber-300"
      : banniere.type === "PROMO"
        ? "bg-emerald-100 text-emerald-950 border-emerald-300"
        : "bg-stone-100 text-stone-900 border-stone-300";
  const Icon = banniere.type === "MAINTENANCE" ? Wrench : banniere.type === "PROMO" ? Megaphone : TriangleAlert;

  return (
    <div className={`sticky top-0 z-50 flex items-center justify-center gap-2 border-b px-4 py-2 text-center text-xs font-semibold sm:text-sm ${style}`} role="status">
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      <span>{banniere.message}</span>
    </div>
  );
}
