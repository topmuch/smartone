import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../access";
import { STAFF_TYPES, STAFF_TYPE_LABELS } from "@/lib/constants";
import { generateStaffCode } from "@/lib/qr";
import { dateStr } from "@/lib/amenities";
import { journalCiteEvent, CITE_EVENT_REASONS } from "@/lib/cite-journal";
import { normalizeName } from "@/lib/utils";
import { requireResidentModule } from "@/core/modules";

function serializeHoraire(h: { id: string; entree: Date; sortie: Date | null; logementId: string; alerte: string }) {
  return {
    id: h.id,
    entree: h.entree.toISOString(),
    sortie: h.sortie?.toISOString() ?? null,
    logementId: h.logementId,
    alerte: JSON.parse(h.alerte || "[]") as string[],
  };
}

/** Jours consécutifs compressés : [1,2,3,4,6] → « Lun-Jeu, Sam » (ex. « Lun-Sam 7h30-18h30 »). */
function joursLabel(days: number[]): string {
  if (days.length === 0) return "aucun jour";
  const LABELS = ["", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
  const tri = [...days].sort((a, b) => a - b);
  const groupes: string[] = [];
  let debut = tri[0]!;
  let prec = debut;
  for (const d of tri.slice(1)) {
    if (d === prec + 1) {
      prec = d;
      continue;
    }
    groupes.push(debut === prec ? LABELS[debut]! : `${LABELS[debut]}-${LABELS[prec]}`);
    debut = d;
    prec = d;
  }
  groupes.push(debut === prec ? LABELS[debut]! : `${LABELS[debut]}-${LABELS[prec]}`);
  return groupes.join(", ");
}

/** Fenêtre « 7h30-18h30 » à partir des minutes du planning. */
function fenetreLabel(startHour: number, startMinute: number, endHour: number, endMinute: number): string {
  const f = (h: number, m: number) => `${h}h${String(m).padStart(2, "0")}`;
  return `${f(startHour, startMinute)}-${f(endHour, endMinute)}`;
}

/** État du jour d'un membre du personnel, issu des scans RÉELS de guérite (point 17). */
function heureCourte(d: Date): string {
  return `${d.getHours()}h${String(d.getMinutes()).padStart(2, "0")}`;
}

function statutDuJour(
  s: {
    active: boolean;
    horaires: { entree: Date; sortie: Date | null; alerte: string }[];
    assignments: { days: string; exceptions?: { date: string }[] }[];
  },
  exceptionsDuJour: boolean,
  jourPrevu: boolean,
  now: Date
): { code: "EN_SERVICE" | "ARRIVE" | "REPOS" | "ATTENDU"; label: string } {
  const today = dateStr(now);
  const todayHoraires = s.horaires.filter((h) => dateStr(h.entree) === today);
  const last = todayHoraires[0];
  if (!s.active) return { code: "REPOS", label: "Accès suspendu" };
  if (last && !last.sortie) {
    const h = heureCourte(last.entree);
    const codes = JSON.parse(last.alerte || "[]") as string[];
    if (codes.includes("RETARD")) return { code: "EN_SERVICE", label: `En service depuis ${h} (en retard)` };
    return { code: "EN_SERVICE", label: `En service depuis ${h}` };
  }
  if (last) {
    return { code: "ARRIVE", label: `Arrivée à ${heureCourte(last.entree)} · parti(e) à ${heureCourte(last.sortie!)}` };
  }
  if (exceptionsDuJour) return { code: "ATTENDU", label: "Jour exceptionnel — pas encore arrivé(e)" };
  if (!jourPrevu) return { code: "REPOS", label: "Jour de repos" };
  return { code: "ATTENDU", label: "Pas encore arrivé(e)" };
}

/** GET /api/app/staff — tout le personnel déclaré (sync Ma maison + invitations),
 *  avec photo, planning détaillé, statut du jour et heures de la semaine RÉELLES. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "personnel");
  if (moduleError) return moduleError;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  if (logementIds.length === 0) return jsonOk({ staff: [], logements: [] });

  const logementsOptions = memberships.map((m) => ({
    id: m.logementId,
    name: m.logement.name,
    isPrimary: m.isPrimary,
  }));

  const staffMembers = await db.staffMember.findMany({
    where: {
      retiredAt: null, // « Retirer définitivement » disparaît de la liste active
      OR: [{ ownerLogementId: { in: logementIds } }, { assignments: { some: { logementId: { in: logementIds } } } }],
    },
    include: {
      assignments: { include: { logement: { select: { id: true, name: true } } } },
      horaires: { orderBy: { entree: "desc" }, take: 120 },
      exceptions: true,
    },
    orderBy: { createdAt: "asc" },
  });

  const now = new Date();
  const weekStart = new Date(now);
  weekStart.setDate(weekStart.getDate() - ((weekStart.getDay() + 6) % 7));
  weekStart.setHours(0, 0, 0, 0);
  const today = dateStr(now);
  const todayDow = now.getDay() === 0 ? 7 : now.getDay();

  // Point 21 : les enfants du foyer (pour « Autorisée à récupérer [enfant] à l'école »).
  const enfants = await db.logementMember.findMany({
    where: { logementId: { in: logementIds }, type: "ENFANT" },
    include: { user: { select: { id: true, name: true } } },
    orderBy: { createdAt: "asc" },
    take: 12,
  });

  return jsonOk({
    logements: logementsOptions,
    enfants: enfants.map((e) => ({ id: e.userId, name: e.user.name })),
    staff: staffMembers.map((s) => {
      const weekHoraires = s.horaires.filter((h) => h.entree >= weekStart);
      const weekMinutes = weekHoraires.reduce((acc, h) => {
        const end = h.sortie ? h.sortie.getTime() : Date.now();
        return acc + Math.max(0, end - h.entree.getTime()) / 60000;
      }, 0);
      const jourPrevu = s.assignments.some((a) => a.days.split(",").map(Number).includes(todayDow));
      const exceptionDuJour = s.exceptions.some((e) => e.date === today);
      const statut = statutDuJour(s, exceptionDuJour, jourPrevu, now);
      return {
        id: s.id,
        name: s.name,
        phone: s.phone,
        photo: s.photo,
        type: s.type,
        qrCode: s.qrCode,
        active: s.active,
        startDate: s.startDate?.toISOString() ?? null,
        monthlySalary: s.monthlySalary,
        advancesPaid: s.advancesPaid,
        recupereEnfant: s.recupereEnfant,
        whatsappCardStatus: s.whatsappCardStatus,
        whatsappCardSentAt: s.whatsappCardSentAt?.toISOString() ?? null,
        // Pièce d'identité : enregistrée, JAMAIS affichée en entier (derniers 4 chiffres).
        idNumberMasked: s.idNumber ? `•••• ${s.idNumber.slice(-4)}` : null,
        assignments: s.assignments.map((a) => ({
          id: a.id,
          logementId: a.logementId,
          logementName: a.logement.name,
          days: a.days.split(",").map(Number),
          daysLabel: joursLabel(a.days.split(",").map(Number)),
          startHour: a.startHour,
          startMinute: a.startMinute,
          endHour: a.endHour,
          endMinute: a.endMinute,
          fenetreLabel: fenetreLabel(a.startHour, a.startMinute, a.endHour, a.endMinute),
          toleranceBefore: a.toleranceBefore,
          toleranceAfter: a.toleranceAfter,
        })),
        exceptions: s.exceptions
          .slice()
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((e) => ({ id: e.id, date: e.date, startMin: e.startMin, endMin: e.endMin, note: e.note })),
        statutJour: statut,
        todayArrival: s.horaires.find((h) => dateStr(h.entree) === today)?.entree.toISOString() ?? null,
        todayDeparture: s.horaires.find((h) => dateStr(h.entree) === today)?.sortie?.toISOString() ?? null,
        onSite: s.horaires.some((h) => dateStr(h.entree) === today && !h.sortie),
        weekMinutes: Math.round(weekMinutes),
        recentHoraires: s.horaires.slice(0, 12).map(serializeHoraire),
      };
    }),
  });
}

/** POST /api/app/staff — déclarer un membre du personnel (point 19).
 *  Photo OBLIGATOIRE, téléphone WhatsApp OBLIGATOIRE (carte QR envoyée
 *  automatiquement), pièce d'identité enregistrée (jamais affichée en entier),
 *  logement verrouillé sur celui du résident connecté. */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "personnel");
  if (moduleError) return moduleError;

  let body: {
    name?: string;
    phone?: string;
    photo?: string;
    idNumber?: string;
    type?: string;
    startDate?: string;
    monthlySalary?: number;
    assignments?: {
      logementId?: string;
      days?: number[];
      startHour?: number;
      startMinute?: number;
      endHour?: number;
      endMinute?: number;
      toleranceBefore?: number;
      toleranceAfter?: number;
    }[];
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const name = body.name?.trim();
  const type = body.type?.trim();
  if (!name || name.length > 80) return jsonError("Nom requis (80 caractères max).");
  if (!type || !(Object.values(STAFF_TYPES) as string[]).includes(type)) return jsonError("Type de personnel invalide.");
  // Point 19 : photo obligatoire (le visage doit être connu du vigile).
  if (!body.photo || typeof body.photo !== "string" || !body.photo.trim()) {
    return jsonError("La photo est obligatoire pour déclarer un membre du personnel.");
  }
  // Point 19 : téléphone WhatsApp obligatoire — la carte QR part automatiquement.
  const phone = body.phone?.trim();
  if (!phone || phone.replace(/\D/g, "").length < 9) {
    return jsonError("Le numéro WhatsApp est obligatoire — la carte QR y sera envoyée automatiquement.");
  }

  const memberships = await resolveResidentMemberships(user.id);
  if (memberships.length === 0) return jsonError("Aucun logement rattaché.", 403);
  const logementIds = memberships.map((m) => m.logementId);
  const primary = memberships.find((m) => m.isPrimary) ?? memberships[0]!;
  const primaryId = primary.logementId;

  // Point 19 : logement pré-rempli et verrouillé sur celui du résident connecté.
  // (Seul le syndic déclare pour un autre logement — flux syndic hors de cet écran.)
  const rawAssignments = Array.isArray(body.assignments) && body.assignments.length ? body.assignments : [{ logementId: primaryId, days: [1, 2, 3, 4, 5] }];
  const validAssignments = rawAssignments
    .filter((a) => a.logementId && logementIds.includes(a.logementId))
    .slice(0, 5)
    .map((a) => ({
      logementId: a.logementId as string,
      days: Array.isArray(a.days) && a.days.length ? a.days.filter((d) => d >= 1 && d <= 7) : [1, 2, 3, 4, 5],
      startHour: Math.max(0, Math.min(23, Math.trunc(Number(a.startHour ?? 7)))),
      startMinute: Math.max(0, Math.min(59, Math.trunc(Number(a.startMinute ?? 30)))),
      endHour: Math.max(1, Math.min(23, Math.trunc(Number(a.endHour ?? 18)))),
      endMinute: Math.max(0, Math.min(59, Math.trunc(Number(a.endMinute ?? 30)))),
      toleranceBefore: Math.max(0, Math.min(120, Math.trunc(Number(a.toleranceBefore ?? 30)))),
      toleranceAfter: Math.max(0, Math.min(120, Math.trunc(Number(a.toleranceAfter ?? 30)))),
    }));
  if (validAssignments.length === 0) {
    return jsonError("Rattachez le personnel à au moins un de vos logements avec un planning.");
  }

  // Une seule source de vérité : pas deux cartes pour la même personne.
  const staffExistant = await db.staffMember.findMany({ where: { residenceId: primary.logement.residenceId }, select: { name: true } });
  if (staffExistant.some((s) => normalizeName(s.name) === normalizeName(name))) {
    return jsonError(`${name} a déjà une carte dans votre personnel — une seule carte par personne.`);
  }

  const startDate =
    typeof body.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.startDate)
      ? new Date(`${body.startDate}T00:00:00`)
      : null;
  const monthlySalary = Number.isFinite(Number(body.monthlySalary)) && Number(body.monthlySalary) > 0 ? Number(body.monthlySalary) : null;

  const firstAssignment = validAssignments[0]!;
  const staff = await db.staffMember.create({
    data: {
      residenceId: memberships[0]!.logement.residenceId,
      ownerLogementId: firstAssignment.logementId,
      name,
      phone,
      photo: body.photo.trim(),
      idNumber: body.idNumber?.trim() || null,
      type,
      qrCode: generateStaffCode(),
      ...(startDate ? { startDate } : {}),
      ...(monthlySalary ? { monthlySalary } : {}),
      assignments: {
        create: validAssignments.map((a) => ({
          logementId: a.logementId,
          days: a.days.join(","),
          startHour: a.startHour,
          startMinute: a.startMinute,
          endHour: a.endHour,
          endMinute: a.endMinute,
          toleranceBefore: a.toleranceBefore,
          toleranceAfter: a.toleranceAfter,
        })),
      },
    },
  });

  // Journal infalsifiable : création de la carte.
  await journalCiteEvent({
    residenceId: memberships[0]!.logement.residenceId,
    residenceName: memberships[0]!.logement.residence.name,
    direction: "EVENT",
    sujetType: "STAFF",
    sujetId: staff.id,
    personName: staff.name,
    scannerUserId: user.id,
    scannerName: user.name,
    method: "SYSTEM",
    result: "ACCEPTED",
    reason: CITE_EVENT_REASONS.PERSONNEL_CREE,
  });

  // Point 19 : envoi automatique de la carte QR par WhatsApp (best effort).
  const origin = new URL(request.url).origin;
  let waStatus: "SENT" | "FAILED" | "SKIPPED" | "NONE" = "NONE";
  try {
    const { sendWhatsApp, isWhatsAppConfigured } = await import("@/lib/whatsapp");
    const lienCarte = `${origin}/s/${staff.qrCode}`;
    const message =
      `Carte QR SmartOne — ${staff.name}\n` +
      `${STAFF_TYPE_LABELS[type] ?? type} · ${primary.logement.name} (${primary.logement.residence.name})\n` +
      `Jours autorisés : ${joursLabel(firstAssignment.days)} de ${fenetreLabel(firstAssignment.startHour, firstAssignment.startMinute, firstAssignment.endHour, firstAssignment.endMinute)}.\n` +
      `Présentez ce QR à la guérite à chaque entrée et sortie : ${lienCarte}`;
    if (isWhatsAppConfigured()) {
      const res = await sendWhatsApp(phone, message);
      waStatus = res.ok ? "SENT" : "FAILED";
    } else {
      waStatus = "SKIPPED";
    }
  } catch {
    waStatus = "FAILED";
  }
  await db.staffMember.update({
    where: { id: staff.id },
    data: { whatsappCardStatus: waStatus, ...(waStatus === "SENT" ? { whatsappCardSentAt: new Date() } : {}) },
  });
  if (waStatus === "SENT") {
    await journalCiteEvent({
      residenceId: memberships[0]!.logement.residenceId,
      residenceName: memberships[0]!.logement.residence.name,
      direction: "EVENT",
      sujetType: "STAFF",
      sujetId: staff.id,
      personName: staff.name,
      scannerUserId: user.id,
      scannerName: user.name,
      method: "SYSTEM",
      result: "ACCEPTED",
      reason: CITE_EVENT_REASONS.CARTE_WHATSAPP,
    });
  }

  return jsonOk({ ok: true, id: staff.id, qrCode: staff.qrCode, whatsappCardStatus: waStatus, carteUrl: `/s/${staff.qrCode}` }, 201);
}
