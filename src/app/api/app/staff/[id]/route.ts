import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { resolveResidentMemberships } from "../../access";
import { STAFF_TYPE_LABELS, STAFF_TYPES } from "@/lib/constants";
import { journalCiteEvent, CITE_EVENT_REASONS } from "@/lib/cite-journal";
import { dateStr } from "@/lib/amenities";
import { requireResidentModule } from "@/core/modules";

type RouteContext = { params: Promise<{ id: string }> };

const DAY_LABELS = ["", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];

function fenetre(h: number, m: number) {
  return `${h}h${String(m).padStart(2, "0")}`;
}

/** PATCH /api/app/staff/[id] — point 18/20/21 :
 *  { active:false } = « Suspendre l'accès » (réversible, orange),
 *  { active:true }  = « Reprendre le service »,
 *  { remove:true }  = « Retirer définitivement » (voir DELETE — toujours via DELETE),
 *  { assignments:[{minutes, tolérances}] } = planning à la minute + tolérance réglable,
 *  { exception:{date, startMin, endMin} } = jour exceptionnel (samedi ponctuel…),
 *  { removeExceptionDate } = retirer un jour exceptionnel,
 *  { recupereEnfant:true|false } = sync Smart School (une seule profil maison + école),
 *  { advancesPaid } = enregistrer une avance. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "personnel");
  if (moduleError) return moduleError;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const logementIds = memberships.map((m) => m.logementId);
  const staff = await db.staffMember.findUnique({
    where: { id },
    include: { assignments: true, owner: { include: { residence: true } } },
  });
  if (!staff) return jsonError("Personnel introuvable.", 404);
  const residenceId = memberships[0]?.logement.residenceId;
  if (staff.residenceId !== residenceId) return jsonError("Personnel hors de votre résidence.", 403);
  const isOwner = logementIds.includes(staff.ownerLogementId);
  if (!isOwner) return jsonError("Seul le logement qui a déclaré ce personnel peut le modifier.", 403);

  let body: {
    active?: boolean;
    assignments?: {
      logementId: string;
      days?: number[];
      startHour?: number;
      startMinute?: number;
      endHour?: number;
      endMinute?: number;
      toleranceBefore?: number;
      toleranceAfter?: number;
    }[];
    exception?: { date?: string; startMin?: number; endMin?: number; note?: string };
    removeExceptionDate?: string;
    recupereEnfant?: boolean;
    advancesPaid?: number;
  };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide");
  }

  const notes: string[] = [];

  // ── Point 18 : « Suspendre l'accès » (réversible) — carte refusée immédiatement ──
  if (body.active !== undefined) {
    await db.staffMember.update({ where: { id }, data: { active: Boolean(body.active) } });
    await journalCiteEvent({
      residenceId: staff.residenceId,
      residenceName: staff.owner.residence.name,
      direction: "EVENT",
      sujetType: "STAFF",
      sujetId: staff.id,
      personName: staff.name,
      scannerUserId: user.id,
      scannerName: user.name,
      method: "SYSTEM",
      result: "ACCEPTED",
      reason: body.active ? CITE_EVENT_REASONS.PERSONNEL_REACTIVE : CITE_EVENT_REASONS.PERSONNEL_SUSPENDU,
    });
    notes.push(body.active ? "Accès réactivé — la carte passe de nouveau à la guérite." : "Accès suspendu — la carte est refusée à la guérite jusqu'à reprise.");
  }

  // ── Point 20 : planning à la minute + tolérance réglable ──
  if (Array.isArray(body.assignments)) {
    for (const a of body.assignments) {
      if (!logementIds.includes(a.logementId)) continue;
      const existing = staff.assignments.find((x) => x.logementId === a.logementId);
      if (!existing) continue;
      await db.staffAssignment.update({
        where: { id: existing.id },
        data: {
          days:
            Array.isArray(a.days) && a.days.length
              ? a.days.filter((d) => d >= 1 && d <= 7).join(",")
              : existing.days,
          startHour: a.startHour !== undefined ? Math.max(0, Math.min(23, Math.trunc(Number(a.startHour)))) : existing.startHour,
          startMinute: a.startMinute !== undefined ? Math.max(0, Math.min(59, Math.trunc(Number(a.startMinute)))) : existing.startMinute,
          endHour: a.endHour !== undefined ? Math.max(1, Math.min(23, Math.trunc(Number(a.endHour)))) : existing.endHour,
          endMinute: a.endMinute !== undefined ? Math.max(0, Math.min(59, Math.trunc(Number(a.endMinute)))) : existing.endMinute,
          toleranceBefore: a.toleranceBefore !== undefined ? Math.max(0, Math.min(120, Math.trunc(Number(a.toleranceBefore)))) : existing.toleranceBefore,
          toleranceAfter: a.toleranceAfter !== undefined ? Math.max(0, Math.min(120, Math.trunc(Number(a.toleranceAfter)))) : existing.toleranceAfter,
        },
      });
    }
    notes.push("Planning mis à jour (minutes + tolérance) — la guérite applique la nouvelle fenêtre.");
  }

  // ── Point 20 : « jour exceptionnel » — un samedi ponctuel sans changer le planning ──
  if (body.exception) {
    const date = (body.exception.date ?? "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return jsonError("Date du jour exceptionnel invalide (AAAA-MM-JJ).");
    const startMin = Math.max(0, Math.min(1439, Math.trunc(Number(body.exception.startMin ?? 8 * 60))));
    const endMin = Math.max(startMin + 30, Math.min(1439, Math.trunc(Number(body.exception.endMin ?? 18 * 60))));
    await db.staffException.upsert({
      where: { staffId_date: { staffId: staff.id, date } },
      create: { staffId: staff.id, date, startMin, endMin, note: body.exception.note?.trim() || null },
      update: { startMin, endMin, note: body.exception.note?.trim() || null },
    });
    notes.push(`Jour exceptionnel enregistré pour le ${date} — sa carte passera ce jour-là.`);
  }
  if (body.removeExceptionDate && /^\d{4}-\d{2}-\d{2}$/.test(body.removeExceptionDate)) {
    await db.staffException.deleteMany({ where: { staffId: staff.id, date: body.removeExceptionDate } });
    notes.push(`Jour exceptionnel du ${body.removeExceptionDate} retiré.`);
  }

  // ── Point 21 : « Autorisée à récupérer [enfant] à l'école » — sync Smart School ──
  let schoolSync: { eleves: number } | null = null;
  if (body.recupereEnfant !== undefined) {
    await db.staffMember.update({ where: { id }, data: { recupereEnfant: Boolean(body.recupereEnfant) } });
    try {
      // Les enfants liés au compte : tuteurs rattachés à ce compte (userId) — un seul profil maison + école.
      const tuteurs = await db.tuteur.findMany({ where: { userId: user.id }, select: { eleveId: true } });
      for (const t of tuteurs) {
        const existing = await db.personneAutorisee.findFirst({
          where: { eleveId: t.eleveId, phone: staff.phone ?? "" },
        });
        if (body.recupereEnfant && !existing) {
          await db.personneAutorisee.create({
            data: {
              eleveId: t.eleveId,
              name: staff.name,
              relation: "AUTRE",
              phone: staff.phone ?? "",
              photoUrl: staff.photo ?? "",
            },
          });
        } else if (!body.recupereEnfant && existing) {
          await db.personneAutorisee.update({ where: { id: existing.id }, data: { active: false } });
        }
      }
      schoolSync = { eleves: tuteurs.length };
      notes.push(
        body.recupereEnfant
          ? tuteurs.length > 0
            ? `Autorisée à récupérer l'enfant à l'école — ajoutée aux personnes autorisées de Smart School (${tuteurs.length} enfant(s)).`
            : "Marquée « autorisée à récupérer l'enfant » — aucun enfant Smart School lié à votre compte pour la synchronisation."
          : "Retirée des personnes autorisées à récupérer l'enfant à l'école (Smart School mis à jour)."
      );
    } catch {
      notes.push("Autorisation enregistrée côté maison — synchronisation école indisponible pour le moment.");
    }
  }

  // ── Point 21 : avances sur salaire ──
  if (body.advancesPaid !== undefined && Number.isFinite(Number(body.advancesPaid)) && Number(body.advancesPaid) > 0) {
    await db.staffMember.update({ where: { id }, data: { advancesPaid: Number(body.advancesPaid) } });
    notes.push("Avance enregistrée — déduite du récapitulatif de fin de mois.");
  }

  return jsonOk({ ok: true, notes, schoolSync });
}

/** GET /api/app/staff/[id] — fiche détaillée + récapitulatif de fin de mois (point 21). */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "personnel");
  if (moduleError) return moduleError;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const staff = await db.staffMember.findUnique({
    where: { id },
    include: {
      assignments: { include: { logement: { select: { id: true, name: true } } } },
      horaires: { include: { logement: { select: { name: true } } }, orderBy: { entree: "desc" }, take: 120 },
      exceptions: { orderBy: { date: "asc" } },
    },
  });
  if (!staff) return jsonError("Personnel introuvable.", 404);
  if (staff.residenceId !== memberships[0]?.logement.residenceId) return jsonError("Accès refusé.", 403);

  // ── Récapitulatif du mois (jours travaillés, retards, absences, salaire, avances) ──
  const month = dateStr().slice(0, 7);
  const monthStart = new Date(`${month}-01T00:00:00`);
  const monthEnd = new Date(monthStart);
  monthEnd.setMonth(monthEnd.getMonth() + 1);
  const today = new Date();
  const monthHoraires = staff.horaires.filter((h) => {
    const d = h.entree;
    return d >= monthStart && d < monthEnd && dateStr(d).slice(0, 7) === month;
  });
  const joursTravailles = new Set(monthHoraires.map((h) => dateStr(h.entree))).size;
  const retards = monthHoraires.filter((h) => (JSON.parse(h.alerte || "[]") as string[]).includes("RETARD")).length;
  // Jours planifiés écoulés du mois (lun-dim réel) sans service enregistré → absences.
  let joursPlanifiesEcoules = 0;
  const curseur = new Date(monthStart);
  while (curseur <= today && curseur < monthEnd) {
    const dow = curseur.getDay() === 0 ? 7 : curseur.getDay();
    const iso = dateStr(curseur);
    const prevu = staff.assignments.some((a) => a.days.split(",").map(Number).includes(dow)) || staff.exceptions.some((e) => e.date === iso);
    if (prevu && !monthHoraires.some((h) => dateStr(h.entree) === iso)) joursPlanifiesEcoules += 1;
    curseur.setDate(curseur.getDate() + 1);
  }
  const absences = joursPlanifiesEcoules;
  const salaireBase = staff.monthlySalary ?? null;
  const avances = staff.advancesPaid ?? 0;
  const salaireAPayer = salaireBase != null ? Math.max(0, salaireBase - avances) : null;

  return jsonOk({
    staff: {
      id: staff.id,
      name: staff.name,
      phone: staff.phone,
      photo: staff.photo,
      type: staff.type,
      typeLabel: STAFF_TYPE_LABELS[staff.type] ?? staff.type,
      qrCode: staff.qrCode,
      active: staff.active,
      startDate: staff.startDate?.toISOString() ?? null,
      monthlySalary: staff.monthlySalary,
      advancesPaid: staff.advancesPaid,
      recupereEnfant: staff.recupereEnfant,
      whatsappCardStatus: staff.whatsappCardStatus,
      whatsappCardSentAt: staff.whatsappCardSentAt?.toISOString() ?? null,
      // Pièce d'identité : jamais affichée en entier (règle données sensibles).
      idNumberMasked: staff.idNumber ? `•••• ${staff.idNumber.slice(-4)}` : null,
      assignments: staff.assignments.map((a) => ({
        id: a.id,
        logementId: a.logementId,
        logementName: a.logement.name,
        days: a.days.split(",").map(Number),
        startHour: a.startHour,
        startMinute: a.startMinute,
        endHour: a.endHour,
        endMinute: a.endMinute,
        fenetreLabel: `${fenetre(a.startHour, a.startMinute)}-${fenetre(a.endHour, a.endMinute)}`,
        toleranceBefore: a.toleranceBefore,
        toleranceAfter: a.toleranceAfter,
      })),
      exceptions: staff.exceptions.map((e) => ({ id: e.id, date: e.date, startMin: e.startMin, endMin: e.endMin, note: e.note })),
      horaires: staff.horaires.map((h) => ({
        id: h.id,
        entree: h.entree.toISOString(),
        sortie: h.sortie?.toISOString() ?? null,
        logementName: h.logement.name,
        alerte: JSON.parse(h.alerte || "[]") as string[],
      })),
      recap: {
        mois: month,
        joursTravailles,
        retards,
        absences,
        salaireBase,
        avances,
        salaireAPayer,
      },
    },
  });
}

