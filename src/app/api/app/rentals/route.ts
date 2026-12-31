import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { qrDataUrl, invitationQrPayload } from "@/lib/qr";
import { runSweep } from "@/lib/sweep";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/rentals — mes séjours locatifs (propriétaire) avec QR d'accès temporaire. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "locations");
  if (moduleError) return moduleError;

  // Planificateur : passage EN_COURS / TERMINE + révocation des QR expirés
  await runSweep().catch(() => undefined);

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  if (logementIds.length === 0) return jsonError("Aucun logement rattaché.", 403);

  const sejours = await db.sejour.findMany({
    where: { logementId: { in: logementIds } },
    include: { logement: { select: { name: true } }, invitation: true, etatsDesLieux: true },
    orderBy: { createdAt: "desc" },
  });

  const qrUrls: Record<string, string> = {};
  for (const s of sejours) {
    if (s.invitation && ["A_VENIR", "EN_COURS"].includes(s.statut)) {
      qrUrls[s.id] = await qrDataUrl(invitationQrPayload(s.invitation.qrCode), 320);
    }
  }

  return jsonOk({
    sejours: sejours.map((s) => ({
      id: s.id,
      logementName: s.logement.name,
      locataireName: s.locataireName,
      locatairePhone: s.locatairePhone,
      startDate: s.startDate,
      endDate: s.endDate,
      persons: s.persons,
      wifiCode: s.wifiCode,
      caution: s.caution,
      cautionStatut: s.cautionStatut,
      statut: s.statut,
      invitationStatus: s.invitation?.status ?? null,
      qrUrl: qrUrls[s.id] ?? null,
      etatsDesLieux: s.etatsDesLieux.map((e) => ({
        id: e.id,
        type: e.type,
        photos: JSON.parse(e.photos) as string[],
        note: e.note,
        createdAt: e.createdAt.toISOString(),
      })),
      createdAt: s.createdAt.toISOString(),
    })),
  });
}

/**
 * POST /api/app/rentals — créer un séjour : le locataire reçoit un QR d'accès
 * temporaire complet (entrée + maison + piscine) qui expire automatiquement à la fin.
 * Body : { locataireName, locatairePhone?, startDate, endDate, persons?, wifiCode?, caution? }
 */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "locations");
  if (moduleError) return moduleError;

  let body: {
    locataireName?: string;
    locatairePhone?: string;
    startDate?: string;
    endDate?: string;
    persons?: number;
    wifiCode?: string;
    caution?: number;
    logementId?: string;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }

  const locataireName = body.locataireName?.trim();
  if (!locataireName || locataireName.length < 2) return jsonError("Nom du locataire requis.");
  if (!body.startDate || !/^\d{4}-\d{2}-\d{2}$/.test(body.startDate)) return jsonError("Date de début invalide.");
  if (!body.endDate || !/^\d{4}-\d{2}-\d{2}$/.test(body.endDate)) return jsonError("Date de fin invalide.");
  if (body.endDate <= body.startDate) return jsonError("La fin du séjour doit être après le début.");

  const memberships = await resolveResidentMemberships(user.id);
  const membership =
    (body.logementId && memberships.find((m) => m.logementId === body.logementId)) ||
    memberships.find((m) => m.isPrimary) ||
    memberships[0];
  if (!membership) return jsonError("Aucun logement rattaché.", 403);

  const persons = Math.min(20, Math.max(1, Number(body.persons ?? 2)));
  const caution = Math.max(0, Math.round(Number(body.caution ?? 0)));

  // QR d'accès temporaire : Invitation longue durée réutilisée par le flux de scan guérite existant
  const qrCode = `INV-${Date.now().toString(36).toUpperCase()}${Math.floor(Math.random() * 1296).toString(36).toUpperCase().padStart(2, "0")}`;
  const startAt = new Date(`${body.startDate}T12:00:00.000Z`);
  const endAt = new Date(`${body.endDate}T12:00:00.000Z`);

  const invitation = await db.invitation.create({
    data: {
      logementId: membership.logementId,
      guestName: `${locataireName} (locataire)`,
      qrCode,
      type: "GUEST",
      startAt,
      endAt,
      maxUses: 9999,
      note: "Séjour locataire — accès complet (entrée, villa, piscine) jusqu'à la fin du séjour",
    },
  });

  const sejour = await db.sejour.create({
    data: {
      residenceId: membership.logement.residenceId,
      logementId: membership.logementId,
      ownerUserId: user.id,
      locataireName,
      locatairePhone: body.locatairePhone?.trim() || null,
      startDate: body.startDate,
      endDate: body.endDate,
      persons,
      wifiCode: body.wifiCode?.trim() || null,
      caution,
      statut: body.startDate <= new Date().toISOString().slice(0, 10) ? "EN_COURS" : "A_VENIR",
      invitationId: invitation.id,
    },
  });

  return jsonOk({ ok: true, id: sejour.id, invitationQr: invitation.qrCode }, 201);
}

