import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { generateHouseCode } from "@/lib/qr";

const HOUSING_TYPES = ["VILLA", "APPARTEMENT"];

async function uniqueHouseCode(): Promise<string> {
  for (let i = 0; i < 25; i++) {
    const code = generateHouseCode();
    const exists = await db.logement.findUnique({ where: { qrHouseCode: code } });
    if (!exists) return code;
  }
  // Probabilité quasi nulle ; dernier recours avec horodatage
  return `MAISON-${Date.now().toString(36).toUpperCase().slice(-6)}`;
}

async function getResidenceId(userId: string): Promise<string | null> {
  const user = await db.user.findUnique({ where: { id: userId }, select: { residenceId: true } });
  return user?.residenceId ?? null;
}

/** Créer un logement (avec QR Maison auto-généré). */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId ?? (await getResidenceId(user.id));
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { name?: string; type?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const name = body.name?.trim();
  if (!name) return jsonError("Le nom du logement est requis.");
  if (name.length > 80) return jsonError("Le nom du logement est trop long (80 caractères max).");
  const type = body.type && HOUSING_TYPES.includes(body.type) ? body.type : "VILLA";

  const logement = await db.logement.create({
    data: { residenceId, name, type, qrHouseCode: await uniqueHouseCode() },
  });

  return jsonOk({ ok: true, logement: { id: logement.id, name: logement.name } }, 201);
}

/** Renommer un logement ou régénérer son QR Maison. */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId ?? (await getResidenceId(user.id));
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  let body: { id?: string; name?: string; action?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  if (!body.id) return jsonError("Identifiant du logement manquant.");
  const logement = await db.logement.findUnique({ where: { id: body.id } });
  if (!logement || logement.residenceId !== residenceId) {
    return jsonError("Logement introuvable dans votre résidence.", 404);
  }

  if (body.action === "regenerate") {
    await db.logement.update({
      where: { id: logement.id },
      data: { qrHouseCode: await uniqueHouseCode() },
    });
    return jsonOk({ ok: true, action: "regenerate" });
  }

  const name = body.name?.trim();
  if (!name) return jsonError("Le nouveau nom est requis.");
  if (name.length > 80) return jsonError("Le nom du logement est trop long (80 caractères max).");

  await db.logement.update({ where: { id: logement.id }, data: { name } });
  return jsonOk({ ok: true });
}

/** Supprimer un logement (uniquement sans membres rattachés). */
export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser(["MANAGER"]);
  if (error) return error;

  const residenceId = user.residenceId ?? (await getResidenceId(user.id));
  if (!residenceId) return jsonError("Aucune résidence rattachée à votre compte.", 400);

  const id = new URL(request.url).searchParams.get("id");
  if (!id) return jsonError("Identifiant du logement manquant.");

  const logement = await db.logement.findUnique({ where: { id } });
  if (!logement || logement.residenceId !== residenceId) {
    return jsonError("Logement introuvable dans votre résidence.", 404);
  }

  const members = await db.logementMember.count({ where: { logementId: logement.id } });
  if (members > 0) {
    return jsonError(
      `Suppression impossible : ${members} membre${members > 1 ? "s" : ""} encore rattaché${members > 1 ? "s" : ""} à ce logement.`,
      400
    );
  }

  await db.$transaction([
    db.scan.deleteMany({ where: { logementId: logement.id } }),
    db.invitation.deleteMany({ where: { logementId: logement.id } }),
    db.shoppingItem.deleteMany({ where: { logementId: logement.id } }),
    db.logement.delete({ where: { id: logement.id } }),
  ]);

  return jsonOk({ ok: true });
}
