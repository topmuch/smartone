// ─────────────────────────────────────────────────────────────
// SCHOOL — Annonces du directeur (DIRECTEUR uniquement).
// POST multipart/form-data : {orgId, type: TEXTE|IMAGE|VOCALE, titre,
//   texte?, image? (fichier → data URL compressée côté client ou ici),
//   audio? (webm/opus ≤ 3 Mo), durationSec?, syntheseVocale?}
//   → bandeau texte / image / vocal (enregistré ou synthèse vocale du texte)
//     affiché automatiquement sur le dashboard des parents.
// GET  ?orgId → annonces envoyées (plus récentes d'abord).
// DELETE ?orgId&id → suppression d'une annonce.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { requireMembre } from "@/core/org";
import { AUDIO_MAX_SEC, saveAudio } from "@/core/school";

const TYPES = ["TEXTE", "IMAGE", "VOCALE"];
const IMAGE_MAX_BYTES = 2 * 1024 * 1024; // data URL compressée côté client (~2 Mo max)

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const annonces = await db.annonceEcole.findMany({
    where: { organisationId: orgId },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return jsonOk({
    annonces: annonces.map((a) => ({
      id: a.id,
      type: a.type,
      titre: a.titre,
      texte: a.texte,
      imageUrl: a.imageUrl,
      audioUrl: a.audioUrl,
      durationSec: a.durationSec,
      syntheseVocale: a.syntheseVocale,
      createdByName: a.createdByName,
      createdAt: a.createdAt.toISOString(),
    })),
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Requête multipart/form-data attendue", 400);
  }

  const orgId = (form.get("orgId") as string | null) ?? null;
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const type = (form.get("type") as string | null) ?? "";
  const titre = ((form.get("titre") as string | null) ?? "").trim();
  const texte = ((form.get("texte") as string | null) ?? "").trim() || null;
  const syntheseVocale = form.get("syntheseVocale") === "1";
  const imageUrlField = (form.get("imageUrl") as string | null) ?? null;
  const audio = form.get("audio");

  if (!TYPES.includes(type)) return jsonError("Type invalide (TEXTE, IMAGE ou VOCALE)", 400);
  if (!titre) return jsonError("Le titre est requis", 400);
  if (titre.length > 120) return jsonError("Titre trop long (120 caractères maximum)", 400);

  let imageUrl: string | null = null;
  let audioUrl: string | null = null;
  let durationSec: number | null = null;

  if (type === "TEXTE" && !texte) return jsonError("Le texte de l'annonce est requis", 400);

  if (type === "IMAGE") {
    if (!imageUrlField || !imageUrlField.startsWith("data:image/")) {
      return jsonError("Image requise (compressée, format data URL)", 400);
    }
    if (imageUrlField.length > IMAGE_MAX_BYTES) {
      return jsonError("Image trop volumineuse (2 Mo maximum après compression)", 400);
    }
    imageUrl = imageUrlField;
  }

  if (type === "VOCALE") {
    if (syntheseVocale) {
      // Synthèse vocale : le texte est lu à voix haute sur l'appareil du
      // parent (speechSynthesis) — aucun fichier audio à stocker.
      if (!texte) return jsonError("Le texte à lire est requis pour la synthèse vocale", 400);
    } else {
      // Vocal enregistré par le directeur : même contrainte que la messagerie.
      if (!(audio instanceof Blob) || audio.size === 0) return jsonError("Fichier audio requis", 400);
      if (audio.size > 3 * 1024 * 1024) return jsonError("Audio trop volumineux (3 Mo maximum)", 400);
      const duree = Math.trunc(Number(form.get("durationSec") ?? 0));
      if (!Number.isFinite(duree) || duree < 1 || duree > AUDIO_MAX_SEC) {
        return jsonError(`Durée invalide (1 à ${AUDIO_MAX_SEC} secondes)`, 400);
      }
      const saved = await saveAudio(audio);
      if (!saved) return jsonError("Audio invalide ou trop volumineux (3 Mo maximum)", 400);
      audioUrl = saved.fileUrl;
      durationSec = duree;
    }
  }

  const annonce = await db.annonceEcole.create({
    data: {
      organisationId: orgId,
      type,
      titre,
      texte,
      imageUrl,
      audioUrl,
      durationSec,
      syntheseVocale: type === "VOCALE" ? syntheseVocale : false,
      createdByUserId: user.id,
      createdByName: user.name,
    },
  });

  // Notification in-app aux parents d'élèves actifs (tuteurs avec compte PWA).
  try {
    const eleves = await db.eleve.findMany({
      where: { organisationId: orgId, statut: "ACTIF" },
      select: { id: true },
    });
    const tuteurs = await db.tuteur.findMany({
      where: { eleveId: { in: eleves.map((e) => e.id) }, userId: { not: null } },
      select: { userId: true },
    });
    const userIds = [...new Set(tuteurs.map((t) => t.userId).filter((v): v is string => Boolean(v)))];
    if (userIds.length > 0) {
      const typeLabel = type === "TEXTE" ? "annonce" : type === "IMAGE" ? "annonce avec image" : "annonce vocale";
      await notifyUsers({
        userIds,
        title: `Annonce de l'école — ${titre}`,
        body: `${user.name} a publié une ${typeLabel}. Consultez-la sur votre tableau de bord.`,
        type: "ANNOUNCEMENT",
        push: true,
      });
    }
  } catch (e) {
    console.error("[school-annonces] notification parents échouée:", e);
  }

  return jsonOk(
    {
      annonce: {
        id: annonce.id,
        type: annonce.type,
        titre: annonce.titre,
        createdAt: annonce.createdAt.toISOString(),
      },
    },
    201
  );
}

export async function DELETE(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const url = new URL(request.url);
  const orgId = url.searchParams.get("orgId");
  const id = url.searchParams.get("id");
  if (!orgId || !id) return jsonError("orgId et id requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const annonce = await db.annonceEcole.findUnique({ where: { id } });
  if (!annonce || annonce.organisationId !== orgId) return jsonError("Annonce introuvable", 404);
  await db.annonceEcole.delete({ where: { id } });
  return jsonOk({ ok: true });
}
