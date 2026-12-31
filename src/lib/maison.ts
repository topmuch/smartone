import { db } from "@/lib/db";
import {
  MAISON_DEVICE_LABELS,
  MAISON_DEVICE_TYPES,
  MAISON_STATE_LABELS,
} from "@/lib/constants";
import { notifyUsers, staffUserIdsOfResidence, memberUserIdsOfLogement } from "@/lib/notify";

/**
 * Module 8 — Maison intelligente connectée.
 * Machine à états réelle par type d'appareil : chaque changement d'état passe par
 * applyDeviceToggle (validation du type) et produit un MaisonEvenement traçable.
 */

export type DeviceStateMap = {
  on: string;
  off: string;
};

/** États "actif" et "repos" de chaque type d'appareil, avec la transition autorisée. */
export const DEVICE_STATES: Record<string, DeviceStateMap> = {
  PORTE: { on: "OUVERTE", off: "VERROUILLEE" },
  PORTAIL: { on: "OUVERT", off: "FERME" },
  ALARME: { on: "ACTIVEE", off: "DESACTIVEE" },
  CAMERA: { on: "EN_LIGNE", off: "HORS_LIGNE" },
  CLIM: { on: "ALLUMEE", off: "ETEINTE" },
  EAU: { on: "OUVERTE", off: "COUPEE" },
  LUMIERES: { on: "ALLUMEES", off: "ETEINTES" },
};

/** Actions activées par le Mode Absent V3 : alarme ON, clim OFF, eau OFF, porte verrouillée. */
const ABSENT_ON: string[] = ["ALARME"];
const ABSENT_OFF: string[] = ["CLIM", "EAU", "PORTE"];

export function deviceStateLabel(type: string, state: string): string {
  return MAISON_STATE_LABELS[state] ?? state;
}

export function deviceLabel(type: string): string {
  return MAISON_DEVICE_LABELS[type] ?? type;
}

/** Enregistre un MaisonEvenement (traçabilité "qui a ouvert, quand, comment"). */
export async function logMaisonEvent(params: {
  residenceId: string;
  logementId: string;
  deviceId?: string | null;
  deviceType?: string | null;
  action: string;
  source: string;
  userName?: string | null;
  detail?: string | null;
}) {
  await db.maisonEvenement.create({
    data: {
      residenceId: params.residenceId,
      logementId: params.logementId,
      deviceId: params.deviceId ?? null,
      deviceType: params.deviceType ?? null,
      action: params.action,
      source: params.source,
      userName: params.userName ?? null,
      detail: params.detail ?? null,
    },
  });
}

/**
 * Bascule un appareil (verrouiller/déverrouiller, ouvrir/fermer, activer/couper…).
 * Retourne le nouvel état + l'action nommée, ou une erreur explicite.
 */
export async function applyDeviceToggle(params: {
  deviceId: string;
  userId: string;
  userName: string;
  source?: string;
  /** Détail libre (ex : "pour un invité"). */
  detail?: string;
  /** true si la bascule vient d'un scan guérite ou d'un flux automatique. */
  forceState?: string;
}): Promise<{ ok: true; device: { id: string; type: string; state: string }; action: string } | { ok: false; error: string }> {
  const device = await db.maisonDevice.findUnique({ where: { id: params.deviceId } });
  if (!device) return { ok: false, error: "Appareil introuvable." };
  const logement = await db.logement.findUnique({ where: { id: device.logementId }, select: { residenceId: true, name: true, absenceActive: true } });
  if (!logement) return { ok: false, error: "Logement introuvable." };

  const map = DEVICE_STATES[device.type];
  if (!map) return { ok: false, error: "Type d'appareil inconnu." };

  const next = params.forceState ?? (device.state === map.on ? map.off : map.on);
  if (next !== map.on && next !== map.off) {
    return { ok: false, error: "État demandé invalide pour cet appareil." };
  }

  const updated = await db.maisonDevice.update({
    where: { id: device.id },
    data: { state: next },
  });

  const action = `${device.type}_${next === map.on ? "ON" : "OFF"}`;
  await logMaisonEvent({
    residenceId: logement.residenceId,
    logementId: device.logementId,
    deviceId: device.id,
    deviceType: device.type,
    action,
    source: params.source ?? "APP",
    userName: params.userName,
    detail: params.detail ?? null,
  });

  // Notification résidents : actions sensibles uniquement (porte / portail / alarme / eau).
  // Point 6 : ces événements ORDINAIRES vont dans l'historique (type MAISON) — pas
  // d'alerte rouge pour un toggle quotidien. Alerte SECURITY uniquement si le Mode
  // Absent est actif (toute manipulation devient suspecte).
  if (["PORTE", "PORTAIL", "ALARME", "EAU"].includes(device.type)) {
    const label = deviceLabel(device.type);
    const stateLabel = deviceStateLabel(device.type, next);
    const sourceLabel = params.source === "MODE_ABSENT" ? " (Mode Absent)" : params.source === "QR" ? " (QR guérite)" : "";
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(device.logementId),
      title: `${label} : ${stateLabel.toLowerCase()}`,
      body: `${label} est maintenant « ${stateLabel} »${sourceLabel} — par ${params.userName}.${params.detail ? ` (${params.detail})` : ""}`,
      type: logement.absenceActive ? "SECURITY" : "MAISON",
      push: logement.absenceActive,
    });
    // Le gardien est informé des ouvertures à distance (portail ouvert pour un invité)
    if (device.type === "PORTAIL" && next === map.on) {
      await notifyUsers({
        userIds: await staffUserIdsOfResidence(logement.residenceId),
        title: "Ouverture à distance",
        body: `${logement.name} : ${params.userName} a ouvert le portail de la villa depuis l'app pour ${params.detail || "un visiteur"}.`,
        type: "MAISON",
        push: logement.absenceActive,
      });
    }
  }

  return { ok: true, device: { id: updated.id, type: updated.type, state: updated.state }, action };
}

