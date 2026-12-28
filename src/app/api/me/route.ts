import { getAuthorizedUser } from "@/lib/auth";
import { jsonError, jsonOk } from "@/lib/api";
import { db } from "@/lib/db";

/** Utilisateur courant + rattachements (pour l'onboarding et l'app résident). */
export async function GET() {
  const user = await getAuthorizedUser([]);
  if (!user) return jsonError("Non authentifié", 401);
  const full = await db.user.findUnique({
    where: { id: user.id },
    include: {
      memberships: {
        include: {
          logement: {
            include: {
              residence: {
                select: { id: true, name: true, neighborhood: true, joinCode: true },
              },
            },
          },
        },
      },
      residence: { select: { id: true, name: true, neighborhood: true } },
    },
  });
  if (!full) return jsonError("Utilisateur introuvable", 404);
  return jsonOk({
    id: full.id,
    phone: full.phone,
    name: full.name,
    photo: full.photo,
    role: full.role,
    isVerified: full.isVerified,
    residence: full.residence,
    memberships: full.memberships,
  });
}
