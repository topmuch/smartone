// ─────────────────────────────────────────────────────────────
// SCHOOL PARENT — Mode caméléon (urgence) :
// POST { eleveId, action: "active" | "rentré" } → déclenche / coupe le mode
//        urgence manuellement (le parent, sans attendre l'heure limite).
// GET  ?eleveId → état caméléon + réglages des tuteurs (autorisation contact).
// PATCH (via /api/parent/urgence-contact) : coche « afficher mon numéro et mon
//        WhatsApp sur la carte de mon enfant » — autorisation explicite.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { requireMembre } from "@/core/org";
import { journaliserEvenementCarte, activerUrgenceManuelle, desactiverUrgenceSiActive } from "@/core/cameleon";

async function assertTuteur(eleveId: string, userId: string) {
  return db.tuteur.findFirst({ where: { eleveId, userId }, select: { id: true } });
}

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const eleveId = new URL(request.url).searchParams.get("eleveId");
  if (!eleveId) return jsonError("eleveId requis", 400);
  if (!(await assertTuteur(eleveId, user.id))) return jsonError("Accès réservé au tuteur de cet élève", 403);
  const moi = await assertTuteur(eleveId, user.id);
  const eleve = await db.eleve.findUnique({
    where: { id: eleveId },
    select: {
      firstName: true,
      urgenceActive: true,
      urgenceSource: true,
      urgenceActiveAt: true,
      tuteurs: { select: { id: true, name: true, relation: true, phone: true, isPrimary: true, urgenceContact: true } },
    },
  });
  if (!eleve) return jsonError("Élève introuvable", 404);
  return jsonOk({
    urgence: { active: eleve.urgenceActive, source: eleve.urgenceSource, activeAt: eleve.urgenceActiveAt?.toISOString() ?? null },
    tuteurs: eleve.tuteurs.map((t) => ({
      id: t.id,
      name: t.name,
      relation: t.relation,
      phone: t.phone,
      isPrimary: t.isPrimary,
      urgenceContact: t.urgenceContact,
      isMe: t.id === moi?.id,
    })),
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const eleveId = typeof body?.eleveId === "string" ? body.eleveId : null;
  const action = typeof body?.action === "string" ? body.action : null;
  if (!eleveId || !action) return jsonError("eleveId et action requis", 400);
  const lien = await assertTuteur(eleveId, user.id);
  if (!lien) return jsonError("Accès réservé au tuteur de cet élève", 403);
  const eleve = await db.eleve.findUnique({
    where: { id: eleveId },
    select: { firstName: true, lastName: true, sexe: true, organisationId: true, urgenceActive: true },
  });
  if (!eleve) return jsonError("Élève introuvable", 404);
  const { error: errOrg } = await requireMembre(eleve.organisationId, user.id, ["PARENT"], user.role);
  if (errOrg && user.role !== "SUPERADMIN") return jsonError("Accès refusé", 403);

  if (action === "active") {
    const created = await activerUrgenceManuelle(eleveId, "PARENT");
    if (created) {
      await journaliserEvenementCarte({
        organisationId: eleve.organisationId,
        eleveId,
        personName: `${eleve.firstName} ${eleve.lastName}`,
        direction: "URGENCE_ON",
        method: "PARENT_PWA",
      });
      const directeurs = await db.membreOrganisation.findMany({
        where: { organisationId: eleve.organisationId, status: "ACTIVE", role: "DIRECTEUR" },
        select: { userId: true },
      });
      if (directeurs.length > 0) {
        await notifyUsers({
          userIds: directeurs.map((d) => d.userId),
          title: `Mode urgence activé — ${eleve.firstName}`,
          body: `Le parent ${user.name} a déclenché le mode urgence de la carte de ${eleve.firstName} ${eleve.lastName} : tout scan de la carte alertera immédiatement.`,
          type: "ALERT",
          push: true,
        }).catch(() => undefined);
      }
    }
    return jsonOk({ ok: true, active: true });
  }

  if (action === "rentré") {
    const cut = await desactiverUrgenceSiActive(eleveId, "PARENT");
    if (cut) {
      const directeurs = await db.membreOrganisation.findMany({
        where: { organisationId: eleve.organisationId, status: "ACTIVE", role: "DIRECTEUR" },
        select: { userId: true },
      });
      if (directeurs.length > 0) {
        await notifyUsers({
          userIds: directeurs.map((d) => d.userId),
          title: `${eleve.firstName} est rentré${eleve.sexe === "F" ? "e" : ""} — urgence coupée`,
          body: `Le parent ${user.name} a confirmé dans l'application : ${eleve.firstName} est rentré${eleve.sexe === "F" ? "e" : ""}. La carte redevient normale immédiatement.`,
          type: "INFO",
          push: true,
        }).catch(() => undefined);
      }
    }
    return jsonOk({ ok: true, active: false });
  }

  return jsonError("action invalide : active | rentré", 400);
}
