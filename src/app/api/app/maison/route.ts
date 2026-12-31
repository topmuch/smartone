import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { applyDeviceToggle, setModeAbsent } from "@/lib/maison";
import { presenceOfMembers } from "@/lib/scan";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/maison — état maison en direct : appareils, proposition Mode Absent, derniers événements. */
export async function GET(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "maison");
  if (moduleError) return moduleError;

  const url = new URL(request.url);
  const logementIdParam = url.searchParams.get("logementId");

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonError("Aucun logement rattaché.", 403);
  const membership =
    (logementIdParam && memberships.find((m) => m.logementId === logementIdParam)) ||
    memberships.find((m) => m.isPrimary) ||
    memberships[0];
  if (!membership) return jsonError("Aucun logement rattaché.", 403);
  const logement = membership.logement;

  const [devices, events, presence] = await Promise.all([
    db.maisonDevice.findMany({ where: { logementId: logement.id }, orderBy: [{ createdAt: "asc" }] }),
    db.maisonEvenement.findMany({ where: { logementId: logement.id }, orderBy: { createdAt: "desc" }, take: 12 }),
    presenceOfMembers(logement.id),
  ]);

  // Mode Absent V3 : proposer le scénario quand tous les membres sont sortis
  const allOut = presence.length > 0 && presence.every((p) => p.status === "AWAY");
  const proposeAbsent = !logement.absenceActive && allOut;

  return jsonOk({
    logementId: logement.id,
    logementName: logement.name,
    absenceActive: logement.absenceActive,
    proposeAbsent,
    devices: devices.map((d) => ({
      id: d.id,
      type: d.type,
      name: d.name,
      state: d.state,
      updatedAt: d.updatedAt.toISOString(),
    })),
    events: events.map((e) => ({
      id: e.id,
      deviceType: e.deviceType,
      action: e.action,
      source: e.source,
      userName: e.userName,
      detail: e.detail,
      createdAt: e.createdAt.toISOString(),
    })),
    presence: presence.map((p) => ({ name: p.name, status: p.status, photo: p.photo })),
  });
}

/**
 * POST /api/app/maison — actions maison :
 *  - { action: "toggle", deviceId, detail? }          → bascule (porte, portail, alarme, clim, eau, caméra, lumières)
 *  - { action: "mode-absent", activate, logementId? } → Mode Absent V3 (alarme + clim + eau + porte en 1 clic)
 */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "maison");
  if (moduleError) return moduleError;

  let body: { action?: string; deviceId?: string; detail?: string; activate?: boolean; logementId?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }

  if (body.action === "mode-absent") {
    const memberships = await resolveResidentMemberships(user.id);
    const membership =
      (body.logementId && memberships.find((m) => m.logementId === body.logementId)) ||
      memberships.find((m) => m.isPrimary) ||
      memberships[0];
    if (!membership) return jsonError("Aucun logement rattaché.", 403);
    const result = await setModeAbsent(membership.logementId, body.activate !== false, user.name);
    if (!result.ok) return jsonError(result.error, 404);
    return jsonOk({ ok: true, actions: result.actions, absenceActive: body.activate !== false });
  }

  if (body.action === "toggle" && body.deviceId) {
    const device = await db.maisonDevice.findUnique({ where: { id: body.deviceId } });
    if (!device) return jsonError("Appareil introuvable.", 404);
    // Vérifie que l'appareil appartient bien à un logement du résident
    const membership = await resolveResidentMemberships(user.id);
    if (!membership.some((m) => m.logementId === device.logementId)) {
      return jsonError("Cet appareil n'appartient pas à vos logements.", 403);
    }
    const result = await applyDeviceToggle({
      deviceId: device.id,
      userId: user.id,
      userName: user.name,
      source: "APP",
      detail: body.detail,
    });
    if (!result.ok) return jsonError(result.error, 400);
    return jsonOk({ ok: true, device: result.device, action: result.action });
  }

  return jsonError("Action inconnue. Actions valides : toggle, mode-absent.");
}
