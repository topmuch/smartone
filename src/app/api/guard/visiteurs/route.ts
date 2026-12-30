// ─────────────────────────────────────────────────────────────
// REGISTRE DES VISITEURS SANS SMARTPHONE (Smart Cité).
// Le gardien enregistre le passage d'un visiteur qui n'a pas de QR :
//   POST  → enregistre la demande + notification de validation INSTANTANÉE
//           au propriétaire du logement (notification in-app + Web Push).
//   GET   → liste des demandes de la résidence (statut en temps réel :
//           PENDING / APPROVED / REFUSED / ENTERED).
// La décision du propriétaire et l'entrée réelle apparaissent ici en direct.
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { notifyUsers, primaryUserIdsOfLogement } from "@/lib/notify";
import { INVITATION_TYPES } from "@/lib/constants";

const TYPE_VALUES: string[] = Object.values(INVITATION_TYPES);

function dto(v: {
  id: string;
  logementId: string;
  name: string;
  phone: string | null;
  type: string;
  motif: string | null;
  status: string;
  guardName: string | null;
  validatedByName: string | null;
  validatedAt: Date | null;
  enteredAt: Date | null;
  createdAt: Date;
  logement: { name: string };
}) {
  return {
    id: v.id,
    logementId: v.logementId,
    logementName: v.logement.name,
    name: v.name,
    phone: v.phone,
    type: v.type,
    motif: v.motif,
    status: v.status,
    guardName: v.guardName,
    validatedByName: v.validatedByName,
    validatedAt: v.validatedAt?.toISOString() ?? null,
    enteredAt: v.enteredAt?.toISOString() ?? null,
    createdAt: v.createdAt.toISOString(),
  };
}

/** GET /api/guard/visiteurs — demandes récentes de la résidence (statut live). */
export async function GET() {
  const { user, error } = await requireApiUser(["GUARD"]);
  if (error) return error;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte gardien", 403);

  const demandes = await db.visiteurSansQr.findMany({
    where: { residenceId: user.residenceId },
    include: { logement: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 40,
  });
  return jsonOk({ demandes: demandes.map(dto) });
}

/** POST /api/guard/visiteurs — enregistre un visiteur sans QR + alerte propriétaire. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["GUARD"]);
  if (error) return error;
  if (!user.residenceId) return jsonError("Aucune résidence affectée à ce compte gardien", 403);

  const body = (await request.json().catch(() => null)) as {
    logementId?: string;
    name?: string;
    phone?: string;
    type?: string;
    motif?: string;
  } | null;

  const logementId = typeof body?.logementId === "string" ? body.logementId : "";
  const name = (body?.name ?? "").trim();
  const phone = (body?.phone ?? "").trim() || null;
  const type = TYPE_VALUES.includes(body?.type ?? "") ? (body?.type as string) : "GUEST";
  const motif = (body?.motif ?? "").trim() || null;

  if (!logementId) return jsonError("Choisissez le logement hôte du visiteur.");
  if (name.length < 2) return jsonError("Indiquez l'identité du visiteur (2 caractères minimum).");

  const logement = await db.logement.findFirst({
    where: { id: logementId, residenceId: user.residenceId },
    include: { residence: { select: { name: true } } },
  });
  if (!logement) return jsonError("Logement introuvable dans votre résidence.", 404);

  const demande = await db.visiteurSansQr.create({
    data: {
      residenceId: user.residenceId,
      logementId: logement.id,
      name,
      phone,
      type,
      motif,
      status: "PENDING",
      guardId: user.id,
      guardName: user.name,
    },
    include: { logement: { select: { name: true } } },
  });

  // Notification de validation instantanée au propriétaire (in-app + Web Push).
  const proprietaires = await primaryUserIdsOfLogement(logement.id);
  const typeLabel = type === "DELIVERY" ? "un livreur" : type === "ARTISAN" ? "un artisan" : "un visiteur";
  await notifyUsers({
    userIds: proprietaires,
    title: "Validation visiteur demandée",
    body: `${name} (${typeLabel}) se présente à la guérite de ${logement.name}. Ouvrez SmartOne pour autoriser ou refuser son entrée.`,
    type: "VISITEUR",
    push: true,
  });

  return jsonOk({
    demande: dto(demande),
    note: "Le propriétaire a été alerté instantanément — son autorisation apparaîtra ici.",
  });
}
