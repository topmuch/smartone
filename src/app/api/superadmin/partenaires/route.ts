// ─────────────────────────────────────────────────────────────
// SUPERADMIN — PARTENAIRES & MARKETPLACE.
// GET → annuaire de services (Smart Cité), prestataires de cours, commandes
//       et commissions marketplace gagnées.
// PATCH { type: SERVICE | PRESTATAIRE, id, verified?, commission? } →
//       valider/refuser un partenaire et fixer sa commission (%) par partenaire.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

export async function GET() {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;

  const [services, prestataires, boutiques, commandes] = await Promise.all([
    db.service.findMany({
      orderBy: [{ verified: "desc" }, { name: "asc" }],
      select: { id: true, category: true, name: true, phone: true, zone: true, specialty: true, verified: true, commission: true },
      take: 200,
    }),
    db.coursPrestataire.findMany({
      orderBy: [{ isValidated: "desc" }, { name: "asc" }],
      select: { id: true, name: true, photo: true, pricePerHour: true, isValidated: true, commission: true, residenceId: true },
      take: 100,
    }),
    db.boutique.findMany({
      select: { id: true, name: true, commissionRate: true, residence: { select: { name: true } }, _count: { select: { produits: true } } },
    }),
    db.commande.findMany({
      where: { statut: { in: ["CONFIRMED", "DONE"] } },
      select: { total: true, commission: true, createdAt: true, boutique: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
  ]);

  const residences = await db.residence.findMany({ select: { id: true, name: true } });
  const residencesById = new Map(residences.map((r) => [r.id, r.name]));

  const commissionsByBoutique = new Map<string, { total: number; commandes: number; ca: number }>();
  for (const c of commandes) {
    const key = c.boutique.name;
    const entry = commissionsByBoutique.get(key) ?? { total: 0, commandes: 0, ca: 0 };
    entry.total += c.commission;
    entry.ca += c.total;
    entry.commandes += 1;
    commissionsByBoutique.set(key, entry);
  }

  return jsonOk({
    services,
    prestataires: prestataires.map((p) => ({
      id: p.id,
      name: p.name,
      photo: p.photo,
      pricePerHour: p.pricePerHour,
      isValidated: p.isValidated,
      commission: p.commission,
      residenceName: residencesById.get(p.residenceId) ?? null,
    })),
    boutiques: boutiques.map((b) => ({
      id: b.id,
      name: b.name,
      residenceName: b.residence?.name ?? null,
      commissionRate: b.commissionRate,
      produits: b._count.produits,
      commissions: commissionsByBoutique.get(b.name) ?? { total: 0, commandes: 0, ca: 0 },
    })),
    commissionsTotal: commandes.reduce((acc, c) => acc + c.commission, 0),
    commandesTotal: commandes.length,
  });
}

export async function PATCH(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  const type = typeof body?.type === "string" ? body.type : "";
  if (!id || !["SERVICE", "PRESTATAIRE"].includes(type)) return jsonError("type ou id invalide", 400);
  const data: Record<string, unknown> = {};
  if (typeof body.verified === "boolean") data[type === "SERVICE" ? "verified" : "isValidated"] = body.verified;
  if (typeof body.commission === "number" && body.commission >= 0 && body.commission <= 50) data.commission = body.commission;
  if (Object.keys(data).length === 0) return jsonError("Rien à mettre à jour", 400);
  if (type === "SERVICE") {
    await db.service.update({ where: { id }, data });
  } else {
    await db.coursPrestataire.update({ where: { id }, data });
  }
  return jsonOk({ id, updated: true });
}
