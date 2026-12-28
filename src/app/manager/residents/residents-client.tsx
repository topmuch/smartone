"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  BadgeCheck,
  CheckCircle2,
  Hourglass,
  Phone,
  ShieldCheck,
  UserMinus,
  UserRoundCheck,
  Users,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { MEMBER_TYPE_LABELS } from "@/lib/constants";
import { cn, formatPhone } from "@/lib/utils";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { UserAvatar, colorForId } from "@/components/smartone/UserAvatar";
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

export type ResidentMembership = {
  logementId: string;
  logementName: string;
  type: string;
  isPrimary: boolean;
};

export type ResidentRow = {
  id: string;
  name: string;
  phone: string;
  isVerified: boolean;
  createdAt: string;
  memberships: ResidentMembership[];
};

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
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) return { ok: false, error: json.error ?? "Une erreur est survenue" };
  return { ok: true };
}

function MembershipChips({ memberships }: { memberships: ResidentMembership[] }) {
  if (memberships.length === 0) {
    return <span className="text-xs text-muted-foreground">Aucun logement</span>;
  }
  return (
    <span className="flex flex-wrap gap-1.5">
      {memberships.map((m) => (
        <span
          key={`${m.logementId}-${m.type}`}
          className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-stone-50 px-2 py-0.5 text-xs font-medium text-stone-700"
        >
          {m.logementName}
          <span className="text-stone-400">·</span>
          {MEMBER_TYPE_LABELS[m.type] ?? m.type}
          {m.isPrimary && (
            <span className="ml-0.5 rounded-full bg-emerald-100 px-1.5 text-[10px] font-bold text-emerald-800">
              Principal
            </span>
          )}
        </span>
      ))}
    </span>
  );
}

export function ResidentsClient({
  pending,
  residents,
}: {
  pending: ResidentRow[];
  residents: ResidentRow[];
}) {
  const router = useRouter();
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  async function patchResident(userId: string, action: "validate" | "reject" | "verify" | "unverify") {
    setBusyUserId(userId);
    const res = await callApi("/api/manager/residents", "PATCH", { userId, action });
    setBusyUserId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    if (action === "validate") toast.success("Compte validé. Le résident a été notifié.");
    if (action === "reject") toast.success("Demande refusée et rattachements supprimés.");
    if (action === "verify") toast.success("Compte marqué comme vérifié.");
    if (action === "unverify") toast.success("Vérification du compte retirée.");
    router.refresh();
  }

  async function removeMembership(userId: string, logementId: string, logementName: string) {
    setBusyUserId(userId);
    const res = await callApi(
      `/api/manager/residents?userId=${encodeURIComponent(userId)}&logementId=${encodeURIComponent(logementId)}`,
      "DELETE"
    );
    setBusyUserId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(`Retiré du logement ${logementName}.`);
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Résidents</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Validez les nouvelles demandes d&apos;inscription et gérez les membres de chaque logement.
        </p>
      </div>

      <section aria-label="Demandes à valider">
        <Card className={cn(pending.length > 0 && "border-amber-300")}>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Hourglass className="h-4.5 w-4.5 text-amber-600" />
              À valider
            </CardTitle>
            {pending.length > 0 && (
              <Badge className="border-amber-200 bg-amber-100 text-amber-800">
                {pending.length} en attente
              </Badge>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            {pending.length === 0 ? (
              <p className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Aucune demande en attente. Toutes les inscriptions sont traitées.
              </p>
            ) : (
              pending.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <UserAvatar name={r.name} color={colorForId(r.id)} className="h-10 w-10 shrink-0" />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">{r.name}</p>
                      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Phone className="h-3 w-3" />
                        {formatPhone(r.phone)}
                      </p>
                      <div className="mt-1.5">
                        <MembershipChips memberships={r.memberships} />
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      onClick={() => patchResident(r.id, "validate")}
                      disabled={busyUserId === r.id}
                      className="bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <UserRoundCheck className="mr-1.5 h-4 w-4" />
                      Valider
                    </Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="outline" disabled={busyUserId === r.id} className="text-red-600 hover:bg-red-50 hover:text-red-700">
                          <XCircle className="mr-1.5 h-4 w-4" />
                          Refuser
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Refuser la demande de {r.name} ?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Ses rattachements aux logements de la résidence seront supprimés.
                            Si son compte n&apos;est rattaché à aucune autre résidence, il sera
                            définitivement supprimé.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Annuler</AlertDialogCancel>
                          <AlertDialogAction
                            className="bg-red-600 text-white hover:bg-red-700"
                            onClick={() => patchResident(r.id, "reject")}
                          >
                            Refuser la demande
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </section>

      <section aria-label="Résidents et membres">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 pb-4">
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="h-4.5 w-4.5 text-emerald-700" />
              Résidents &amp; membres
            </CardTitle>
            <Badge variant="outline" className="border-stone-300 text-stone-600">
              {residents.length} compte{residents.length > 1 ? "s" : ""}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            {residents.length === 0 ? (
              <p className="py-2 text-sm text-muted-foreground">
                Aucun résident rattaché pour le moment. Les résidents rejoignent la résidence
                avec le code de la résidence ou une demande de rattachement.
              </p>
            ) : (
              residents.map((r) => (
                <div key={r.id} className="rounded-xl border p-4">
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <UserAvatar name={r.name} color={colorForId(r.id)} className="h-10 w-10 shrink-0" />
                      <div className="min-w-0">
                        <p className="flex flex-wrap items-center gap-2 font-semibold">
                          <span className="truncate">{r.name}</span>
                          {r.isVerified ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                              <BadgeCheck className="h-3 w-3" />
                              Vérifié
                            </span>
                          ) : (
                            <StatusBadge status="EXPIRED" label="Non vérifié" />
                          )}
                        </p>
                        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Phone className="h-3 w-3" />
                          {formatPhone(r.phone)}
                        </p>
                        <div className="mt-1.5">
                          <MembershipChips memberships={r.memberships} />
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 flex-wrap gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busyUserId === r.id}
                        onClick={() => patchResident(r.id, r.isVerified ? "unverify" : "verify")}
                        className={cn(
                          r.isVerified
                            ? "text-stone-600 hover:bg-stone-100"
                            : "text-emerald-700 hover:bg-emerald-50"
                        )}
                      >
                        <ShieldCheck className="mr-1.5 h-4 w-4" />
                        {r.isVerified ? "Retirer la vérif." : "Marquer vérifié"}
                      </Button>
                      {r.memberships.map((m) => (
                        <AlertDialog key={m.logementId}>
                          <AlertDialogTrigger asChild>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busyUserId === r.id}
                              className="text-red-600 hover:bg-red-50 hover:text-red-700"
                            >
                              <UserMinus className="mr-1.5 h-4 w-4" />
                              {m.logementName}
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Retirer du logement ?</AlertDialogTitle>
                              <AlertDialogDescription>
                                {r.name} ne sera plus membre du logement {m.logementName}
                                {m.isPrimary ? " (résident principal)" : ""}. Il pourra être
                                rattaché à nouveau plus tard.
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Annuler</AlertDialogCancel>
                              <AlertDialogAction
                                className="bg-red-600 text-white hover:bg-red-700"
                                onClick={() => removeMembership(r.id, m.logementId, m.logementName)}
                              >
                                Retirer du logement
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      ))}
                    </div>
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
