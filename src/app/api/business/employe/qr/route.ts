// ─────────────────────────────────────────────────────────────
// Smart Business — PWA employé : QR rotatif du moment (TOTP 30 s)
// GET ?orgId — { qr, secondsRemaining, selfieRefUrl, profil, affectations, historique }
// Le secret TOTP ne quitte jamais le serveur : l'app redemande le QR
// affiché toutes les 10 s (le code change toutes les 30 s).
// ─────────────────────────────────────────────────────────────
import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { requireModule, organisationOrgKey } from "@/core/modules";
import { requireMembre } from "@/core/org";
import { buildRotatifQr, totpSecondsRemaining } from "@/core/totp";
import { jourIso, jourSemaineIso, parseDeviceMeta } from "@/core/business";

export async function GET(request: Request) {
  const { user, error } = await requireApiUser([]);
  if (error) return error;
  const orgId = new URL(request.url).searchParams.get("orgId");
  if (!orgId) return jsonError("orgId requis", 400);
  const moduleError = await requireModule(organisationOrgKey(orgId), "pointage");
  if (moduleError) return moduleError;
  const { error: err } = await requireMembre(orgId, user.id, ["EMPLOYE"], user.role);
  if (err) return err;

  const employe = await db.employe.findUnique({
    where: { organisationId_userId: { organisationId: orgId, userId: user.id } },
    include: {
      affectations: { include: { unite: { select: { id: true, name: true, active: true } } } },
    },
  });
  if (!employe) return jsonError("Profil employé introuvable pour cette organisation", 404);
  if (!employe.active) return jsonError("Votre profil employé est désactivé — contactez le patron", 403);

  const historique = await db.scans.findMany({
    where: {
      organisationId: orgId,
      sujetType: "EMPLOYE",
      sujetId: employe.id,
      result: "ACCEPTED",
      direction: { in: ["ENTRY", "EXIT"] },
      serverTime: { gte: new Date(Date.now() - 7 * 86_400_000) },
    },
    orderBy: { serverTime: "desc" },
    take: 40,
    include: { unite: { select: { name: true } } },
  });

  const jour = jourIso();
  const attenduAujourdhui = employe.affectations.some((a) =>
    a.days.split(",").map((s) => s.trim()).includes(String(jourSemaineIso()))
  );

  return jsonOk({
    qr: buildRotatifQr(employe.id, employe.totpSecret),
    secondsRemaining: totpSecondsRemaining(),
    selfieRefUrl: employe.selfieRefUrl,
    profil: { nom: user.name, poste: employe.poste, active: employe.active },
    affectations: employe.affectations
      .filter((a) => a.unite.active)
      .map((a) => ({ uniteId: a.uniteId, uniteName: a.unite.name, days: a.days, startHour: a.startHour, endHour: a.endHour })),
    attenduAujourdhui,
    jour,
    historique: historique.map((s) => ({
      id: s.id,
      direction: s.direction,
      uniteName: s.unite?.name ?? null,
      serverTime: s.serverTime.toISOString(),
      retardMinutes: s.direction === "ENTRY" ? (parseDeviceMeta(s.deviceMeta).retardMinutes ?? 0) : null,
    })),
  });
}
