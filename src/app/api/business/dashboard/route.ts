// ─────────────────────────────────────────────────────────────
// Smart Business — Dashboard temps réel du patron / manager
// GET ?orgId — grille des boutiques, employés du jour, compteurs,
// intégrité du journal, 5 dernières alertes BUSINESS.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireMembre } from "@/core/org";
import { verifyScanChain } from "@/core/scan-journal";
import { parseBoutiqueDetails } from "@/core/geofence";
import { jourIso, jourSemaineIso, NOTIF_BUSINESS, presencesDuJour } from "@/core/business";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["PATRON", "MANAGER"], user.role);
  if (err) return err;

  const jour = jourIso();
  const jourSemaine = String(jourSemaineIso());

  const boutiques = await db.unite.findMany({
    where: { organisationId: orgId, type: "BOUTIQUE", active: true },
    orderBy: { createdAt: "asc" },
  });
  const [employes, presences, statuts] = await Promise.all([
    db.employe.findMany({
      where: { organisationId: orgId, active: true },
      orderBy: { createdAt: "asc" },
      include: { user: { select: { name: true } }, affectations: true },
    }),
    presencesDuJour(orgId),
    db.statutBoutiqueJour.findMany({
      where: { uniteId: { in: boutiques.map((b) => b.id) }, date: jour },
    }),
  ]);

  const openedByUserIds = [...new Set(statuts.map((s) => s.openedByUserId).filter((v): v is string => Boolean(v)))];
  const openers = openedByUserIds.length
    ? await db.user.findMany({ where: { id: { in: openedByUserIds } }, select: { id: true, name: true } })
    : [];
  const openersById = new Map(openers.map((u) => [u.id, u.name]));

  const grilleBoutiques = boutiques.map((b) => {
    const details = parseBoutiqueDetails(b.details);
    const statut = statuts.find((s) => s.uniteId === b.id) ?? null;
    const presents = presences.filter((p) => p.present && p.uniteId === b.id);
    const alerte =
      statut && statut.statut === "FERMEE" && statut.alerteOuverture
        ? "Toujours fermée après l'heure d'ouverture"
        : statut?.alerteAbsence
          ? "Absences de pointage signalées"
          : null;
    return {
      id: b.id,
      name: b.name,
      statut: statut?.statut ?? "FERMEE",
      openedAt: statut?.openedAt?.toISOString() ?? null,
      openedByName: statut?.openedByUserId ? (openersById.get(statut.openedByUserId) ?? null) : null,
      closedAt: statut?.closedAt?.toISOString() ?? null,
      employesPresents: presents.map((p) => p.name),
      horaireDuJour: details.horaireParJour[jourSemaine] ?? null,
      alerte,
    };
  });

  const employesDuJour = employes.map((e) => {
    const presence = presences.find((p) => p.employeId === e.id) ?? null;
    const attendu = e.affectations.some((a) =>
      a.days.split(",").map((s) => s.trim()).includes(jourSemaine)
    );
    const statutJour: "PRESENT" | "SORTI" | "ABSENT" | "A_VENIR" = presence?.present
      ? "PRESENT"
      : presence?.sortieAt
        ? "SORTI"
        : attendu
          ? "ABSENT"
          : "A_VENIR";
    return {
      id: e.id,
      name: e.user.name,
      poste: e.poste,
      statut: statutJour,
      entreeAt: presence?.entreeAt?.toISOString() ?? null,
      sortieAt: presence?.sortieAt?.toISOString() ?? null,
      retardMinutes: presence?.retardMinutes ?? 0,
    };
  });

  const [integrity, alertes] = await Promise.all([
    verifyScanChain(orgId),
    db.notification.findMany({
      where: { userId: user.id, type: NOTIF_BUSINESS },
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, title: true, body: true, createdAt: true, read: true },
    }),
  ]);

  return jsonOk({
    jour,
    boutiques: grilleBoutiques,
    employesDuJour,
    compteurs: {
      boutiquesTotal: grilleBoutiques.length,
      boutiquesOuvertes: grilleBoutiques.filter((b) => b.statut === "OUVERTE").length,
      employesPresents: presences.filter((p) => p.present).length,
      employesTotal: employesDuJour.length,
      retards: employesDuJour.filter((e) => e.retardMinutes > 0).length,
      absences: employesDuJour.filter((e) => e.statut === "ABSENT").length,
    },
    integrity,
    alertes,
  });
}
