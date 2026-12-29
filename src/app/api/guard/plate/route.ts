import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { normalizePlate } from "@/lib/security";
import { notifyUsers, primaryUserIdsOfLogement, staffUserIdsOfResidence } from "@/lib/notify";

/**
 * POST /api/guard/plate — contrôle plaque à la barrière (reconnaissance):
 * le gardien saisit la plaque lue sur le véhicule.
 *  - Plaque enregistrée → barrière ouverte automatiquement + Scan entrée du propriétaire.
 *  - Plaque inconnue → SecuriteEvenement VEHICULE_INCONNU (alerte 2h gérée par le planificateur).
 * Body : { plate, position? }  — position = "barrière principale", "parking visiteurs"…
 */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["GUARD", "MANAGER"]);
  if (error) return error;
  if (!user.residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { plate?: string; position?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  const plate = normalizePlate(body.plate ?? "");
  if (!/^[A-Z0-9-]{4,15}$/.test(plate)) return jsonError("Plaque invalide.");
  const position = body.position?.trim() || "Barrière principale";

  const vehicule = await db.vehicule.findUnique({
    where: { residenceId_plate: { residenceId: user.residenceId, plate } },
    include: { logement: { select: { name: true } }, user: { select: { name: true } } },
  });

  if (vehicule) {
    // Reconnaissance positive : barrière ouverte + Scan entrée tracé
    await db.scan.create({
      data: {
        logementId: vehicule.logementId,
        userId: vehicule.userId,
        personName: `${vehicule.user.name} (véhicule ${vehicule.plate})`,
        personType: "MEMBER",
        direction: "ENTRY",
        result: "AUTHORIZED",
        scannedById: user.id,
        scannedByName: user.name,
      },
    });
    await db.securiteEvenement.create({
      data: {
        residenceId: user.residenceId,
        logementId: vehicule.logementId,
        type: "VEHICULE_RECONNU",
        plate,
        position,
        detail: `Véhicule reconnu (${vehicule.model ?? "modèle non précisé"}, ${vehicule.color ?? "couleur non précisée"}) — barrière ouverte automatiquement pour ${vehicule.user.name} (${vehicule.logement.name}).`,
        statut: "INFO",
        handledBy: user.id,
        handledByName: user.name,
        handledAt: new Date(),
      },
    });
    await notifyUsers({
      userIds: await primaryUserIdsOfLogement(vehicule.logementId),
      title: "Véhicule reconnu",
      body: `${vehicule.plate} (${vehicule.user.name}) vient d'entrer via la barrière ${position.toLowerCase()} — ouverture automatique.`,
      type: "SECURITY",
    });
    return jsonOk({
      ok: true,
      recognized: true,
      plate,
      owner: vehicule.user.name,
      logement: vehicule.logement.name,
      model: vehicule.model,
      color: vehicule.color,
      message: `Plaque reconnue : ${vehicule.user.name} — ${vehicule.logement.name}. Barrière ouverte.`,
    });
  }

  // Plaque inconnue → alerte (le planificateur remonte les véhicules stationnés > 2h)
  const evenement = await db.securiteEvenement.create({
    data: {
      residenceId: user.residenceId,
      type: "VEHICULE_INCONNU",
      plate,
      position,
      detail: `Véhicule non enregistré vu à la ${position.toLowerCase()}. Vérification manuelle nécessaire.`,
      statut: "ALERTE",
    },
  });
  await notifyUsers({
    userIds: await staffUserIdsOfResidence(user.residenceId),
    title: "Véhicule inconnu à la barrière",
    body: `Plaque ${plate} non enregistrée à la ${position.toLowerCase()} — contrôlée par ${user.name}. Si le véhicule reste dans la résidence plus de 2h, une alerte sera remontée automatiquement.`,
    type: "SECURITY",
    push: true,
  });

  return jsonOk({
    ok: true,
    recognized: false,
    plate,
    evenementId: evenement.id,
    message: `Plaque ${plate} NON enregistrée : accès après vérification manuelle du gardien. Alerte sécurité créée.`,
  });
}

/** GET /api/guard/plate — derniers contrôles plaque de la résidence (affichage guérite). */
export async function GET() {
  const { user, error } = await requireApiUser(["GUARD", "MANAGER"]);
  if (error) return error;
  if (!user.residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const evenements = await db.securiteEvenement.findMany({
    where: { residenceId: user.residenceId, type: { in: ["VEHICULE_RECONNU", "VEHICULE_INCONNU"] } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return jsonOk({
    evenements: evenements.map((e) => ({
      id: e.id,
      type: e.type,
      plate: e.plate,
      position: e.position,
      detail: e.detail,
      statut: e.statut,
      createdAt: e.createdAt.toISOString(),
    })),
  });
}
