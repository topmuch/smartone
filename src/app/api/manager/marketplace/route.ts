import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { requireResidenceModule } from "@/core/modules";

/** GET /api/manager/marketplace — boutiques (avec produits), commandes récentes, commissions encaissées. */
export async function GET() {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "marketplace");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const [boutiques, commandes] = await Promise.all([
    db.boutique.findMany({
      where: { residenceId: user.residenceId },
      include: { produits: { orderBy: { name: "asc" } } },
      orderBy: { name: "asc" },
    }),
    db.commande.findMany({
      where: { residenceId: user.residenceId },
      include: { boutique: { select: { name: true } }, logement: { select: { name: true } }, lignes: true, user: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  const livrees = commandes.filter((c) => c.statut === "LIVREE");
  const commissionsTotal = livrees.reduce((s, c) => s + c.commission, 0);
  const caTotal = livrees.reduce((s, c) => s + c.total, 0);

  return jsonOk({
    boutiques: boutiques.map((b) => ({
      id: b.id,
      name: b.name,
      category: b.category,
      phone: b.phone,
      address: b.address,
      commissionRate: b.commissionRate,
      active: b.active,
      produits: b.produits.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        price: p.price,
        unit: p.unit,
        stock: p.stock,
        active: p.active,
      })),
    })),
    commandes: commandes.map((c) => ({
      id: c.id,
      boutiqueName: c.boutique.name,
      logementName: c.logement.name,
      userName: c.user.name,
      statut: c.statut,
      total: c.total,
      commission: c.commission,
      lignes: c.lignes.map((l) => ({ name: l.name, price: l.price, qty: l.qty })),
      deliveryQrToken: c.deliveryQrToken,
      createdAt: c.createdAt.toISOString(),
    })),
    stats: { caTotal, commissionsTotal, commandesLivrees: livrees.length },
  });
}

/**
 * POST /api/manager/marketplace — gestion des boutiques partenaires :
 *  - { action: "boutique", name, category, phone?, address?, commissionRate? }  → création
 *  - { action: "produit", boutiqueId, name, price, unit?, stock?, description? } → ajout produit
 *  - { action: "commande-statut", commandeId, statut } → préparation / prêt (EN_PREPARATION, PRETE)
 * PATCH — { action: "produit-toggle", produitId, active } / { action: "boutique-toggle", boutiqueId, active }
 * DELETE — { action: "produit", produitId } / { action: "boutique", boutiqueId }
 */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "marketplace");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  const action = body.action as string;

  if (action === "boutique") {
    const name = String(body.name ?? "").trim();
    if (!name) return jsonError("Nom de la boutique requis.");
    const commissionRate = Number(body.commissionRate ?? 0.07);
    if (commissionRate < 0.05 || commissionRate > 0.10) return jsonError("Commission entre 5 % et 10 %.");
    const boutique = await db.boutique.create({
      data: {
        residenceId: user.residenceId,
        name,
        category: String(body.category ?? "AUTRE"),
        phone: (body.phone as string)?.trim() || null,
        address: (body.address as string)?.trim() || null,
        commissionRate,
      },
    });
    return jsonOk({ ok: true, id: boutique.id }, 201);
  }

  if (action === "produit") {
    const boutiqueId = String(body.boutiqueId ?? "");
    const name = String(body.name ?? "").trim();
    const price = Number(body.price);
    if (!name || !Number.isInteger(price) || price <= 0) return jsonError("Nom et prix (entier FCFA) requis.");
    const boutique = await db.boutique.findUnique({ where: { id: boutiqueId } });
    if (!boutique || boutique.residenceId !== user.residenceId) return jsonError("Boutique introuvable.", 404);
    const stock = body.stock == null ? null : Number(body.stock);
    const produit = await db.produit.create({
      data: {
        boutiqueId,
        name,
        description: (body.description as string)?.trim() || null,
        price,
        unit: String(body.unit ?? "unité").trim() || "unité",
        stock: stock != null && Number.isInteger(stock) && stock >= 0 ? stock : null,
      },
    });
    return jsonOk({ ok: true, id: produit.id }, 201);
  }

  if (action === "commande-statut") {
    const commandeId = String(body.commandeId ?? "");
    const statut = String(body.statut ?? "");
    if (!["EN_PREPARATION", "PRETE"].includes(statut)) return jsonError("Statut invalide (EN_PREPARATION ou PRETE).");
    const commande = await db.commande.findUnique({ where: { id: commandeId }, include: { boutique: { select: { name: true } } } });
    if (!commande || commande.residenceId !== user.residenceId) return jsonError("Commande introuvable.", 404);
    if (!["PAYEE", "EN_PREPARATION"].includes(commande.statut) && !(statut === "EN_PREPARATION" && commande.statut === "PRETE")) {
      return jsonError(`Transition impossible depuis le statut ${commande.statut}.`, 400);
    }
    await db.commande.update({ where: { id: commande.id }, data: { statut } });
    await notifyUsers({
      userIds: [commande.userId],
      title: statut === "PRETE" ? "Commande prête" : "Commande en préparation",
      body: statut === "PRETE"
        ? `Votre commande chez ${commande.boutique.name} est prête : le livreur arrive bientôt à votre villa.`
        : `Votre commande chez ${commande.boutique.name} est en préparation.`,
      type: "MARKETPLACE",
    });
    return jsonOk({ ok: true, statut });
  }

  return jsonError("Action inconnue. Actions valides : boutique, produit, commande-statut.");
}