/** PATCH /api/app/rentals — actions séjour :
 *  - { id, action: "etat-lieux", type: "ENTREE"|"SORTIE", photos: string[], note? }
 *  - { id, action: "caution", statut: "RESTITUEE"|"DETTENUE" }
 *  - { id, action: "menage" }  → demande de ménage de sortie via la conciergerie Premium
 *  - { id, action: "cancel" }
 */
export async function PATCH(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "locations");
  if (moduleError) return moduleError;

  let body: {
    id?: string;
    action?: string;
    type?: string;
    photos?: string[];
    note?: string;
    statut?: string;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  if (!body.id || !body.action) return jsonError("Séjour et action requis.");

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);

  const sejour = await db.sejour.findUnique({ where: { id: body.id }, include: { logement: true, etatsDesLieux: true } });
  if (!sejour || !logementIds.includes(sejour.logementId)) return jsonError("Séjour introuvable.", 404);

  if (body.action === "etat-lieux") {
    const type = body.type === "SORTIE" ? "SORTIE" : "ENTREE";
    const photos = (body.photos ?? []).filter((p) => typeof p === "string" && p.startsWith("data:image/")).slice(0, 6);
    if (photos.length === 0) return jsonError("Ajoutez au moins une photo de l'état des lieux.");
    await db.etatDesLieux.create({
      data: {
        sejourId: sejour.id,
        type,
        photos: JSON.stringify(photos),
        note: body.note?.trim() || null,
        createdBy: user.id,
      },
    });
    return jsonOk({ ok: true, etatLieux: type });
  }

  if (body.action === "caution") {
    const statut = body.statut === "DETTENUE" ? "DETTENUE" : body.statut === "RESTITUEE" ? "RESTITUEE" : null;
    if (!statut) return jsonError("Statut de caution invalide (RESTITUEE ou DETTENUE).");
    if (sejour.statut !== "TERMINE") return jsonError("La caution se règle à la fin du séjour.", 400);
    await db.sejour.update({ where: { id: sejour.id }, data: { cautionStatut: statut } });
    return jsonOk({ ok: true, cautionStatut: statut });
  }

  if (body.action === "menage") {
    if (sejour.statut !== "TERMINE") return jsonError("Le ménage de sortie se réserve après la fin du séjour.", 400);
    const demande = await db.conciergerieDemande.create({
      data: {
        residenceId: sejour.residenceId,
        logementId: sejour.logementId,
        authorId: user.id,
        category: "AUTRE",
        description: `Ménage de sortie pour le séjour de ${sejour.locataireName} (${sejour.startDate} → ${sejour.endDate}) dans ${sejour.logement.name}. ${sejour.persons} personne(s), état des lieux ${sejour.etatsDesLieux.some((e) => e.type === "SORTIE") ? "sortie réalisé" : "sortie à réaliser"}.`,
      },
    });
    return jsonOk({ ok: true, demandeId: demande.id, message: "Demande de ménage envoyée à la conciergerie Premium — vous recevrez un devis." }, 201);
  }

  if (body.action === "cancel") {
    if (sejour.statut === "TERMINE") return jsonError("Ce séjour est déjà terminé.", 400);
    await db.sejour.update({ where: { id: sejour.id }, data: { statut: "ANNULE" } });
    if (sejour.invitationId) {
      await db.invitation.update({ where: { id: sejour.invitationId }, data: { status: "REVOKED" } }).catch(() => undefined);
    }
    return jsonOk({ ok: true, statut: "ANNULE" });
  }

  return jsonError("Action inconnue. Actions valides : etat-lieux, caution, menage, cancel.");
}
