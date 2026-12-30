"use client";

// ─────────────────────────────────────────────────────────────
// VALIDATION INSTANTANÉE DES VISITEURS SANS QR (Smart Cité).
// Un visiteur se présente à la guérite sans QR → le gardien enregistre son
// passage → le propriétaire voit ici la demande et tranche d'un geste
// (Autoriser / Refuser). Le gardien reçoit la décision en direct (push).
// Utilisé sur l'accueil résident et en tête de la page Notifications.
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { BookUser, CheckCircle2, Loader2, Package, Wrench, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn, timeAgo } from "@/lib/utils";

type DemandeDto = {
  id: string;
  logementId: string;
  logementName: string;
  name: string;
  phone: string | null;
  type: string;
  motif: string | null;
  status: string; // PENDING | APPROVED | REFUSED
  guardName: string | null;
  createdAt: string;
};

const TYPE_LABELS: Record<string, string> = { GUEST: "Visiteur", DELIVERY: "Livreur", ARTISAN: "Artisan" };

export default function VisiteursEnAttente() {
  const [demandes, setDemandes] = useState<DemandeDto[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/app/visiteurs", { cache: "no-store" });
      const data = (await res.json().catch(() => null)) as { demandes?: DemandeDto[] } | null;
      if (res.ok && data?.demandes) setDemandes(data.demandes);
    } catch {
      // Silencieux — les visiteurs en attente s'afficheront au prochain cycle.
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
    // Temps réel : une demande peut arriver à tout moment depuis la guérite.
    const t = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(t);
  }, [refresh]);

  async function decider(id: string, decision: "APPROVED" | "REFUSED") {
    setBusyId(id);
    try {
      const res = await fetch(`/api/app/visiteurs/${id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; note?: string } | null;
      if (!res.ok) {
        toast.error(data?.error ?? "Décision impossible.");
        return;
      }
      toast.success(
        decision === "APPROVED"
          ? "Visite autorisée — le gardien est alerté instantanément."
          : "Visite refusée — le gardien est alerté instantanément."
      );
      void refresh();
    } catch {
      toast.error("Erreur réseau — réessayez.");
    } finally {
      setBusyId(null);
    }
  }

  if (!loaded) return null;
  const pending = demandes.filter((d) => d.status === "PENDING");
  const decidees = demandes.filter((d) => d.status !== "PENDING").slice(0, 3);
  if (pending.length === 0 && decidees.length === 0) return null;

  return (
    <Card className={cn("border-amber-300 bg-amber-50/60 py-4", pending.length > 0 && "border-amber-400")}>
      <CardContent className="px-4">
        <h2 className="flex items-center gap-2 text-sm font-bold text-stone-900">
          <BookUser className="size-4 text-amber-600" aria-hidden="true" />
          Visiteurs sans QR — validation demandée
        </h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Le gardien a enregistré un passage sans QR. Autorisez ou refusez — il voit votre décision en direct.
        </p>
        <ul className="mt-2 divide-y divide-amber-200/70">
          {pending.map((d) => (
            <li key={d.id} className="py-2.5">
              <div className="flex items-start gap-2.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-700">
                  {d.type === "DELIVERY" ? (
                    <Package className="size-4" aria-hidden="true" />
                  ) : d.type === "ARTISAN" ? (
                    <Wrench className="size-4" aria-hidden="true" />
                  ) : (
                    <BookUser className="size-4" aria-hidden="true" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-stone-900">{d.name}</p>
                  <p className="truncate text-xs text-stone-600">
                    {TYPE_LABELS[d.type] ?? d.type} · {d.logementName} · {timeAgo(d.createdAt)}
                    {d.phone ? ` · ${d.phone}` : ""}
                  </p>
                  {d.motif ? <p className="mt-0.5 truncate text-xs italic text-stone-500">« {d.motif} »</p> : null}
                </div>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  onClick={() => void decider(d.id, "APPROVED")}
                  disabled={busyId === d.id}
                  className="h-11 gap-1.5 bg-emerald-600 text-sm font-bold hover:bg-emerald-700"
                >
                  {busyId === d.id ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="size-4" aria-hidden="true" />
                  )}
                  Autoriser
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void decider(d.id, "REFUSED")}
                  disabled={busyId === d.id}
                  className="h-11 gap-1.5 border-red-300 text-sm font-bold text-red-700 hover:bg-red-50"
                >
                  {busyId === d.id ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <XCircle className="size-4" aria-hidden="true" />
                  )}
                  Refuser
                </Button>
              </div>
            </li>
          ))}
          {decidees.map((d) => (
            <li key={d.id} className="flex items-center gap-2 py-2">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-stone-100 text-stone-500">
                {d.type === "DELIVERY" ? (
                  <Package className="size-3.5" aria-hidden="true" />
                ) : d.type === "ARTISAN" ? (
                  <Wrench className="size-3.5" aria-hidden="true" />
                ) : (
                  <BookUser className="size-3.5" aria-hidden="true" />
                )}
              </span>
              <p className="min-w-0 flex-1 truncate text-xs text-stone-600">
                <span className="font-semibold text-stone-800">{d.name}</span> · {d.logementName} · {timeAgo(d.createdAt)}
              </p>
              {d.status === "APPROVED" ? (
                <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-800">
                  Autorisé
                </span>
              ) : (
                <span className="shrink-0 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                  Refusé
                </span>
              )}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
