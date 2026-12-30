// Historique de scans d'un utilisateur (superadmin, litiges) — scans où la
// personne est le sujet (tous les produits) + scans qu'elle a effectués elle-même.
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";

export async function GET(request: Request) {
  const { error } = await requireApiUser(["SUPERADMIN"]);
  if (error) return error;
  const userId = new URL(request.url).searchParams.get("userId");
  if (!userId) return jsonError("userId requis", 400);
  const user = await db.user.findUnique({ where: { id: userId }, select: { id: true, phone: true, name: true } });
  if (!user) return jsonError("Utilisateur introuvable", 404);

  const scans = await db.scans.findMany({
    where: { OR: [{ sujetId: user.id }, { sujetId: user.phone }, { scannerUserId: user.id }] },
    orderBy: { serverTime: "desc" },
    take: 30,
    include: { organisation: { select: { name: true } } },
  });

  return jsonOk({
    scans: scans.map((s) => ({
      id: s.id,
      personName: s.personName,
      org: s.organisation?.name ?? null,
      direction: s.direction,
      result: s.result,
      reason: s.reason,
      serverTime: s.serverTime.toISOString(),
    })),
  });
}
