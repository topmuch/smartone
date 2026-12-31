import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { requireResidentModule } from "@/core/modules";

/**
 * POST /api/app/marketplace/recurrentes — créer une commande récurrente
 * ("Pain + lait tous les matins à 7h") : { boutiqueId, items, heure, jours }
 * PATCH — activer / désactiver : { id, active }
 * DELETE — supprimer : { id }
 */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "marketplace");
  if (moduleError) return moduleError;

  let body: { boutiqueId?: string; items?: { produitId: string; qty: number }[]; heure?: number; jours?: number[] };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }

  if (!body.boutiqueId || !Array.isArray(body.items) || body.items.length === 0) {
    return jsonError("Boutique et articles requis.");
  }
  const heure = Math.min(23, Math.max(0, Number(body.heure ?? 7)));
  const jours = (body.jours ?? [1, 2, 3, 4, 5, 6, 7]).filter((d) => d >= 1 && d <= 7).join(",");
  if (!jours) return jsonError("Choisissez au moins un jour.");

  const memberships = await resolveResidentMemberships(user.id);
  const membership = memberships.find((m) => m.isPrimary) ?? memberships[0];
  if (!membership) return jsonError("Aucun logement rattaché.", 403);

  const boutique = await db.boutique.findUnique({ where: { id: body.boutiqueId } });
  if (!boutique || boutique.residenceId !== membership.logement.residenceId) return jsonError("Boutique introuvable.", 404);

  // Construit les items enrichis depuis les produits réels (prix figés au moment de la création)
  const items: { produitId: string | null; name: string; price: number; qty: number }[] = [];
  for (const item of body.items) {
    if (!item.produitId || !Number.isInteger(item.qty) || item.qty <= 0 || item.qty > 99) {
      return jsonError("Article invalide.");
    }
    const produit = await db.produit.findUnique({ where: { id: item.produitId } });
    if (!produit || produit.boutiqueId !== boutique.id || !produit.active) return jsonError("Produit introuvable dans cette boutique.");
    items.push({ produitId: produit.id, name: produit.name, price: produit.price, qty: item.qty });
  }

  // Prochaine exécution selon jours + heure
  const now = new Date();
  const daySet = new Set(jours.split(",").map(Number));
  let nextRunAt: Date | null = null;
  for (let add = 1; add <= 8; add++) {
    const d = new Date(now.getTime() + add * 86_400_000);
    const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay();
    if (!daySet.has(dow)) continue;
    d.setUTCHours(heure, 0, 0, 0);
    if (d.getTime() > now.getTime()) {
      nextRunAt = d;
      break;
    }
  }

  const recurrente = await db.commandeRecurrente.create({
    data: {
      logementId: membership.logementId,
      boutiqueId: boutique.id,
      userId: user.id,
      items: JSON.stringify(items),
      heure,
      jours,
      nextRunAt,
    },
  });

  return jsonOk(
    {
      ok: true,
      id: recurrente.id,
      items,
      heure,
      jours,
      nextRunAt: nextRunAt?.toISOString() ?? null,
    },
    201
  );
}

export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "marketplace");
  if (moduleError) return moduleError;
  let body: { id?: string; active?: boolean };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  if (!body.id) return jsonError("Identifiant requis.");

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const recurrente = await db.commandeRecurrente.findUnique({ where: { id: body.id } });
  if (!recurrente || !logementIds.includes(recurrente.logementId)) return jsonError("Commande récurrente introuvable.", 404);

  await db.commandeRecurrente.update({
    where: { id: recurrente.id },
    data: { active: body.active !== false },
  });
  return jsonOk({ ok: true, active: body.active !== false });
}

export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "marketplace");
  if (moduleError) return moduleError;
  let body: { id?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  if (!body.id) return jsonError("Identifiant requis.");

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const recurrente = await db.commandeRecurrente.findUnique({ where: { id: body.id } });
  if (!recurrente || !logementIds.includes(recurrente.logementId)) return jsonError("Commande récurrente introuvable.", 404);

  await db.commandeRecurrente.delete({ where: { id: recurrente.id } });
  return jsonOk({ ok: true });
}
