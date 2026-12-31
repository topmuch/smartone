// ─────────────────────────────────────────────────────────────
// SCHOOL — Messagerie vocale du directeur (DIRECTEUR uniquement).
// POST multipart/form-data : {audio (webm/opus), durationSec, broadcast, targetId?, title?}
//   durée max 180 s, taille max 3 Mo → fichier stocké via saveAudio (core/school)
// GET ?orgId → messages envoyés + réponses reçues + listenedBy
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { requireMembre } from "@/core/org";
import { AUDIO_MAX_SEC, saveAudio } from "@/core/school";
import { requireModule, organisationOrgKey } from "@/core/modules";

const BROADCASTS = ["ALL", "UNITE", "ELEVE"];

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "boite_vocale");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const messages = await db.messagesVocaux.findMany({
    where: {
      organisationId: orgId,
      OR: [
        { senderUserId: user.id, senderRole: "SCHOOL" },
        { senderRole: "PARENT" }, // vocaux spontanés des parents à écouter
        { senderRole: "SCHOOL", senderUserId: user.id }, // compat anciens envois
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 80,
    include: {
      sender: { select: { id: true, name: true } },
      reponses: {
        include: { sender: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

  // Libellés des cibles (classes / élèves)
  const uniteIds = messages.filter((m) => m.broadcast === "UNITE" && m.targetId).map((m) => m.targetId as string);
  const eleveIds = messages.filter((m) => m.broadcast === "ELEVE" && m.targetId).map((m) => m.targetId as string);
  const [unites, eleves] = await Promise.all([
    uniteIds.length ? db.unite.findMany({ where: { id: { in: uniteIds } }, select: { id: true, name: true } }) : [],
    eleveIds.length
      ? db.eleve.findMany({ where: { id: { in: eleveIds } }, select: { id: true, firstName: true, lastName: true } })
      : [],
  ]);
  const uniteNameById = new Map(unites.map((u) => [u.id, u.name]));
  const eleveNameById = new Map(eleves.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));

  return jsonOk({
    messages: messages.map((m) => {
      let listenedBy: string[] = [];
      try {
        const parsed = JSON.parse(m.listenedBy || "[]") as unknown;
        if (Array.isArray(parsed)) listenedBy = parsed.filter((v): v is string => typeof v === "string");
      } catch {
        listenedBy = [];
      }
      return {
        id: m.id,
        title: m.title,
        durationSec: m.durationSec,
        fileUrl: m.fileUrl,
        broadcast: m.broadcast,
        targetId: m.targetId,
        senderRole: m.senderRole,
        senderName: m.sender.name,
        isFromParent: m.senderRole === "PARENT",
        heard: m.senderRole === "PARENT" ? listenedBy.length > 0 : undefined,
        targetLabel:
          m.senderRole === "PARENT"
            ? (m.targetId ? (eleveNameById.get(m.targetId) ?? "Élève") : "Élève")
            : m.broadcast === "ALL"
              ? "Toute l'école"
              : m.broadcast === "UNITE"
                ? (m.targetId ? (uniteNameById.get(m.targetId) ?? "Classe") : "Classe")
                : (m.targetId ? (eleveNameById.get(m.targetId) ?? "Élève") : "Élève"),
        listenedCount: listenedBy.length,
        listenedBy,
        createdAt: m.createdAt.toISOString(),
        reponses: m.reponses.map((r) => ({
          id: r.id,
          senderName: r.sender.name,
          durationSec: r.durationSec,
          fileUrl: r.fileUrl,
          createdAt: r.createdAt.toISOString(),
        })),
      };
    }),
  });
}

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  // JSON { orgId, messageId, action: "listen" } → écoute d'un vocal parent :
  // état « écouté » + journal scellé + le parent est notifié.
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    const body = await request.json().catch(() => null);
    const orgId = typeof body?.orgId === "string" ? body.orgId : null;
    const messageId = typeof body?.messageId === "string" ? body.messageId : null;
    if (!orgId || !messageId) return jsonError("orgId et messageId requis", 400);
    const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
    if (err) return err;
    const moduleError = await requireModule(organisationOrgKey(orgId), "boite_vocale");
    if (moduleError) return moduleError;
    const message = await db.messagesVocaux.findUnique({ where: { id: messageId } });
    if (!message || message.organisationId !== orgId) return jsonError("Message introuvable", 404);

    let listenedBy: string[] = [];
    try {
      const parsed = JSON.parse(message.listenedBy || "[]") as unknown;
      if (Array.isArray(parsed)) listenedBy = parsed.filter((v): v is string => typeof v === "string");
    } catch {
      listenedBy = [];
    }
    if (!listenedBy.includes(user.id)) listenedBy.push(user.id);
    await db.messagesVocaux.update({ where: { id: messageId }, data: { listenedBy: JSON.stringify(listenedBy) } });

    if (message.senderRole === "PARENT") {
      await notifyUsers({
        userIds: [message.senderUserId],
        title: "Votre vocal a été écouté par l'école",
        body: `La direction de l'école a écouté votre message vocal à ${new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Dakar", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date())}. Vous pouvez recevoir une réponse dans Messagerie.`,
        type: "INFO",
        push: true,
      }).catch(() => undefined);
    }
    return jsonOk({ listened: true, listenedCount: listenedBy.length });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Requête multipart/form-data attendue", 400);
  }

  const orgId = (form.get("orgId") as string | null) ?? null;
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "boite_vocale");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["DIRECTEUR"], user.role);
  if (err) return err;

  const audio = form.get("audio");
  if (!(audio instanceof Blob) || audio.size === 0) return jsonError("Fichier audio requis", 400);
  if (audio.size > 3 * 1024 * 1024) return jsonError("Audio trop volumineux (3 Mo maximum)", 400);

  const durationSec = Math.trunc(Number(form.get("durationSec") ?? 0));
  if (!Number.isFinite(durationSec) || durationSec < 1 || durationSec > AUDIO_MAX_SEC) {
    return jsonError(`Durée invalide (1 à ${AUDIO_MAX_SEC} secondes)`, 400);
  }

  const broadcast = (form.get("broadcast") as string | null) ?? "ALL";
  if (!BROADCASTS.includes(broadcast)) return jsonError("broadcast invalide : ALL, UNITE ou ELEVE", 400);
  const targetId = (form.get("targetId") as string | null) ?? null;
  const title = (form.get("title") as string | null)?.trim() || null;

  if (broadcast === "UNITE") {
    if (!targetId) return jsonError("targetId requis pour une diffusion par classe", 400);
    const unite = await db.unite.findUnique({ where: { id: targetId } });
    if (!unite || unite.organisationId !== orgId || unite.type !== "CLASSE") {
      return jsonError("Classe cible invalide", 400);
    }
  }
  if (broadcast === "ELEVE") {
    if (!targetId) return jsonError("targetId requis pour une diffusion à un élève", 400);
    const eleve = await db.eleve.findUnique({ where: { id: targetId } });
    if (!eleve || eleve.organisationId !== orgId) return jsonError("Élève cible invalide", 400);
  }

  const saved = await saveAudio(audio);
  if (!saved) return jsonError("Audio invalide ou trop volumineux (3 Mo maximum)", 400);

  const message = await db.messagesVocaux.create({
    data: {
      organisationId: orgId,
      senderUserId: user.id,
      senderRole: "SCHOOL",
      title,
      durationSec,
      fileUrl: saved.fileUrl,
      broadcast,
      targetId: broadcast === "ALL" ? null : targetId,
    },
  });

  // Notification in-app aux parents concernés (tuteurs avec compte PWA).
  try {
    const eleveFilter =
      broadcast === "ALL"
        ? { organisationId: orgId, statut: "ACTIF" as const }
        : broadcast === "UNITE"
          ? { organisationId: orgId, statut: "ACTIF" as const, classeId: targetId as string }
          : { organisationId: orgId, statut: "ACTIF" as const, id: targetId as string };
    const eleves = await db.eleve.findMany({ where: eleveFilter, select: { id: true } });
    const tuteurs = await db.tuteur.findMany({
      where: { eleveId: { in: eleves.map((e) => e.id) }, userId: { not: null } },
      select: { userId: true },
    });
    const userIds = [...new Set(tuteurs.map((t) => t.userId).filter((v): v is string => Boolean(v)))];
    if (userIds.length > 0) {
      await notifyUsers({
        userIds,
        title: "Nouveau message vocal de l'école",
        body: `${user.name} — ${title ?? "message vocal"} (${durationSec} s). Écoutez-le dans l'espace parent.`,
        type: "ANNOUNCEMENT",
      });
    }
  } catch (e) {
    console.error("[school-vocal] notification parents échouée:", e);
  }

  return jsonOk({ message: { id: message.id, fileUrl: message.fileUrl, broadcast: message.broadcast } }, 201);
}
