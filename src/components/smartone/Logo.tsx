import { cn } from "@/lib/utils";

/** Logo SmartOne : bouclier + QR stylisé. */
export function SmartOneLogo({ className, dark = false }: { className?: string; dark?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <svg viewBox="0 0 40 40" className="h-9 w-9 shrink-0" aria-hidden="true">
        <rect x="2" y="2" width="36" height="36" rx="10" className={dark ? "fill-emerald-500/20" : "fill-emerald-800"} />
        <path
          d="M20 6.5c4.8 2.4 9 3.4 12 3.6v9.4c0 7.2-5.2 12.6-12 14.9-6.8-2.3-12-7.7-12-14.9v-9.4c3-.2 7.2-1.2 12-3.6z"
          fill={dark ? "#34d399" : "#fef3c7"}
          opacity="0.95"
        />
        <rect x="13" y="13" width="5" height="5" rx="1" className={dark ? "fill-emerald-950" : "fill-emerald-900"} />
        <rect x="22" y="13" width="5" height="5" rx="1" className={dark ? "fill-emerald-950" : "fill-emerald-900"} />
        <rect x="13" y="22" width="5" height="5" rx="1" className={dark ? "fill-emerald-950" : "fill-emerald-900"} />
        <rect x="23" y="23" width="2.4" height="2.4" className={dark ? "fill-emerald-950" : "fill-emerald-900"} />
        <rect x="26.6" y="23" width="2.4" height="2.4" className={dark ? "fill-emerald-950" : "fill-amber-600"} />
        <rect x="23" y="26.6" width="2.4" height="2.4" className={dark ? "fill-emerald-950" : "fill-amber-600"} />
      </svg>
      <span className="leading-tight">
        <span className={cn("block text-lg font-bold tracking-tight", dark ? "text-emerald-50" : "text-foreground")}>
          Smart<span className={dark ? "text-amber-300" : "text-emerald-600"}>One</span>
        </span>
        <span className={cn("block text-[10px] font-medium uppercase tracking-widest", dark ? "text-emerald-200/70" : "text-muted-foreground")}>
          Résidences connectées
        </span>
      </span>
    </span>
  );
}
