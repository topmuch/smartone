// ─────────────────────────────────────────────────────────────
// SCHOOL — Message vocal attaché à une déclaration d'absence (≤ 2 min).
// POST multipart/form-data : { declarationIds (JSON array), audio }
// Le vocal est joint à TOUTES les déclarations de la période : l'école
// reçoit la déclaration et le vocal ensemble dans sa boîte de réception.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { requireMembre } from "@/core/org";
import { requireModule, organisationOrgKey } from "@/core/modules";
import { journaliserEvenementCarte } from "@/core/cameleon";
import { saveAudio, AUDIO_MAX_SEC } from "@/core/school";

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

  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) return jsonError("Fichier audio requis", 400);
  if (audio.size > 3 * 1024 * 1024) return jsonError("Audio trop volumineux (3 Mo maximum)", 400);
  const durationSec = Math.trunc(Number(form.get("durationSec") ?? 0));
  if (!Number.isFinite(durationSec) || durationSec < 1 || durationSec > 120) {
    return jsonError("Durée invalide : le message vocal est limité à 2 minutes", 400);
  }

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

  const saved = await saveAudio(audio);
  if (!saved) return jsonError("Enregistrement audio impossible", 500);

  await db.declarationAbsence.updateMany({
    where: { id: { in: ids } },
    data: { audioUrl: saved.fileUrl },
  });

  const eleve = declarations[0]!.eleve;
  await journaliserEvenementCarte({
    organisationId: orgId,
    eleveId: eleve.id,
    personName: `${eleve.firstName} ${eleve.lastName}`,
    direction: "DECLARATION_VOCAL",
    method: "PARENT_PWA",
  });

  const directeurs = await db.membreOrganisation.findMany({
    where: { organisationId: orgId, status: "ACTIVE", role: "DIRECTEUR" },
    select: { userId: true },
  });
  if (directeurs.length > 0) {
    await notifyUsers({
      userIds: directeurs.map((d) => d.userId),
      title: `Message vocal — déclaration de ${eleve.firstName}`,
      body: `Le parent a joint un message vocal de ${durationSec} s à la déclaration d'absence de ${eleve.firstName} ${eleve.lastName} (${eleve.classe.name}). Écoutez-le dans Déclarations.`,
      type: "INFO",
      push: true,
    }).catch(() => undefined);
  }

  return jsonOk({ ok: true, audioUrl: saved.fileUrl });
}
