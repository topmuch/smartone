import { redirect } from "next/navigation";
import type { Invitation } from "@prisma/client";
import { ClipboardList, Clock, Home, ScanLine } from "lucide-react";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { cn, formatDate, formatTime } from "@/lib/utils";

export const metadata = {
  title: "Attendus du jour",
};

type InvitationWithLogement = Invitation & { logement: { name: string } };

/** Carte d'une invitation attendue à la guérite. */
function InvitationCard({
  invitation,
  highlight = false,
}: {
  invitation: InvitationWithLogement;
  highlight?: boolean;
}) {
  const now = new Date();
  const finished = invitation.status !== "ACTIVE" || invitation.endAt < now;

  return (
    <Card
      className={cn(
        "gap-3 py-4 transition-opacity",
        finished && "opacity-60",
        highlight && "border-l-4 border-l-emerald-500"
      )}
    >
      <CardContent className="space-y-3 px-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-base font-bold text-stone-900">{invitation.guestName}</p>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-stone-600">
              <Home className="size-3.5 shrink-0 text-stone-400" aria-hidden="true" />
              {invitation.logement.name}
            </p>
          </div>
          <StatusBadge status={invitation.type} />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-stone-600">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-3.5 shrink-0 text-stone-400" aria-hidden="true" />
            {formatTime(invitation.startAt)} → {formatTime(invitation.endAt)}
          </span>
          {invitation.usedCount > 0 ? (
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700">
              <ScanLine className="size-3.5 shrink-0" aria-hidden="true" />
              {invitation.usedCount} scan{invitation.usedCount > 1 ? "s" : ""} effectué
              {invitation.usedCount > 1 ? "s" : ""}
            </span>
          ) : null}
          {invitation.codeSecours ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-stone-100 px-2 py-0.5 font-mono font-bold text-stone-700">
              secours {invitation.codeSecours}
            </span>
          ) : null}
          {finished ? <StatusBadge status={invitation.status} /> : null}
        </div>
        {/* Infos pratiques du vigile : plaque, personnes, véhicule, règle du type */}
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-stone-700">
          {invitation.plate ? (
            <span>
              Plaque : <span className="font-bold">{invitation.plate}</span>
            </span>
          ) : null}
          {invitation.persons > 1 ? (
            <span>
              Personnes : <span className="font-bold">{invitation.persons}</span>
            </span>
          ) : null}
          <span>
            Véhicule : <span className="font-bold">{invitation.vehicleAccess ? "Oui" : "Non"}</span>
          </span>
          {invitation.entryAt && !invitation.exitAt ? (
            <span className="font-semibold text-emerald-700">Entré à {formatTime(invitation.entryAt)}</span>
          ) : null}
          {invitation.exitAt ? <span className="text-stone-500">Sorti à {formatTime(invitation.exitAt)}</span> : null}
          {invitation.type === "ARTISAN" ? (
            <span className="font-bold text-amber-800">⚠️ Appeler le résident avant d'entrer</span>
          ) : null}
          {invitation.type === "DELIVERY" ? (
            <span className="text-stone-600">Accès limité à la porte</span>
          ) : null}
        </div>
        {invitation.note ? (
          <p className="border-t border-stone-100 pt-2 text-sm italic text-stone-500">{invitation.note}</p>
        ) : null}
      </CardContent>
    </Card>
  );
}

/** Compteur d'un lot d'événement : « X / N invités arrivés ». */
function LotCounter({ invitations }: { invitations: InvitationWithLogement[] }) {
  const arrived = invitations.filter((i) => i.entryAt).length;
  return (
    <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
      <p className="text-sm font-extrabold text-emerald-800">
        {arrived} / {invitations.length} invités arrivés
      </p>
      <p className="text-[11px] text-muted-foreground">
        {invitations[0]?.batchLabel ?? "Lot d'événement"} · {invitations[0]?.logement.name}
      </p>
    </div>
  );
}


/** Compteurs des lots présents dans une liste d'invitations (arrivés en direct). */
function lotCounters(list: InvitationWithLogement[]) {
  const batchIds = [...new Set(list.filter((i) => i.batchId).map((i) => i.batchId!))];
  if (batchIds.length === 0) return null;
  return (
    <div className="space-y-2">
      {batchIds.map((batchId) => (
        <LotCounter key={batchId} invitations={list.filter((i) => i.batchId === batchId)} />
      ))}
    </div>
  );
}

/** Attendus du jour : invitations dont la fenêtre intersecte la journée en cours. */
export default async function GuardExpectedPage() {
  const user = await getAuthorizedUser(["GUARD"]);
  if (!user) redirect("/login?next=/guard/expected");

  const residenceId = user.residenceId;
  // Le layout affiche déjà la carte "Aucune résidence affectée" dans ce cas.
  if (!residenceId) return null;

  const now = new Date();
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const endOfToday = new Date(now);
  endOfToday.setHours(23, 59, 59, 999);

  const invitations = await db.invitation.findMany({
    where: {
      logement: { residenceId },
      startAt: { lte: endOfToday },
      endAt: { gte: startOfToday },
    },
    include: { logement: { select: { name: true } } },
    orderBy: { startAt: "asc" },
  });

  const isOngoing = (invitation: InvitationWithLogement) =>
    invitation.status === "ACTIVE" && invitation.startAt <= now && invitation.endAt >= now;

  const ongoing = invitations.filter(isOngoing);
  const later = invitations.filter((invitation) => !isOngoing(invitation));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-extrabold tracking-tight text-stone-900">Attendus du jour</h1>
        <p className="mt-0.5 text-sm capitalize text-muted-foreground">{formatDate(now)}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Badge className="border-emerald-200 bg-emerald-100 text-emerald-800">
            En cours : {ongoing.length}
          </Badge>
          <Badge className="border-stone-200 bg-stone-100 text-stone-700">
            Plus tard : {later.length}
          </Badge>
        </div>
      </div>

      {invitations.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-stone-100">
              <ClipboardList className="h-7 w-7 text-stone-400" aria-hidden="true" />
            </span>
            <p className="text-base font-bold text-stone-900">Aucun visiteur attendu aujourd’hui</p>
            <p className="text-sm text-muted-foreground">
              Les invitations de la résidence couvrant la journée apparaîtront ici.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-6">
          {ongoing.length > 0 ? (
            <section aria-label="En cours maintenant">
              <h2 className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-stone-500">
                <span className="size-2 animate-pulse rounded-full bg-emerald-500" aria-hidden="true" />
                En cours maintenant ({ongoing.length})
              </h2>
              <div className="space-y-3">
                {lotCounters(ongoing)}
                {ongoing.map((invitation) => (
                  <InvitationCard key={invitation.id} invitation={invitation} highlight />
                ))}
              </div>
            </section>
          ) : null}

          {later.length > 0 ? (
            <section aria-label="Plus tard aujourd'hui">
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-stone-500">
                Plus tard aujourd’hui ({later.length})
              </h2>
              <div className="space-y-3">
                {later.map((invitation) => (
                  <InvitationCard key={invitation.id} invitation={invitation} />
                ))}
              </div>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