export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "marketplace");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  const action = body.action as string;
  const active = body.active !== false;

  if (action === "boutique-toggle") {
    const boutique = await db.boutique.findUnique({ where: { id: String(body.boutiqueId ?? "") } });
    if (!boutique || boutique.residenceId !== user.residenceId) return jsonError("Boutique introuvable.", 404);
    await db.boutique.update({ where: { id: boutique.id }, data: { active } });
    return jsonOk({ ok: true, active });
  }
  if (action === "produit-toggle") {
    const produit = await db.produit.findUnique({ where: { id: String(body.produitId ?? "") }, include: { boutique: true } });
    if (!produit || produit.boutique.residenceId !== user.residenceId) return jsonError("Produit introuvable.", 404);
    await db.produit.update({ where: { id: produit.id }, data: { active } });
    return jsonOk({ ok: true, active });
  }
  return jsonError("Action inconnue.");
}

export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;
  const moduleError = await requireResidenceModule(user.residenceId, "marketplace");
  if (moduleError) return moduleError;
  if (!user.residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  const action = body.action as string;

  if (action === "produit") {
    const produit = await db.produit.findUnique({ where: { id: String(body.produitId ?? "") }, include: { boutique: true } });
    if (!produit || produit.boutique.residenceId !== user.residenceId) return jsonError("Produit introuvable.", 404);
    await db.produit.delete({ where: { id: produit.id } });
    return jsonOk({ ok: true });
  }
  if (action === "boutique") {
    const boutiqueId = String(body.boutiqueId ?? "");
    const boutique = await db.boutique.findUnique({ where: { id: boutiqueId } });
    if (!boutique || boutique.residenceId !== user.residenceId) return jsonError("Boutique introuvable.", 404);
    const commandes = await db.commande.count({ where: { boutiqueId } });
    if (commandes > 0) {
      // Boutique avec historique : désactivation plutôt que suppression (traçabilité)
      await db.boutique.update({ where: { id: boutiqueId }, data: { active: false } });
      return jsonOk({ ok: true, deactivated: true, message: "Boutique avec historique de commandes : désactivée au lieu d'être supprimée." });
    }
    await db.produit.deleteMany({ where: { boutiqueId } });
    await db.boutique.delete({ where: { id: boutiqueId } });
    return jsonOk({ ok: true });
  }
  return jsonError("Action inconnue.");
}
