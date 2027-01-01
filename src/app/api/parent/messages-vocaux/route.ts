// ─────────────────────────────────────────────────────────────
// SCHOOL PARENT — Messagerie vocale DANS LES DEUX SENS (PARENT).
// GET  ?orgId → messages de l'école (ALL / classes de MES enfants / ELEVE)
//      + MES envois spontanés, avec réponses et état « écouté ou non ».
// POST multipart/form-data : {messageId, action:"listen"} |
//      {messageId, action:"reply", audio, durationSec} |
//      {action:"send", orgId, audio, durationSec, title?, eleveId?} → envoi
//      spontané parent → direction (la direction reçoit, écoute, répond).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { requireMembre } from "@/core/org";
import { AUDIO_MAX_SEC, saveAudio } from "@/core/school";
import { requireModule, organisationOrgKey } from "@/core/modules";

/** Enfants de l'utilisateur dans une école (via Tuteur.userId). */
async function mesEnfants(orgId: string, userId: string) {
  const liens = await db.tuteur.findMany({
    where: { userId, eleve: { organisationId: orgId } },
    include: { eleve: { select: { id: true, classeId: true } } },
  });
  return liens.map((l) => l.eleve);
}

/** Le message est-il visible pour ce parent ? (ALL / UNITE de ses enfants / ELEVE) */
async function messageVisiblePour(orgId: string, userId: string, messageId: string) {
  const message = await db.messagesVocaux.findUnique({ where: { id: messageId } });
  if (!message || message.organisationId !== orgId) return null;
  if (message.broadcast === "ALL") return message;
  const enfants = await mesEnfants(orgId, userId);
  if (message.broadcast === "UNITE") {
    const classeIds = new Set(enfants.map((e) => e.classeId));
    if (message.targetId && classeIds.has(message.targetId)) return message;
  }
  if (message.broadcast === "ELEVE") {
    const eleveIds = new Set(enfants.map((e) => e.id));
    if (message.targetId && eleveIds.has(message.targetId)) return message;
  }
  return null;
}

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "boite_vocale");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["PARENT"], user.role);
  if (err) return err;

  const enfants = await mesEnfants(orgId, user.id);
  const classeIds = [...new Set(enfants.map((e) => e.classeId))];
  const eleveIds = [...new Set(enfants.map((e) => e.id))];

  const messages = await db.messagesVocaux.findMany({
    where: {
      organisationId: orgId,
      OR: [
        { broadcast: "ALL", senderRole: "SCHOOL" },
        { broadcast: "UNITE", targetId: { in: classeIds } },
        { broadcast: "ELEVE", targetId: { in: eleveIds } },
        { senderUserId: user.id, senderRole: "PARENT" },
      ],
    },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: {
      sender: { select: { name: true } },
      reponses: {
        include: { sender: { select: { id: true, name: true } } },
        orderBy: { createdAt: "asc" },
      },
    },
  });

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
        senderName: m.sender.name,
        senderRole: m.senderRole,
        isMine: m.senderUserId === user.id && m.senderRole === "PARENT",
        listenedByMe: listenedBy.includes(user.id),
        // Accusé de réception de MES envois : la direction a lu/écouté →
        // « Vu par la direction » (sinon « Envoyé »).
        vuParDirection:
          m.senderUserId === user.id && m.senderRole === "PARENT"
            ? listenedBy.some((id) => id !== user.id)
            : undefined,
        createdAt: m.createdAt.toISOString(),
        reponses: m.reponses.map((r) => ({
          id: r.id,
          senderName: r.sender.name,
          isMine: r.senderUserId === user.id,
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

  // accepte JSON (listen) ou multipart (listen / reply / send avec audio)
  const contentType = request.headers.get("content-type") ?? "";
  let messageId: string | null = null;
  let action: string | null = null;
  let orgId: string | null = null;
  let form: FormData | null = null;

  if (contentType.includes("multipart/form-data")) {
    try {
      form = await request.formData();
    } catch {
      return jsonError("Requête multipart invalide", 400);
    }
    orgId = (form.get("orgId") as string | null) ?? null;
    messageId = (form.get("messageId") as string | null) ?? null;
    action = (form.get("action") as string | null) ?? null;
  } else {
    const body = await request.json().catch(() => null);
    orgId = typeof body?.orgId === "string" ? body.orgId : null;
    messageId = typeof body?.messageId === "string" ? body.messageId : null;
    action = typeof body?.action === "string" ? body.action : null;
  }

  if (!orgId || !action) return jsonError("orgId et action requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["PARENT"], user.role);
  if (err) return err;
  const moduleError = await requireModule(organisationOrgKey(orgId), "boite_vocale");
  if (moduleError) return moduleError;

  // ── Envoi SPONTANÉ parent → direction (sans message d'origine à répondre) ──
  if (action === "send") {
    if (!form) return jsonError("Envoi vocal : requête multipart/form-data attendue (audio + durationSec)", 400);
    const audio = form.get("audio");
    if (!(audio instanceof Blob) || audio.size === 0) return jsonError("Fichier audio requis", 400);
    if (audio.size > 3 * 1024 * 1024) return jsonError("Audio trop volumineux (3 Mo maximum)", 400);
    const durationSec = Math.trunc(Number(form.get("durationSec") ?? 0));
    if (!Number.isFinite(durationSec) || durationSec < 1 || durationSec > AUDIO_MAX_SEC) {
      return jsonError(`Durée invalide (1 à ${AUDIO_MAX_SEC} secondes)`, 400);
    }
    const title = (form.get("title") as string | null)?.trim() || null;
    const eleveId = (form.get("eleveId") as string | null) ?? null;

    // Le vocal parent est adressé à l'enfant (et lu par la direction).
    const enfants = await mesEnfants(orgId, user.id);
    if (enfants.length === 0) return jsonError("Aucun enfant rattaché à votre compte", 403);
    const cible = eleveId ? enfants.find((e) => e.id === eleveId) : enfants[0];
    if (!cible) return jsonError("Élève invalide", 400);

    const saved = await saveAudio(audio);
    if (!saved) return jsonError("Audio invalide ou trop volumineux (3 Mo maximum)", 400);

    const message = await db.messagesVocaux.create({
      data: {
        organisationId: orgId,
        senderUserId: user.id,
        senderRole: "PARENT",
        title: title ?? "Message vocal d'un parent",
        durationSec,
        fileUrl: saved.fileUrl,
        broadcast: "ELEVE",
        targetId: cible.id,
      },
    });

    // Notification direction : nouveau vocal à écouter.
    const directeurs = await db.membreOrganisation.findMany({
      where: { organisationId: orgId, status: "ACTIVE", role: "DIRECTEUR" },
      select: { userId: true },
    });
    if (directeurs.length > 0) {
      await notifyUsers({
        userIds: directeurs.map((d) => d.userId),
        title: "Nouveau message vocal d'un parent",
        body: `${user.name} vous a envoyé un vocal de ${durationSec} s${title ? ` — « ${title} »` : ""}. Écoutez-le dans Messagerie et répondez directement.`,
        type: "ANNOUNCEMENT",
        push: true,
      }).catch(() => undefined);
    }
    return jsonOk({ message: { id: message.id, fileUrl: saved.fileUrl } }, 201);
  }

  if (!messageId) return jsonError("messageId requis", 400);

  const message = await messageVisiblePour(orgId, user.id, messageId);
  if (!message) return jsonError("Message introuvable ou non visible pour vous", 404);

  if (action === "listen") {
    let listenedBy: string[] = [];
    try {
      const parsed = JSON.parse(message.listenedBy || "[]") as unknown;
      if (Array.isArray(parsed)) listenedBy = parsed.filter((v): v is string => typeof v === "string");
    } catch {
      listenedBy = [];
    }
    if (!listenedBy.includes(user.id)) listenedBy.push(user.id);
    await db.messagesVocaux.update({ where: { id: message.id }, data: { listenedBy: JSON.stringify(listenedBy) } });
    return jsonOk({ listened: true, listenedCount: listenedBy.length });
  }

  if (action === "reply") {
    if (!form) return jsonError("Réponse audio : requête multipart/form-data attendue (audio + durationSec)", 400);
    const audio = form.get("audio");
    if (!(audio instanceof Blob) || audio.size === 0) return jsonError("Fichier audio requis", 400);
    if (audio.size > 3 * 1024 * 1024) return jsonError("Audio trop volumineux (3 Mo maximum)", 400);
    const durationSec = Math.trunc(Number(form.get("durationSec") ?? 0));
    if (!Number.isFinite(durationSec) || durationSec < 1 || durationSec > AUDIO_MAX_SEC) {
      return jsonError(`Durée invalide (1 à ${AUDIO_MAX_SEC} secondes)`, 400);
    }
    const saved = await saveAudio(audio);
    if (!saved) return jsonError("Audio invalide ou trop volumineux (3 Mo maximum)", 400);

    const reponse = await db.reponsesVocales.create({
      data: {
        messageId: message.id,
        senderUserId: user.id,
        durationSec,
        fileUrl: saved.fileUrl,
      },
    });

    // Le directeur est averti qu'une réponse vocale est arrivée.
    try {
      await notifyUsers({
        userIds: [message.senderUserId],
        title: "Nouvelle réponse vocale d'un parent",
        body: `${user.name} a répondu à « ${message.title ?? "votre message vocal"} » (${durationSec} s).`,
        type: "ANNOUNCEMENT",
      });
    } catch (e) {
      console.error("[parent-vocal] notification directeur échouée:", e);
    }

    return jsonOk({ reponse: { id: reponse.id, fileUrl: reponse.fileUrl } }, 201);
  }

  return jsonError("action invalide : listen, reply ou send", 400);
}
