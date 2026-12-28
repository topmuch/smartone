"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CheckCircle2, ClipboardList, MapPin, PlayCircle, User } from "lucide-react";
import { toast } from "sonner";
import { REPORT_STATUS_LABELS } from "@/lib/constants";
import { cn, formatDateTime } from "@/lib/utils";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export type ReportRow = {
  id: string;
  location: string;
  description: string;
  photo: string | null;
  status: string;
  createdAt: string;
  authorName: string;
  logementName: string | null;
};

const FILTERS = [
  { key: "ALL", label: "Tous" },
  { key: "RECEIVED", label: "Reçu" },
  { key: "IN_PROGRESS", label: "En cours" },
  { key: "RESOLVED", label: "Résolu" },
] as const;

type FilterKey = (typeof FILTERS)[number]["key"];

async function patchReport(id: string, status: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch("/api/manager/reports", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ id, status }),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) return { ok: false, error: json.error ?? "Une erreur est survenue" };
  return { ok: true };
}

export function ReportsClient({ reports }: { reports: ReportRow[] }) {
  const router = useRouter();
  const [filter, setFilter] = useState<FilterKey>("ALL");
  const [busyId, setBusyId] = useState<string | null>(null);

  const visible = filter === "ALL" ? reports : reports.filter((r) => r.status === filter);
  const countFor = (key: FilterKey) =>
    key === "ALL" ? reports.length : reports.filter((r) => r.status === key).length;

  async function advance(report: ReportRow) {
    const nextStatus = report.status === "RECEIVED" ? "IN_PROGRESS" : "RESOLVED";
    setBusyId(report.id);
    const res = await patchReport(report.id, nextStatus);
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Signalement « ${report.location} » : ${REPORT_STATUS_LABELS[nextStatus]}.`);
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Signalements</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Incidents signalés par les résidents : suivez leur traitement jusqu&apos;à la résolution.
        </p>
      </div>

      <div role="tablist" aria-label="Filtrer les signalements" className="flex gap-2 overflow-x-auto pb-1">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            role="tab"
            aria-selected={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={cn(
              "inline-flex shrink-0 items-center gap-1.5 rounded-full border px-4 py-2 text-sm font-semibold transition-colors",
              filter === f.key
                ? "border-emerald-700 bg-emerald-700 text-white"
                : "border-stone-200 bg-background text-stone-600 hover:bg-stone-100"
            )}
          >
            {f.label}
            <span
              className={cn(
                "rounded-full px-1.5 text-xs font-bold",
                filter === f.key ? "bg-white/20 text-white" : "bg-stone-100 text-stone-500"
              )}
            >
              {countFor(f.key)}
            </span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <Card className="p-10 text-center">
          <ClipboardList className="mx-auto h-10 w-10 text-muted-foreground/50" />
          <h2 className="mt-3 font-semibold">
            {filter === "ALL" ? "Aucun signalement" : `Aucun signalement ${REPORT_STATUS_LABELS[filter]?.toLowerCase()}`}
          </h2>
          <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
            Les signalements envoyés depuis l&apos;application résident apparaîtront ici, avec
            photo et localisation.
          </p>
        </Card>
      ) : (
        <div className="space-y-4">
          {visible.map((r) => (
            <Card key={r.id}>
              <CardContent className="space-y-3 p-6">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="flex items-center gap-2 font-bold">
                    <MapPin className="h-4 w-4 shrink-0 text-amber-600" />
                    {r.location}
                  </p>
                  <StatusBadge status={r.status} />
                </div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-stone-700">{r.description}</p>
                {r.photo && (
                  // Photo base64 envoyée par le résident (contenu utilisateur, pas d'optimisation Next).
                  <img
                    src={r.photo}
                    alt={`Photo du signalement : ${r.location}`}
                    className="max-h-48 rounded-lg border object-cover"
                  />
                )}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                  <p className="text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <User className="h-3 w-3" />
                      {r.authorName}
                      {r.logementName ? ` · ${r.logementName}` : ""}
                    </span>
                    <span className="mx-1.5">·</span>
                    {formatDateTime(r.createdAt)}
                  </p>
                  <div>
                    {r.status === "RECEIVED" && (
                      <Button
                        size="sm"
                        disabled={busyId === r.id}
                        onClick={() => advance(r)}
                        className="bg-amber-600 text-white hover:bg-amber-700"
                      >
                        <PlayCircle className="mr-1.5 h-4 w-4" />
                        Démarrer le traitement
                      </Button>
                    )}
                    {r.status === "IN_PROGRESS" && (
                      <Button
                        size="sm"
                        disabled={busyId === r.id}
                        onClick={() => advance(r)}
                        className="bg-emerald-600 text-white hover:bg-emerald-700"
                      >
                        <CheckCircle2 className="mr-1.5 h-4 w-4" />
                        Marquer résolu
                      </Button>
                    )}
                    {r.status === "RESOLVED" && (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                        Traitement terminé — merci !
                      </span>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
