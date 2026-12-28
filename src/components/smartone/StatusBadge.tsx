import { cn } from "@/lib/utils";

const BADGE_STYLES: Record<string, string> = {
  AUTHORIZED: "bg-emerald-100 text-emerald-800 border-emerald-200",
  DENIED: "bg-red-100 text-red-800 border-red-200",
  EXPIRED: "bg-amber-100 text-amber-800 border-amber-200",
  HOME: "bg-emerald-100 text-emerald-800 border-emerald-200",
  AWAY: "bg-stone-200 text-stone-700 border-stone-300",
  UNKNOWN: "bg-stone-100 text-stone-500 border-stone-200",
  RECEIVED: "bg-amber-100 text-amber-800 border-amber-200",
  IN_PROGRESS: "bg-stone-200 text-stone-800 border-stone-300",
  RESOLVED: "bg-emerald-100 text-emerald-800 border-emerald-200",
  ACTIVE: "bg-emerald-100 text-emerald-800 border-emerald-200",
  USED: "bg-stone-200 text-stone-700 border-stone-300",
  REVOKED: "bg-red-100 text-red-800 border-red-200",
  GUEST: "bg-amber-100 text-amber-800 border-amber-200",
  DELIVERY: "bg-stone-200 text-stone-800 border-stone-300",
  ARTISAN: "bg-emerald-100 text-emerald-800 border-emerald-200",
};

const BADGE_LABELS: Record<string, string> = {
  AUTHORIZED: "Autorisé",
  DENIED: "Refusé",
  EXPIRED: "Expiré",
  HOME: "À la maison",
  AWAY: "Absent",
  UNKNOWN: "Inconnu",
  RECEIVED: "Reçu",
  IN_PROGRESS: "En cours",
  RESOLVED: "Résolu",
  ACTIVE: "Actif",
  USED: "Utilisé",
  REVOKED: "Révoqué",
  GUEST: "Invité",
  DELIVERY: "Livreur",
  ARTISAN: "Artisan",
};

/** Badge statut unifié (scans, invitations, signalements, présence). */
export function StatusBadge({ status, label, className }: { status: string; label?: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        BADGE_STYLES[status] ?? "bg-muted text-muted-foreground border-border",
        className
      )}
    >
      {label ?? BADGE_LABELS[status] ?? status}
    </span>
  );
}
