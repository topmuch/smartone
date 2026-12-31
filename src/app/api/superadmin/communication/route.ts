// ─────────────────────────────────────────────────────────────
// SUPERADMIN — COMMUNICATION GLOBALE.
// GET → destinataires par cible (comptages + contacts responsables pour wa.me)
// POST { cible: TOUS|CITE|SCHOOL|BUSINESS|ville, titre, message } → notification
//      in-app + Web Push à tous les utilisateurs de la cible.
// PATCH { type, message, actif } → bannière système (toutes les pages).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { saveBanniereSysteme, getBanniereSysteme, getVilles } from "@/lib/settings";

/** Ids uniques des utilisateurs d'une cible (résidences + organisations). */
async function destinataires(cible: string, ville?: string) {
  const ids = new Set<string>();
  if (cible === "TOUS" || cible === "CITE") {
    const residenceWhere = ville ? { neighborhood: ville } : {};
    const staff = await db.user.findMany({ where: { residenceId: { not: null }, ...residenceWhere }, select: { id: true } });
    staff.forEach((u) => ids.add(u.id));
    const logements = await db.logement.findMany({
      where: { residence: residenceWhere },
      select: { id: true },
    });
    const members = await db.logementMember.findMany({
      where: { logementId: { in: logements.map((l) => l.id) } },
      select: { userId: true },
    });
    members.forEach((m) => ids.add(m.userId));
  }
  if (cible === "TOUS" || cible === "SCHOOL" || cible === "BUSINESS") {
    const typeFilter =
      cible === "TOUS" ? { in: ["SCHOOL", "BUSINESS"] } : cible === "SCHOOL" ? "SCHOOL" : "BUSINESS";
    const membres = await db.membreOrganisation.findMany({
      where: {
        status: "ACTIVE",
        organisation: { status: "ACTIVE", type: typeFilter, ...(ville ? { neighborhood: ville } : {}) },
      },
      select: { userId: true },
    });
    membres.forEach((m) => ids.add(m.userId));
  }
  return [...ids];
}

export async function GET() {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const [tous, cite, school, business, villes, banniere] = await Promise.all([
    destinataires("TOUS"),
    destinataires("CITE"),
    destinataires("SCHOOL"),
    destinataires("BUSINESS"),
    getVilles(),
    getBanniereSysteme(),
  ]);

  // Contacts responsables (syndics, directeurs, patrons) pour le WhatsApp en masse.
  const [managers, responsables] = await Promise.all([
    db.user.findMany({
      where: { role: "MANAGER", blocked: false },
      select: { name: true, phone: true, residence: { select: { name: true } } },
    }),
    db.membreOrganisation.findMany({
      where: { status: "ACTIVE", organisation: { status: "ACTIVE", type: { in: ["SCHOOL", "BUSINESS"] } }, role: { in: ["DIRECTEUR", "PATRON", "MANAGER"] } },
      select: { role: true, user: { select: { name: true, phone: true } }, organisation: { select: { name: true, type: true } } },
    }),
  ]);

  return jsonOk({
    comptages: { tous: tous.length, cite: cite.length, school: school.length, business: business.length },
    villes,
    banniere,
    responsables: [
      ...managers.map((m) => ({
        nom: m.name,
        role: "Syndic",
        espace: m.residence?.name ?? "—",
        phone: m.phone,
      })),
      ...responsables.map((r) => ({
        nom: r.user.name,
        role: r.role === "DIRECTEUR" ? "Directeur" : r.role === "PATRON" ? "Patron" : "Manager",
        espace: `${r.organisation.name} (${r.organisation.type === "SCHOOL" ? "école" : "boutique"})`,
        phone: r.user.phone,
      })),
    ],
  });
}

export async function POST(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const cible = typeof body?.cible === "string" ? body.cible : "";
  const titre = typeof body?.titre === "string" ? body.titre.trim() : "";
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  const ville = typeof body?.ville === "string" && body.ville ? body.ville : undefined;
  if (!["TOUS", "CITE", "SCHOOL", "BUSINESS"].includes(cible)) return jsonError("Cible invalide", 400);
  if (titre.length < 3) return jsonError("Titre trop court (3 caractères min.)", 400);
  if (message.length < 3) return jsonError("Message trop court", 400);

  const ids = await destinataires(cible, ville);
  await notifyUsers({ userIds: ids, title: titre, body: message, type: "INFO", push: true });
  return jsonOk({ envoye: ids.length, cible, ville: ville ?? null });
}

export async function PATCH(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const actif = body?.actif === true;
  const type = ["INFO", "MAINTENANCE", "PROMO"].includes(body?.type) ? body.type : "INFO";
  const message = typeof body?.message === "string" ? body.message.trim() : "";
  if (actif && message.length < 3) return jsonError("Message de bannière trop court", 400);
  await saveBanniereSysteme({ actif, type, message });
  return jsonOk({ actif, type, message });
}