/**
 * Mode Absent V3 : active l'alarme, coupe clim + eau, verrouille la porte,
 * marque le logement en Mode Absent et notifie gardiens + résidents.
 */
export async function setModeAbsent(logementId: string, activate: boolean, userName: string) {
  const logement = await db.logement.findUnique({ where: { id: logementId } });
  if (!logement) return { ok: false as const, error: "Logement introuvable." };

  const devices = await db.maisonDevice.findMany({ where: { logementId } });
  const actions: string[] = [];

  for (const device of devices) {
    const map = DEVICE_STATES[device.type];
    if (!map) continue;
    let target: string | null = null;
    if (activate) {
      if (ABSENT_ON.includes(device.type)) target = map.on;
      else if (ABSENT_OFF.includes(device.type)) target = map.off;
    } else {
      // Retour à la normale : alarme OFF, eau réouverte (clim/porte laissées au choix des résidents)
      if (device.type === "ALARME") target = map.off;
      if (device.type === "EAU") target = map.on;
    }
    if (!target || device.state === target) continue;
    await db.maisonDevice.update({ where: { id: device.id }, data: { state: target } });
    const action = `${device.type}_${target === map.on ? "ON" : "OFF"}`;
    await logMaisonEvent({
      residenceId: logement.residenceId,
      logementId,
      deviceId: device.id,
      deviceType: device.type,
      action,
      source: "MODE_ABSENT",
      userName,
      detail: activate ? "Mode Absent activé" : "Mode Absent désactivé",
    });
    actions.push(`${deviceLabel(device.type)} → ${deviceStateLabel(device.type, target).toLowerCase()}`);
  }

  await db.logement.update({
    where: { id: logementId },
    data: { absenceActive: activate, absenceStart: activate ? new Date() : null },
  });

  await notifyUsers({
    userIds: await memberUserIdsOfLogement(logementId),
    title: activate ? "Mode Absent activé" : "Mode Absent désactivé",
    body: activate
      ? `Maison sécurisée : ${actions.join(", ") || "alarme armée"}. Le syndic et les gardiens sont informés — toute entrée déclenchera une alerte.`
      : "Retour à la maison : alarme désactivée, eau réouverte. Bon retour !",
    type: "MAISON", // point 6 : action volontaire du résident = message ordinaire, pas d'alerte rouge
  });
  await notifyUsers({
    userIds: await staffUserIdsOfResidence(logement.residenceId),
    title: activate ? `Mode Absent : ${logement.name}` : `Fin du Mode Absent : ${logement.name}`,
    body: activate
      ? `${logement.name} est en Mode Absent (alarme armée, eau coupée, clim éteinte). Surveillez les tentatives d'accès.`
      : `${logement.name} a désactivé le Mode Absent.`,
    type: "MAISON",
  });

  return { ok: true as const, actions };
}
