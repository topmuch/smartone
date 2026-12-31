// ─────────────────────────────────────────────────────────────
// REGISTRE DES VISITEURS SANS QR — DÉCISION DU PROPRIÉTAIRE.
// POST /api/app/visiteurs/[id] { decision: "APPROVED" | "REFUSED" } :
//   • le visiteur sans QR présenté à la guérite est autorisé ou refusé ;
//   • le gardien est alerté INSTANTANÉMENT (notification + Web Push) ;
//   • si autorisé, il enregistre l'entrée (route /entrer) → main courante.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { resolveResidentMemberships } from "../../access";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const { id } = await params;

  const body = (await request.json().catch(() => null)) as { decision?: string } | null;
  const decision = body?.decision === "APPROVED" || body?.decision === "REFUSED" ? body.decision : null;
  if (!decision) return jsonError("decision invalide : APPROVED ou REFUSED attendu.");

  const demande = await db.visiteurSansQr.findUnique({
    where: { id },
    include: { logement: { select: { id: true, name: true } } },
  });
  if (!demande) return jsonError("Demande de visite introuvable.", 404);

  // Seuls les membres du logement hôte peuvent trancher.
  const memberships = await resolveResidentMemberships(user.id);
  if (!memberships.some((m) => m.logementId === demande.logementId)) {
    return jsonError("Cette demande concerne un autre logement.", 403);
  }
  if (demande.status !== "PENDING") {
    return jsonError("Cette demande a déjà été traitée.", 409);
  }

  const now = new Date();
  await db.visiteurSansQr.update({
    where: { id: demande.id },
    data: {
      status: decision,
      validatedById: user.id,
      validatedByName: user.name,
      validatedAt: now,
    },
  });

  const typeLabel =
    demande.type === "DELIVERY" ? "livreur" : demande.type === "ARTISAN" ? "artisan" : "visiteur";

  // Le gardien qui a enregistré la demande reçoit la décision en direct.
  if (demande.guardId) {
    await notifyUsers({
      userIds: [demande.guardId],
      title: decision === "APPROVED" ? "Visite autorisée" : "Visite refusée",
      body:
        decision === "APPROVED"
          ? `${user.name} a AUTORISÉ l'entrée de ${demande.name} (${typeLabel}) pour ${demande.logement.name}. Enregistrez le passage du visiteur.`
          : `${user.name} a REFUSÉ l'entrée de ${demande.name} (${typeLabel}) pour ${demande.logement.name}. Ne laissez pas entrer ce visiteur.`,
      type: "VISITEUR",
      push: true,
    });
  }

  return jsonOk({
    ok: true,
    status: decision,
    note:
      decision === "APPROVED"
        ? "Le gardien a été alerté — il enregistrera l'entrée du visiteur."
        : "Le gardien a été alerté — l'entrée est refusée.",
  });
}