/** DELETE /api/app/staff/[id] — point 18 : « Retirer définitivement » (rouge).
 *  Révoque la carte QR immédiatement (la ligne disparaît → refus « personnel
 *  inconnu » à la guérite), journalise l'événement, purge le rattachement mais
 *  CONSERVE les horaires (preuve des heures travaillées, journal infalsifiable
 *  de la main courante). Un ancien employé ne garde jamais un QR actif. */
export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "personnel");
  if (moduleError) return moduleError;
  const { id } = await params;

  const memberships = await resolveResidentMemberships(user.id);
  const staff = await db.staffMember.findUnique({
    where: { id },
    include: { owner: { include: { residence: true } } },
  });
  if (!staff) return jsonError("Personnel introuvable.", 404);
  if (!memberships.some((m) => m.logementId === staff.ownerLogementId)) {
    return jsonError("Seul le logement propriétaire peut retirer ce personnel.", 403);
  }

  // Journal AVANT la suppression (la carte doit rester traçable même après retrait).
  await journalCiteEvent({
    residenceId: staff.residenceId,
    residenceName: staff.owner.residence.name,
    direction: "EVENT",
    sujetType: "STAFF",
    sujetId: staff.id,
    personName: staff.name,
    scannerUserId: user.id,
    scannerName: user.name,
    method: "SYSTEM",
    result: "ACCEPTED",
    reason: CITE_EVENT_REASONS.PERSONNEL_RETIRE,
  });

  // Point 18 : « Retirer définitivement » — la carte QR est révoquée IMMÉDIATEMENT
  // (active=false + retiredAt → refus « carte retirée » à la guérite), l'événement
  // est journalisé, les rattachements sont purgés et les horaires (preuve des
  // heures travaillées) sont CONSERVÉS pour la paie et la main courante.
  await db.$transaction([
    db.staffException.deleteMany({ where: { staffId: staff.id } }),
    db.staffAssignment.deleteMany({ where: { staffId: staff.id } }),
    db.staffMember.update({ where: { id: staff.id }, data: { active: false, retiredAt: new Date() } }),
  ]);

  return jsonOk({
    ok: true,
    note: `${staff.name} a été retiré définitivement : sa carte QR est révoquée immédiatement, l'événement est journalisé et son historique d'heures est conservé.`,
  });
}
