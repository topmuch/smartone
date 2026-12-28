import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { getAuthorizedUser } from "@/lib/auth";
import { generateHouseCode } from "@/lib/qr";

/**
 * Rattachement d'un résident à une résidence + logement.
 * Deux voies :
 *  - joinCode : code fourni par le syndic → rattachement immédiat et vérifié
 *  - demande : résidence choisie par son nom → en attente de validation syndic (isVerified=false)
 */
export async function POST(request: Request) {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) return jsonError("Non authentifié", 401);

  let body: { joinCode?: string; residenceId?: string; logementId?: string; byRequest?: boolean };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  // ── Voie 1 : code du syndic (immédiat, vérifié) ──────────
  if (body.joinCode) {
    const residence = await db.residence.findUnique({ where: { joinCode: body.joinCode.trim().toUpperCase() } });
    if (!residence) return jsonError("Code résidence inconnu.", 404);

    const logements = await db.logement.findMany({
      where: { residenceId: residence.id },
      orderBy: { name: "asc" },
    });
    return jsonOk({
      residence: { id: residence.id, name: residence.name, neighborhood: residence.neighborhood },
      logements: logements.map((l) => ({ id: l.id, name: l.name, type: l.type })),
    });
  }

  // ── Confirmation du rattachement (logement choisi) ───────
  if (body.residenceId && body.logementId) {
    const logement = await db.logement.findUnique({
      where: { id: body.logementId },
      include: { residence: true },
    });
    if (!logement || logement.residenceId !== body.residenceId) {
      return jsonError("Logement introuvable dans cette résidence.", 404);
    }
    const existing = await db.logementMember.findUnique({
      where: { userId_logementId: { userId: user.id, logementId: logement.id } },
    });
    if (existing) return jsonError("Vous êtes déjà rattaché à ce logement.");

    const byRequest = body.byRequest === true;

    const [, updatedUser] = await db.$transaction([
      db.logementMember.create({
        data: { userId: user.id, logementId: logement.id, type: "RESIDENT", isPrimary: true },
      }),
      db.user.update({
        where: { id: user.id },
        data: { isVerified: !byRequest, residenceId: null },
      }),
    ]);

    // Si le logement n'a pas encore de QR maison, on en génère un
    if (!logement.qrHouseCode) {
      await db.logement.update({
        where: { id: logement.id },
        data: { qrHouseCode: generateHouseCode() },
      });
    }

    return jsonOk({
      ok: true,
      verified: updatedUser.isVerified,
      next: updatedUser.isVerified ? "/app" : "/app",
      pendingValidation: byRequest,
    });
  }

  return jsonError("Paramètres de rattachement manquants.");
}

/** Liste des résidences pour la demande manuelle (nom → résidence). */
export async function GET() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) return jsonError("Non authentifié", 401);
  const residences = await db.residence.findMany({
    orderBy: { name: "asc" },
    select: { id: true, name: true, neighborhood: true, address: true },
  });
  return jsonOk({ residences });
}
