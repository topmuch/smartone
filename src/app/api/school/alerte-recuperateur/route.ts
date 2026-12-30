// ─────────────────────────────────────────────────────────────
// SCHOOL — ALERTE « RÉCUPÉRATEUR NON AUTORISÉ » (règle 18 — bouton rouge).
// Le vigile déclenche cette alerte quand la personne présente devant lui pour
// récupérer un élève n'est PAS dans la liste des personnes autorisées.
//   • la sortie n'est PAS validée (aucun scan EXIT accepté)
//   • l'événement est journalisé REFUSED dans le journal infalsifiable
//   • le directeur ET les parents (comptes PWA) sont notifiés immédiatement
//   • les tuteurs sans compte reçoivent le message par WhatsApp (fallback SMS)
// POST { orgId?, eleveId, nomDeclare?, note? }
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { requireMembre } from "@/core/org";
import { appendScan } from "@/core/scan-journal";
import { dakarDateStr, formatHHhMM, notifyTuteursWhatsApp } from "@/core/school";

export async function POST(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;

  const body = await request.json().catch(() => null);
  let orgId = typeof body?.orgId === "string" ? body.orgId : null;
  const eleveId = typeof body?.eleveId === "string" ? body.eleveId : "";
  const nomDeclare = typeof body?.nomDeclare === "string" ? body.nomDeclare.trim().slice(0, 80) : "";
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 200) : "";
  if (!eleveId) return jsonError("eleveId requis", 400);

  if (!orgId) {
    const memberships = await db.membreOrganisation.findMany({
      where: { userId: user.id, status: "ACTIVE", role: { in: ["GARDIEN", "DIRECTEUR"] } },
      include: { organisation: { select: { type: true } } },
    });
    const schools = memberships.filter((m) => m.organisation.type === "SCHOOL");
    if (schools.length === 1) orgId = schools[0]?.organisationId ?? null;
    else return jsonError("Précisez l'organisation (orgId)", 400);
  }
  if (!orgId) return jsonError("orgId requis", 400);
  const { error: err } = await requireMembre(orgId, user.id, ["GARDIEN", "DIRECTEUR"], user.role);
  if (err) return err;

  const eleve = await db.eleve.findFirst({
    where: { id: eleveId, organisationId: orgId },
    include: { classe: { select: { name: true } } },
  });
  if (!eleve) return jsonError("Élève introuvable dans cette école", 404);

  const now = new Date();
  const heure = formatHHhMM(now);
  const nomEleve = `${eleve.firstName} ${eleve.lastName}`;
  const qui = nomDeclare || "une personne inconnue";

  // Journal infalsifiable : REFUSED, la sortie n'est pas validée.
  await appendScan({
    organisationId: orgId,
    uniteId: eleve.classeId,
    direction: "EXIT",
    sujetType: "ELEVE",
    sujetId: eleve.id,
    personName: nomEleve,
    scannerUserId: user.id,
    scannerName: user.name,
    method: "MANUEL",
    result: "REFUSED",
    reason: "Récupération par une personne non autorisée",
    deviceMeta: JSON.stringify({ recupType: "NON_AUTORISE", nomDeclare: qui, note: note || undefined, alerte: true }),
  });

  const titre = `Alerte : tentative de récupération non autorisée — ${nomEleve}`;
  const corpsDetail = note ? ` Précision du vigile : ${note}.` : "";
  const corpsDirecteurs = `${nomEleve} (${eleve.classe.name}) — à ${heure}, ${user.name} a signalé une tentative de récupération par ${qui}. La sortie a été bloquée.${corpsDetail}`;
  const corpsParents = `${nomEleve} (${eleve.classe.name}) — à ${heure}, l'école a bloqué une tentative de récupération par ${qui}.${corpsDetail} Contactez l'école si vous êtes à l'origine de cette demande.`;

  // Directeurs de l'école.
  const directeurs = await db.membreOrganisation.findMany({
    where: { organisationId: orgId, status: "ACTIVE", role: "DIRECTEUR" },
    select: { userId: true },
  });
  if (directeurs.length > 0) {
    await notifyUsers({
      userIds: directeurs.map((d) => d.userId),
      title: titre,
      body: corpsDirecteurs,
      type: "SECURITY",
      push: true,
    }).catch(() => undefined);
  }
  // Parents avec compte PWA.
  const tuteurs = await db.tuteur.findMany({
    where: { eleveId: eleve.id },
    select: { id: true, userId: true },
  });
  const accountIds = tuteurs.map((t) => t.userId).filter((v): v is string => Boolean(v));
  if (accountIds.length > 0) {
    await notifyUsers({
      userIds: accountIds,
      title: titre,
      body: corpsParents,
      type: "SECURITY",
      push: true,
    }).catch(() => undefined);
  }
  // Tuteurs sans compte : WhatsApp (fallback SMS), best-effort.
  const sansCompte = tuteurs.filter((t) => !t.userId).map((t) => t.id);
  if (sansCompte.length > 0) {
    await notifyTuteursWhatsApp(eleve.id, `⚠️ ${titre} (${heure}). ${corpsParents}`, { onlyIds: sansCompte }).catch(
      () => undefined
    );
  }

  return jsonOk({
    status: "REFUSED",
    reason: "Récupérateur non autorisé — sortie bloquée, directeur et parents alertés",
    heure,
  });
}
