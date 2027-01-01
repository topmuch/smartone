// ─────────────────────────────────────────────────────────────
// SCHOOL — Justificatif PHOTO attaché à une déclaration d'absence.
// POST multipart/form-data : { declarationIds (JSON array), photo }
// Photo compressée côté client (dataURL JPEG ≤ ~800 px). L'école reçoit
// déclaration + justificatif ensemble ; chaque pièce est journalisée.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { requireMembre } from "@/core/org";
import { requireModule, organisationOrgKey } from "@/core/modules";
import { journaliserEvenementCarte } from "@/core/cameleon";

const PHOTO_MAX_BYTES = 4 * 1024 * 1024;

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Requête multipart/form-data attendue", 400);
  }

  let ids: string[] = [];
  try {
    const raw = JSON.parse((form.get("declarationIds") as string) ?? "[]");
    if (Array.isArray(raw)) ids = raw.filter((v): v is string => typeof v === "string");
  } catch {
    return jsonError("declarationIds invalide", 400);
  }
  if (ids.length === 0) return jsonError("declarationIds requis", 400);

  const photo = form.get("photo");
  if (!(photo instanceof Blob) || photo.size === 0) return jsonError("Photo requise", 400);
  if (photo.size > PHOTO_MAX_BYTES) return jsonError("Photo trop volumineuse (4 Mo maximum)", 400);
  const type = photo.type || "";
  if (!type.startsWith("image/")) return jsonError("Le justificatif doit être une image (ordonnance, certificat…)", 400);

  const declarations = await db.declarationAbsence.findMany({
    where: { id: { in: ids } },
    include: { eleve: { select: { id: true, firstName: true, lastName: true, organisationId: true, classe: { select: { name: true } } } } },
  });
  if (declarations.length === 0) return jsonError("Déclaration introuvable", 404);

  const orgId = declarations[0]!.eleve.organisationId;
  const moduleError = await requireModule(organisationOrgKey(orgId), "prevenir");
  if (moduleError) return moduleError;

  // Le parent doit être tuteur de l'élève (ou directeur).
  const membre = await db.membreOrganisation.findUnique({
    where: { organisationId_userId: { organisationId: orgId, userId: user.id } },
  });
  const isDirecteur = Boolean(membre && membre.status === "ACTIVE" && membre.role === "DIRECTEUR");
  const isTuteur = await db.tuteur.findFirst({ where: { eleveId: declarations[0]!.eleveId, userId: user.id }, select: { id: true } });
  if (!isDirecteur && !isTuteur && user.role !== "SUPERADMIN") {
    return jsonError("Accès refusé", 403);
  }

  // Stockage : dataURL (même pattern que les photos d'élèves / annonces).
  const bytes = Buffer.from(await photo.arrayBuffer());
  const dataUrl = `data:${type};base64,${bytes.toString("base64")}`;

  await db.declarationAbsence.updateMany({
    where: { id: { in: ids } },
    data: { photoUrl: dataUrl },
  });

  const eleve = declarations[0]!.eleve;
  await journaliserEvenementCarte({
    organisationId: orgId,
    eleveId: eleve.id,
    personName: `${eleve.firstName} ${eleve.lastName}`,
    direction: "DECLARATION_JUSTIFICATIF",
    method: "PARENT_PWA",
  });

  const directeurs = await db.membreOrganisation.findMany({
    where: { organisationId: orgId, status: "ACTIVE", role: "DIRECTEUR" },
    select: { userId: true },
  });
  if (directeurs.length > 0) {
    await notifyUsers({
      userIds: directeurs.map((d) => d.userId),
      title: `Justificatif photo — déclaration de ${eleve.firstName}`,
      body: `Le parent a joint une photo justificative (ordonnance, certificat…) à la déclaration d'absence de ${eleve.firstName} ${eleve.lastName} (${eleve.classe.name}). Consultez-la dans Déclarations.`,
      type: "INFO",
      push: true,
    }).catch(() => undefined);
  }

  return jsonOk({ ok: true, photoUrl: dataUrl });
}
