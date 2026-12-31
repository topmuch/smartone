// ─────────────────────────────────────────────────────────────
// PUBLIC (carte scannée) — « Signaler un problème » : 1 clic, sans appeler.
// POST multipart ou JSON : { code, message?, audio?, lat?, lng? }
// → alerte envoyée à l'école ET aux parents (compte + WhatsApp), position si
//   partagée volontairement, journalisation scellée (PROBLEME).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { journaliserEvenementCarte } from "@/core/cameleon";
import { saveAudio } from "@/core/school";

export async function POST(request: Request) {
  let code: string | null = null;
  let message: string | null = null;
  let lat: number | null = null;
  let lng: number | null = null;
  let audioBlob: Blob | null = null;

  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData().catch(() => null);
    if (!form) return jsonError("Requête invalide", 400);
    code = (form.get("code") as string | null) ?? null;
    message = (form.get("message") as string | null) ?? null;
    const l = form.get("lat");
    const g = form.get("lng");
    lat = l ? Number(l) : null;
    lng = g ? Number(g) : null;
    const a = form.get("audio");
    if (a instanceof Blob && a.size > 0 && a.size <= 3 * 1024 * 1024) audioBlob = a;
  } else {
    const body = await request.json().catch(() => null);
    code = body?.code ?? null;
    message = body?.message ?? null;
    lat = body?.lat ? Number(body.lat) : null;
    lng = body?.lng ? Number(body.lng) : null;
  }

  if (!code) return jsonError("code requis", 400);
  const clean = code.trim().toUpperCase();
  if (!/^ELV-[A-Z0-9]{4,10}$/.test(clean)) return jsonError("code invalide", 400);
  const eleve = await db.eleve.findUnique({
    where: { carteCode: clean },
    select: { id: true, firstName: true, lastName: true, classe: { select: { name: true } }, organisationId: true, organisation: { select: { name: true } } },
  });
  if (!eleve) return jsonError("Carte introuvable", 404);

  const audioUrl = audioBlob ? (await saveAudio(audioBlob))?.fileUrl ?? null : null;
  const heure = new Intl.DateTimeFormat("fr-FR", { timeZone: "Africa/Dakar", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
  const posLabel = lat !== null && lng !== null ? ` Position partagée : https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}.` : "";

  await journaliserEvenementCarte({
    organisationId: eleve.organisationId,
    eleveId: eleve.id,
    personName: `${eleve.firstName} ${eleve.lastName}`,
    direction: "PROBLEME",
    method: "QR_PUBLIC",
  });

  const titre = `Signalement — carte de ${eleve.firstName} scannée à ${heure}`;
  const corps = `${eleve.organisation.name} — quelqu'un a scanné la carte de ${eleve.firstName} ${eleve.lastName} (${eleve.classe.name}) et a signalé un problème.${message ? ` Message : « ${message} ».` : ""}${audioUrl ? " Un message vocal a été joint (écoutez-le dans Déclarations)." : ""}${posLabel}`;

  const directeurs = await db.membreOrganisation.findMany({
    where: { organisationId: eleve.organisationId, status: "ACTIVE", role: "DIRECTEUR" },
    select: { userId: true },
  });
  const tuteurs = await db.tuteur.findMany({ where: { eleveId: eleve.id, userId: { not: null } }, select: { userId: true } });
  const userIds = [...new Set([...directeurs.map((d) => d.userId), ...tuteurs.map((t) => t.userId as string)])];
  if (userIds.length > 0) {
    await notifyUsers({ userIds, title: titre, body: corps, type: "ALERT", push: true }).catch(() => undefined);
  }

  return jsonOk({ ok: true, message: "Signalement envoyé à l'école et aux parents. Merci de rester avec l'enfant si possible." });
}
