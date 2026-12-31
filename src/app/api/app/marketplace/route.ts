import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { qrDataUrl, commandeQrPayload } from "@/lib/qr";
import { runSweep } from "@/lib/sweep";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/marketplace — boutiques + produits + mes commandes + commandes récurrentes. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "marketplace");
  if (moduleError) return moduleError;

  // Planificateur : traite les commandes récurrentes arrivées à échéance + séjours/sécurité
  await runSweep().catch(() => undefined);

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonError("Aucun logement rattaché.", 403);
  const residence = memberships[0]?.logement.residence;
  if (!residence) return jsonError("Aucun logement rattaché.", 403);
  const logementIds = memberships.map((m) => m.logementId);

  const [boutiques, commandes, recurrentes] = await Promise.all([
    db.boutique.findMany({
      where: { residenceId: residence.id, active: true },
      include: { produits: { where: { active: true }, orderBy: { name: "asc" } } },
      orderBy: { name: "asc" },
    }),
    db.commande.findMany({
      where: { logementId: { in: logementIds } },
      include: { boutique: { select: { name: true, category: true } }, lignes: true },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    db.commandeRecurrente.findMany({
      where: { logementId: { in: logementIds }, active: true },
      include: { boutique: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const myCommandeIds = commandes.filter((c) => ["PAYEE", "EN_PREPARATION", "PRETE"].includes(c.statut)).map((c) => c.id);
  const qrUrls: Record<string, string> = {};
  for (const c of commandes) {
    if (myCommandeIds.includes(c.id)) {
      qrUrls[c.id] = await qrDataUrl(commandeQrPayload(c.deliveryQrToken), 320);
    }
  }

  return jsonOk({
    boutiques: boutiques.map((b) => ({
      id: b.id,
      name: b.name,
      category: b.category,
      phone: b.phone,
      address: b.address,
      commissionRate: b.commissionRate,
      produits: b.produits.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        price: p.price,
        unit: p.unit,
        stock: p.stock,
      })),
    })),
    commandes: commandes.map((c) => ({
      id: c.id,
      boutiqueName: c.boutique.name,
      statut: c.statut,
      total: c.total,
      commission: c.commission,
      deliveryNote: c.deliveryNote,
      lignes: c.lignes.map((l) => ({ name: l.name, price: l.price, qty: l.qty })),
      createdAt: c.createdAt.toISOString(),
      paidAt: c.paidAt?.toISOString() ?? null,
      deliveredAt: c.deliveredAt?.toISOString() ?? null,
      paymentRef: c.paymentRef,
      qrUrl: qrUrls[c.id] ?? null,
      deliveryQrToken: c.deliveryQrToken,
    })),
    recurrentes: recurrentes.map((r) => ({
      id: r.id,
      boutiqueName: r.boutique.name,
      items: JSON.parse(r.items) as { produitId?: string | null; name: string; price: number; qty: number }[],
      heure: r.heure,
      jours: r.jours,
      nextRunAt: r.nextRunAt?.toISOString() ?? null,
      lastCommandeId: r.lastCommandeId,
    })),
  });
}
