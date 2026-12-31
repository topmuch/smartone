// ─────────────────────────────────────────────────────────────
// SCHOOL — Message vocal de justification d'absence. PARENT.
// POST multipart/form-data : { alerteId, audio (webm/opus), durationSec? }
// Le parent ajoute un enregistrement vocal à son onglet absence
// (« enfant non arrivé ») : la direction écoute la justification
// directement depuis l'onglet Alertes de son tableau de bord.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { membreUserIdsOfOrg } from "@/core/org";
import { notifyUsers } from "@/lib/notify";
import { saveAudio } from "@/core/school";

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("multipart/form-data attendu", 400);
  const alerteId = typeof form.get("alerteId") === "string" ? (form.get("alerteId") as string).trim() : "";
  if (!alerteId) return jsonError("alerteId requis", 400);
  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) return jsonError("Fichier audio requis", 400);
  if (audio.size > 3 * 1024 * 1024) return jsonError("Audio trop volumineux (3 Mo maximum)", 400);

  const alerte = await db.alerteNonArrive.findUnique({
    where: { id: alerteId },
    include: { eleve: { include: { classe: { select: { name: true } } } } },
  });
  if (!alerte) return jsonError("Alerte introuvable", 404);

  // Seul un tuteur de l'élève peut joindre une justification vocale.
  const lien = await db.tuteur.findFirst({
    where: { eleveId: alerte.eleveId, userId: user.id },
    select: { id: true, name: true },
  });
  if (!lien) return jsonError("Accès refusé : vous n'êtes pas tuteur de cet élève", 403);

  const saved = await saveAudio(audio);
  if (!saved) return jsonError("Audio invalide ou trop volumineux", 400);

  const updated = await db.alerteNonArrive.update({
    where: { id: alerte.id },
    data: { justifAudioUrl: saved.fileUrl },
    select: { id: true, justifAudioUrl: true, statut: true },
  });

  // La direction est prévenue : une justification vocale est disponible.
  const directeurs = await membreUserIdsOfOrg(alerte.organisationId, ["DIRECTEUR"]);
  if (directeurs.length > 0) {
    await notifyUsers({
      userIds: directeurs,
      title: "Message vocal d'absence reçu",
      body: `${alerte.eleve.firstName} ${alerte.eleve.lastName} (${alerte.eleve.classe.name}) — ${lien.name} a laissé un message vocal sur l'alerte du jour. Écoutez-le dans l'onglet Alertes.`,
      type: "INFO",
      push: true,
    }).catch(() => undefined);
  }

  return jsonOk({ alerte: updated });
}
