// ─────────────────────────────────────────────────────────────
// REGISTRE DES VISITEURS SANS QR — côté PROPRIÉTAIRE (Smart Cité).
// GET /api/app/visiteurs → demandes en attente sur les logements du résident.
// La validation instantanée se fait depuis la PWA (Autoriser / Refuser).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";

function dto(v: {
  id: string;
  logementId: string;
  name: string;
  phone: string | null;
  type: string;
  motif: string | null;
  status: string;
  guardName: string | null;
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
    createdAt: v.createdAt.toISOString(),
  };
}

/** GET /api/app/visiteurs — demandes en attente pour mes logements. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  if (logementIds.length === 0) return jsonOk({ demandes: [] as ReturnType<typeof dto>[] });

  const demandes = await db.visiteurSansQr.findMany({
    where: { logementId: { in: logementIds }, status: { in: ["PENDING", "APPROVED", "REFUSED"] } },
    include: { logement: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });
  return jsonOk({ demandes: demandes.map(dto) });
}
