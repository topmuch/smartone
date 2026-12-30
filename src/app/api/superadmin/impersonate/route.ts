// ─────────────────────────────────────────────────────────────
// SUPERADMIN — IMPERSONATION : entrer dans l'espace d'un client
// (syndic / directeur / patron) pour dépanner, sans son mot de passe.
// POST { organisationId }            → ouvre la session du responsable
// POST { action: "stop" }            → restaure la session superadmin
// GET  → état courant (bandeau flottant)
// La session admin est conservée dans un cookie dédié (1 jour max) et
// le client est notifié à chaque accès (transparence).
// ─────────────────────────────────────────────────────────────
import { cookies } from "next/headers";
import { db } from "@/lib/db";
import { jsonError, jsonOk } from "@/lib/api";
import { notifyUsers } from "@/lib/notify";
import { OWNER_ROLES, type OrgType } from "@/core/org";
import {
  destroySession,
  getImpersonatorToken,
  getSessionUser,
  startImpersonation,
  stopImpersonation,
} from "@/lib/auth";

/** Accueil produit du responsable selon le type d'organisation. */
function homeForOrg(type: string): string {
  if (type === "SCHOOL") return "/school";
  if (type === "BUSINESS") return "/business";
  return "/manager";
}

export async function GET() {
  const impersonatorToken = await getImpersonatorToken();
  if (!impersonatorToken) return jsonOk({ active: false });
  const adminSession = await db.session.findUnique({
    where: { token: impersonatorToken },
    include: { user: { select: { name: true, role: true } } },
  });
  if (!adminSession || adminSession.user.role !== "SUPERADMIN") return jsonOk({ active: false });
  // Qui est connecté actuellement (l'utilisateur impersonné) ?
  const current = await getSessionUser();
  return jsonOk({
    active: true,
    adminName: adminSession.user.name,
    target: current ? { id: current.id, name: current.name, role: current.role } : null,
  });
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);

  // ── Sortie d'impersonation ──
  if (body?.action === "stop") {
    const impersonatorToken = await getImpersonatorToken();
    if (!impersonatorToken) return jsonError("Aucune impersonation en cours", 400);
    const adminSession = await db.session.findUnique({
      where: { token: impersonatorToken },
      include: { user: { select: { role: true } } },
    });
    if (!adminSession || adminSession.user.role !== "SUPERADMIN") {
      await destroySession();
      return jsonError("Session administrateur introuvable — reconnexion requise", 401);
    }
    await stopImpersonation();
    return jsonOk({ stopped: true });
  }

  // ── Entrée en impersonation ──
  const admin = await getSessionUser();
  if (!admin || admin.role !== "SUPERADMIN") return jsonError("Accès réservé au superadmin", 403);
  // Cookie impersonateur obsolète (session admin disparue) : on l'efface d'abord.
  const staleToken = await getImpersonatorToken();
  if (staleToken) {
    const staleSession = await db.session.findUnique({
      where: { token: staleToken },
      include: { user: { select: { role: true } } },
    });
    if (!staleSession || staleSession.user.role !== "SUPERADMIN") {
      await stopImpersonation();
      return jsonError("Impersonation obsolète nettoyée — recommencez l'action", 409);
    }
    return jsonError("Une impersonation est déjà en cours — quittez-la d'abord", 400);
  }
  const organisationId = typeof body?.organisationId === "string" ? body.organisationId : "";
  if (!organisationId) return jsonError("organisationId requis", 400);
  const org = await db.organisation.findUnique({ where: { id: organisationId } });
  if (!org) return jsonError("Organisation introuvable", 404);

  // Cité : le « responsable » est le syndic (rôle global MANAGER, résidence liée).
  let targetUser = null;
  if (org.type === "CITE") {
    targetUser = await db.user.findFirst({
      where: { role: "MANAGER", residenceId: organisationId, blocked: false },
      orderBy: { createdAt: "asc" },
    });
  } else {
    const roles = OWNER_ROLES[org.type as OrgType] ?? ["PATRON"];
    const resp = await db.membreOrganisation.findFirst({
      where: { organisationId: org.id, status: "ACTIVE", role: { in: roles } },
      include: { user: true },
      orderBy: { createdAt: "asc" },
    });
    targetUser = resp?.user && !resp.user.blocked ? resp.user : null;
  }
  if (!targetUser) return jsonError("Aucun responsable actif trouvé pour cette organisation", 404);

  // Le cookie impersonateur n'existe pas encore : on garde la session courante.
  const store = await cookies();
  const adminToken = (await getImpersonatorToken()) ?? store.get("smartone_session")?.value ?? null;
  if (!adminToken) return jsonError("Session administrateur introuvable", 401);

  await startImpersonation(adminToken, targetUser.id);
  await notifyUsers({
    userIds: [targetUser.id],
    title: "Accès support SmartOne",
    body: `Un administrateur SmartOne a consulté votre espace « ${org.name} » pour vous dépanner (le ${new Date().toLocaleString("fr-FR")}).`,
    type: "INFO",
  });

  return jsonOk({
    started: true,
    target: { id: targetUser.id, name: targetUser.name, role: targetUser.role },
    redirect: homeForOrg(org.type),
  });
}
