"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CalendarClock, CreditCard, PauseCircle, PlayCircle, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { formatDate } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type SubscriptionRow = {
  id: string;
  name: string;
  neighborhood: string;
  residenceStatus: string;
  subscription: {
    id: string;
    plan: string;
    status: string;
    startsAt: string;
    endsAt: string | null;
  } | null;
};

const PLAN_LABELS: Record<string, string> = {
  TRIAL: "Essai",
  STANDARD: "Standard",
  PREMIUM: "Premium",
};

const STATUS_BADGES: Record<string, { label: string; className: string }> = {
  ACTIVE: { label: "Actif", className: "bg-emerald-600 text-white" },
  SUSPENDED: { label: "Suspendu", className: "bg-amber-500 text-white" },
  EXPIRED: { label: "Expiré", className: "bg-stone-400 text-white" },
  CANCELLED: { label: "Annulé", className: "bg-red-600 text-white" },
};

function daysRemaining(endsAt: string | null) {
  if (!endsAt) return null;
  const diff = Math.ceil((new Date(endsAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
  return diff;
}

async function callApi(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) return { ok: false, error: (json.error as string) ?? "Une erreur est survenue" };
  return { ok: true };
}

export function SubscriptionsClient({ residences }: { residences: SubscriptionRow[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [createId, setCreateId] = useState<string | null>(null);
  const [createForm, setCreateForm] = useState({ plan: "STANDARD", months: "3" });
  const [extendId, setExtendId] = useState<string | null>(null);
  const [extendMonths, setExtendMonths] = useState("3");

  const activeCount = residences.filter((r) => r.subscription?.status === "ACTIVE").length;
  const suspendedCount = residences.filter((r) => r.subscription?.status === "SUSPENDED").length;
  const withoutSub = residences.filter((r) => !r.subscription).length;

  async function createSubscription() {
    if (!createId) return;
    const months = Math.max(1, Math.min(36, Number(createForm.months) || 1));
    setBusyId(createId);
    const res = await callApi("/api/superadmin/subscriptions", "POST", {
      residenceId: createId,
      plan: createForm.plan,
      months,
    });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Abonnement créé pour ${months} mois.`);
    setCreateId(null);
    router.refresh();
  }

  async function extend() {
    if (!extendId) return;
    const months = Math.max(1, Math.min(36, Number(extendMonths) || 1));
    setBusyId(extendId);
    const res = await callApi("/api/superadmin/subscriptions", "PATCH", {
      residenceId: extendId,
      action: "extend",
      months,
    });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Abonnement prolongé de ${months} mois.`);
    setExtendId(null);
    router.refresh();
  }

  async function patchAction(residenceId: string, action: "suspend" | "reactivate") {
    setBusyId(residenceId);
    const res = await callApi("/api/superadmin/subscriptions", "PATCH", { residenceId, action });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(action === "suspend" ? "Abonnement suspendu — accès bloqué." : "Abonnement réactivé.");
    router.refresh();
  }

  async function removeSubscription(residenceId: string) {
    setBusyId(residenceId);
    const res = await callApi(
      `/api/superadmin/subscriptions?residenceId=${encodeURIComponent(residenceId)}`,
      "DELETE"
    );
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Abonnement supprimé.");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Gestion des abonnements</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Suspendre un abonnement bloque immédiatement l&apos;accès de la résidence. La prolongation
          réactive l&apos;abonnement.
        </p>
      </div>

      <section className="grid gap-4 sm:grid-cols-3">
        <Card className="p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Abonnements actifs</p>
          <p className="mt-1.5 text-3xl font-bold">{activeCount}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Suspendus</p>
          <p className="mt-1.5 text-3xl font-bold">{suspendedCount}</p>
        </Card>
        <Card className="p-5">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Sans abonnement</p>
          <p className="mt-1.5 text-3xl font-bold">{withoutSub}</p>
        </Card>
      </section>

      <section aria-label="Abonnements par résidence" className="space-y-4">
        {residences.map((r) => {
          const sub = r.subscription;
          const status = sub ? STATUS_BADGES[sub.status] : null;
          const days = daysRemaining(sub?.endsAt ?? null);
          const expired = days !== null && days < 0;
          return (
            <Card key={r.id}>
              <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-4">
                <div className="min-w-0">
                  <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
                    {r.name}
                    <Badge className={PLAN_BADGES_CLASS(sub?.plan)}>{PLAN_LABELS[sub?.plan ?? ""] ?? "—"}</Badge>
                    {status ? (
                      <Badge className={status.className}>{status.label}</Badge>
                    ) : (
                      <Badge className="bg-stone-100 text-stone-700">Aucun abonnement</Badge>
                    )}
                    {r.residenceStatus === "SUSPENDED" && (
                      <Badge className="bg-red-600 text-white">Résidence suspendue</Badge>
                    )}
                  </CardTitle>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {r.neighborhood} —{" "}
                    {sub ? (
                      <>
                        Début : {formatDate(sub.startsAt)}
                        {sub.endsAt && (
                          <>
                            {" "}
                            — Fin :{" "}
                            <span className={expired ? "font-semibold text-red-600" : "font-semibold"}>
                              {formatDate(sub.endsAt)}
                            </span>
                            {days !== null &&
                              (expired ? (
                                <span className="ml-2 text-red-600">expiré depuis {Math.abs(days)} j</span>
                              ) : (
                                <span className="ml-2">{days} j restants</span>
                              ))}
                          </>
                        )}
                      </>
                    ) : (
                      "Créez un abonnement pour activer le suivi de facturation."
                    )}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-1.5">
                  {!sub && (
                    <Dialog open={createId === r.id} onOpenChange={(open) => !open && setCreateId(null)}>
                      <DialogTrigger asChild>
                        <Button size="sm" className="bg-emerald-600 text-white hover:bg-emerald-700">
                          <Plus className="mr-1.5 h-3.5 w-3.5" />
                          Créer un abonnement
                        </Button>
                      </DialogTrigger>
                      <DialogContent className="sm:max-w-sm">
                        <DialogHeader>
                          <DialogTitle>Nouvel abonnement — {r.name}</DialogTitle>
                          <DialogDescription>Le compteur démarre aujourd&apos;hui.</DialogDescription>
                        </DialogHeader>
                        <div className="space-y-4">
                          <div className="space-y-2">
                            <Label>Plan</Label>
                            <Select
                              value={createForm.plan}
                              onValueChange={(v) => setCreateForm({ ...createForm, plan: v })}
                            >
                              <SelectTrigger className="w-full">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="TRIAL">Essai</SelectItem>
                                <SelectItem value="STANDARD">Standard</SelectItem>
                                <SelectItem value="PREMIUM">Premium</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="c-months">Durée (mois)</Label>
                            <Input
                              id="c-months"
                              type="number"
                              min={1}
                              max={36}
                              value={createForm.months}
                              onChange={(e) => setCreateForm({ ...createForm, months: e.target.value })}
                            />
                          </div>
                        </div>
                        <DialogFooter>
                          <Button variant="outline" onClick={() => setCreateId(null)}>
                            Annuler
                          </Button>
                          <Button
                            onClick={createSubscription}
                            disabled={busyId === r.id}
                            className="bg-emerald-600 text-white hover:bg-emerald-700"
                          >
                            Créer
                          </Button>
                        </DialogFooter>
                      </DialogContent>
                    </Dialog>
                  )}
                  {sub && (
                    <>
                      <Dialog open={extendId === r.id} onOpenChange={(open) => !open && setExtendId(null)}>
                        <DialogTrigger asChild>
                          <Button
                            size="sm"
                            variant="outline"
                            className="text-emerald-700 hover:bg-emerald-50"
                            onClick={() => setExtendMonths("3")}
                          >
                            <CalendarClock className="mr-1.5 h-3.5 w-3.5" />
                            Prolonger
                          </Button>
                        </DialogTrigger>
                        <DialogContent className="sm:max-w-sm">
                          <DialogHeader>
                            <DialogTitle>Prolonger — {r.name}</DialogTitle>
                            <DialogDescription>
                              La prolongation s&apos;ajoute à la date de fin actuelle et réactive
                              l&apos;abonnement.
                            </DialogDescription>
                          </DialogHeader>
                          <div className="space-y-2">
                            <Label htmlFor="x-months">Mois à ajouter</Label>
                            <Input
                              id="x-months"
                              type="number"
                              min={1}
                              max={36}
                              value={extendMonths}
                              onChange={(e) => setExtendMonths(e.target.value)}
                            />
                          </div>
                          <DialogFooter>
                            <Button variant="outline" onClick={() => setExtendId(null)}>
                              Annuler
                            </Button>
                            <Button
                              onClick={extend}
                              disabled={busyId === r.id}
                              className="bg-emerald-600 text-white hover:bg-emerald-700"
                            >
                              Prolonger
                            </Button>
                          </DialogFooter>
                        </DialogContent>
                      </Dialog>
                      {sub.status === "SUSPENDED" ? (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === r.id}
                          onClick={() => patchAction(r.id, "reactivate")}
                          className="text-blue-700 hover:bg-blue-50"
                        >
                          <PlayCircle className="mr-1.5 h-3.5 w-3.5" />
                          Réactiver
                        </Button>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === r.id}
                          onClick={() => patchAction(r.id, "suspend")}
                          className="text-amber-700 hover:bg-amber-50"
                        >
                          <PauseCircle className="mr-1.5 h-3.5 w-3.5" />
                          Suspendre
                        </Button>
                      )}
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={busyId === r.id}
                            className="text-red-600 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                            Supprimer
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>Supprimer l&apos;abonnement de {r.name} ?</AlertDialogTitle>
                            <AlertDialogDescription>
                              La résidence reste accessible mais n&apos;a plus d&apos;abonnement. Cette
                              action est définitive.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Annuler</AlertDialogCancel>
                            <AlertDialogAction
                              className="bg-red-600 text-white hover:bg-red-700"
                              onClick={() => removeSubscription(r.id)}
                            >
                              Supprimer
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </>
                  )}
                </div>
              </CardHeader>
              {!sub && (
                <CardContent className="pt-0">
                  <p className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CreditCard className="h-4 w-4" />
                    Aucun abonnement — créez-en un pour suivre la facturation de cette résidence.
                  </p>
                </CardContent>
              )}
            </Card>
          );
        })}
      </section>
    </div>
  );
}

function PLAN_BADGES_CLASS(plan?: string) {
  switch (plan) {
    case "PREMIUM":
      return "bg-emerald-100 text-emerald-800";
    case "STANDARD":
      return "bg-blue-100 text-blue-800";
    case "TRIAL":
      return "bg-stone-100 text-stone-700";
    default:
      return "bg-stone-100 text-stone-600";
  }
}
