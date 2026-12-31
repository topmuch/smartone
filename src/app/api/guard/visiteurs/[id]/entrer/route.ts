// ─────────────────────────────────────────────────────────────
// Registre des visiteurs sans QR — ENTRÉE par le gardien.
// POST /api/guard/visiteurs/[id]/entrer : le propriétaire a AUTORISÉ la
// visite → le gardien enregistre le passage réel. Le scan est écrit dans le
// journal (main courante) comme toute entrée à la guérite, avec le nom du
// gardien validateur. Le propriétaire est prévenu que le visiteur est entré.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers, primaryUserIdsOfLogement } from "@/lib/notify";

export async function POST(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["GUARD"]);
  if (error) return error;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte gardien", 403);
  const { id } = await params;

  const demande = await db.visiteurSansQr.findUnique({
    where: { id },
    include: { logement: { select: { name: true } } },
  });
  if (!demande || demande.residenceId !== user.residenceId) {
    return jsonError("Demande de visite introuvable.", 404);
  }
  if (demande.status === "ENTERED") {
    return jsonError("L'entrée de ce visiteur est déjà enregistrée.", 409);
  }
  if (demande.status !== "APPROVED") {
    return jsonError(
      demande.status === "REFUSED"
        ? "Le propriétaire a refusé cette visite — l'entrée ne peut pas être enregistrée."
        : "Le propriétaire n'a pas encore autorisé cette visite.",
      403
    );
  }

  const now = new Date();

  // Scan AUTHORIZED dans la main courante : heure, identité du visiteur,
  // logement hôte et gardien validateur (exigence journal d'audit).
  const scan = await db.scan.create({
    data: {
      logementId: demande.logementId,
      personName: demande.name,
      personType: demande.type,
      direction: "ENTRY",
      result: "AUTHORIZED",
      scannedById: user.id,
      scannedByName: user.name,
    },
  });

  const updated = await db.visiteurSansQr.update({
    where: { id: demande.id },
    data: { status: "ENTERED", enteredAt: now, scanId: scan.id },
  });

  await notifyUsers({
    userIds: await primaryUserIdsOfLogement(demande.logementId),
    title: "Visiteur entré",
    body: `${demande.name} est entré à la guérite de ${demande.logement.name} à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} (enregistré par ${user.name}).`,
    type: "VISITEUR",
    push: true,
  });

  return jsonOk({
    ok: true,
    enteredAt: updated.enteredAt?.toISOString() ?? null,
    scanId: scan.id,
    note: "Entrée enregistrée dans la main courante.",
  });
}
