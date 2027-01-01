// ─────────────────────────────────────────────────────────────
// SCHOOL — Calendrier des jours de fermeture (DIRECTEUR).
// GET    ?orgId → fermetures à venir + fériés fixes préchargés.
// POST   { orgId, type, label, startDate, endDate } → création. Fériés
//        préchargés si demandé. Fermeture exceptionnelle : notification
//        IMMÉDIATE aux parents (les autres : notification la veille par sweep).
// DELETE { id } → suppression.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { requireMembre, parseOrgConfig } from "@/core/org";
import { FERIES_FIXES_SENEGAL, FETES_RELIGIEUSES_PROPOSEES, TYPE_FERMETURE_LABELS, seedFermeturesFeries, bandeauFermeture, fermetureLe, libelleFermeture } from "@/core/cameleon";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TYPES = ["FERIE", "RELIGIEUX", "VACANCES", "EXCEPTIONNEL"];

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR", "ENSEIGNANT"], user.role);
  if (err) return err;

  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Dakar", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const [fermetures, bandeau] = await Promise.all([
    db.jourFermeture.findMany({
      where: { organisationId: orgId, endDate: { gte: today } },
      orderBy: { startDate: "asc" },
    }),
    bandeauFermeture(orgId),
  ]);

  return jsonOk({
    fermetures: fermetures.map((f) => ({
      id: f.id,
      type: f.type,
      typeLabel: TYPE_FERMETURE_LABELS[f.type] ?? f.type,
      label: libelleFermeture(f.label),
      startDate: f.startDate,
      endDate: f.endDate,
    })),
    bandeau,
    feriesFixes: FERIES_FIXES_SENEGAL,
    fetesProposees: FETES_RELIGIEUSES_PROPOSEES,
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const type = typeof body?.type === "string" ? body.type : null;
  const label = typeof body?.label === "string" ? libelleFermeture(body.label).slice(0, 120) : "";
  const startDate = typeof body?.startDate === "string" && DATE_RE.test(body.startDate) ? body.startDate : null;
  const endDate = typeof body?.endDate === "string" && DATE_RE.test(body.endDate) ? body.endDate : startDate;
  const precharger = body?.precharger === true;
  if (!orgId || !type || !TYPES.includes(type) || !startDate) {
    return jsonError("orgId, type (FERIE|RELIGIEUX|VACANCES|EXCEPTIONNEL) et startDate requis", 400);
  }
  if (!label && !precharger) return jsonError("label requis (ex : Tabaski, Vacances de Noël…)", 400);
  if (endDate && startDate > endDate) return jsonError("Période invalide (fin avant début)", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  let created = 0;
  if (precharger) {
    created = await seedFermeturesFeries(orgId, user.id);
    return jsonOk({ ok: true, created, message: `${created} jour(s) férié(s) préchargé(s).` });
  }

  const fermeture = await db.jourFermeture.create({
    data: {
      organisationId: orgId,
      type,
      label,
      startDate,
      endDate: endDate ?? startDate,
      createdByUserId: user.id,
    },
  });
  created = 1;

  // Fermeture exceptionnelle : les parents sont notifiés IMMÉDIATEMENT
  // (grève, intempéries, événement). Les autres types : notification la
  // veille automatiquement (sweep caméléon).
  if (type === "EXCEPTIONNEL") {
    const membres = await db.membreOrganisation.findMany({
      where: { organisationId: orgId, status: "ACTIVE", role: { in: ["PARENT", "ENSEIGNANT"] } },
      select: { userId: true },
    });
    if (membres.length > 0) {
      const periode = fermeture.startDate === fermeture.endDate ? `le ${fermeture.startDate}` : `du ${fermeture.startDate} au ${fermeture.endDate}`;
      await notifyUsers({
        userIds: membres.map((m) => m.userId),
        title: `École fermée ${periode} — ${fermeture.label}`,
        body: `Fermeture exceptionnelle décidée par la direction : pas de classe, pas de cantine, pas de bus. Aucune alerte « non arrivé » ne sera déclenchée ces jours-là.`,
        type: "ALERT",
        push: true,
      }).catch(() => undefined);
    }
  }

  return jsonOk({ ok: true, created, fermeture: { id: fermeture.id, type: fermeture.type, label: fermeture.label, startDate: fermeture.startDate, endDate: fermeture.endDate } });
}

export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : null;
  if (!id) return jsonError("id requis", 400);
  const fermeture = await db.jourFermeture.findUnique({ where: { id }, select: { organisationId: true } });
  if (!fermeture) return jsonError("Fermeture introuvable", 404);
  const { error: err } = await requireMembre(fermeture.organisationId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;
  await db.jourFermeture.delete({ where: { id } });
  return jsonOk({ ok: true });
}
