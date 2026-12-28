import { db } from "@/lib/db";
import { notifyUsers, memberUserIdsOfLogement } from "@/lib/notify";
import { FACTURE_TYPE_LABELS } from "@/lib/constants";
import { dateStr, minutesNow } from "@/lib/amenities";
import { sendWhatsApp, isWhatsAppConfigured } from "@/lib/whatsapp";
import { isPushConfigured } from "@/lib/push";

const SWEEP_KEY = "main";
const SWEEP_INTERVAL_MS = 55_000;

/**
 * Planificateur « lazy » : exécuté à chaque chargement clé des panneaux,
 * throttlé à une exécution par minute via la table SweepState.
 * Traite : rappels réservations (30 min avant), relances factures (J-3 / J / J+5),
 * expiration des petites annonces, dépassements d'horaire du personnel.
 */
export async function runSweep(): Promise<void> {
  const now = new Date();
  const state = await db.sweepState.findUnique({ where: { key: SWEEP_KEY } });
  if (state && now.getTime() - state.lastRun.getTime() < SWEEP_INTERVAL_MS) return;

  // On marque le run immédiatement (évite les exécutions concurrentes)
  await db.sweepState.upsert({
    where: { key: SWEEP_KEY },
    create: { key: SWEEP_KEY, lastRun: now },
    update: { lastRun: now },
  });

  await Promise.allSettled([
    reminderReservations(now),
    relancesFactures(now),
    expireClassifieds(now),
    staffOvertimeCheck(now),
  ]);
}

/** Rappel 30 minutes avant chaque créneau réservé (non scanné). */
async function reminderReservations(now: Date) {
  const today = dateStr(now);
  const nowMin = minutesNow(now);
  const reservations = await db.reservation.findMany({
    where: { date: today, statut: "CONFIRMED", reminderSent: false, checkedIn: false },
    include: { espace: true, logement: true },
  });
  for (const r of reservations) {
    if (r.startMin - 30 <= nowMin && nowMin < r.startMin) {
      await db.reservation.update({ where: { id: r.id }, data: { reminderSent: true } });
      await notifyUsers({
        userIds: await memberUserIdsOfLogement(r.logementId),
        title: `Rappel : ${r.espace.name} dans 30 min`,
        body: `Créneau ${Math.floor(r.startMin / 60)}h${String(r.startMin % 60).padStart(2, "0")}-${Math.floor(r.endMin / 60)}h${String(r.endMin % 60).padStart(2, "0")} pour ${r.logement.name}. Pensez à présenter votre QR à l'entrée.`,
        type: "RESERVATION",
      });
    }
  }
}

/** Relances automatiques des factures impayées : J-3, Jour J, J+5 — notification in-app + push + WhatsApp. */
async function relancesFactures(now: Date) {
  const today = dateStr(now);
  const unpaid = await db.facture.findMany({
    where: { statut: "UNPAID", dateEcheance: { lte: new Date(now.getTime() + 4 * 86_400_000) } },
    include: { logement: true },
  });
  for (const f of unpaid) {
    const diffDays = Math.floor(
      (new Date(`${f.dateEcheance.toISOString().slice(0, 10)}T00:00:00Z`).getTime() -
        new Date(`${today}T00:00:00Z`).getTime()) / 86_400_000
    );
    if (diffDays === 3 && !f.relance3) {
      await db.facture.update({ where: { id: f.id }, data: { relance3: true } });
      await notifyFacture(f, "Rappel : facture à payer dans 3 jours", `La facture ${FACTURE_TYPE_LABELS[f.type] ?? f.type} de ${f.montant.toLocaleString("fr-FR")} FCFA (${f.logement.name}, ${f.mois}) arrive à échéance le ${f.dateEcheance.toISOString().slice(0, 10)}.`);
    } else if (diffDays === 0 && !f.relance0) {
      await db.facture.update({ where: { id: f.id }, data: { relance0: true } });
      await notifyFacture(f, "Facture à échéance aujourd'hui", `La facture ${FACTURE_TYPE_LABELS[f.type] ?? f.type} de ${f.montant.toLocaleString("fr-FR")} FCFA (${f.logement.name}, ${f.mois}) est à payer aujourd'hui.`);
    } else if (diffDays <= -5 && !f.relance5) {
      await db.facture.update({ where: { id: f.id }, data: { relance5: true } });
      await notifyFacture(f, `Facture en retard de ${Math.abs(diffDays)} jours`, `La facture ${FACTURE_TYPE_LABELS[f.type] ?? f.type} de ${f.montant.toLocaleString("fr-FR")} FCFA (${f.logement.name}, ${f.mois}) est en retard. Régularisez dès que possible pour éviter la suspension des services.`);
    }
  }
}

/** Notification de relance facture : in-app + push navigateur + WhatsApp réel vers les résidents principaux. */
async function notifyFacture(
  f: { id: string; logementId: string; type: string; montant: number; mois: string; logement: { name: string } },
  title: string,
  body: string
) {
  const userIds = await memberUserIdsOfLogement(f.logementId);
  await notifyUsers({ userIds, title, body, type: "FACTURE", push: isPushConfigured() });

  if (isWhatsAppConfigured()) {
    const waBody = `SmartOne — ${title}\n${body}\n\nPayez maintenant depuis l'app SmartOne (Wave / Orange Money).`;
    const members = await db.logementMember.findMany({
      where: { logementId: f.logementId, isPrimary: true },
      include: { user: { select: { phone: true } } },
    });
    for (const m of members) {
      if (!m.user.phone) continue;
      const res = await sendWhatsApp(m.user.phone, waBody);
      if (!res.ok) console.error("[sweep] WhatsApp relance facture non envoyé:", res.error);
    }
  }
}

/** Expiration des petites annonces (14 jours, renouvelable 1 fois). */
async function expireClassifieds(now: Date) {
  const expired = await db.classified.findMany({
    where: { statut: "ACTIVE", expiresAt: { lt: now } },
    include: { logement: true },
  });
  for (const c of expired) {
    await db.classified.update({ where: { id: c.id }, data: { statut: "EXPIRED" } });
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(c.logementId),
      title: "Annonce expirée",
      body: `« ${c.titre} » a expiré après 14 jours. Vous pouvez la renouveler une fois depuis Mes annonces.`,
      type: "CLASSIFIED",
    });
  }
}

/** Alerte si un membre du personnel est encore présent après l'horaire autorisé (+45 min de grâce). */
async function staffOvertimeCheck(now: Date) {
  const nowHour = now.getUTCHours() + now.getUTCMinutes() / 60;
  const open = await db.staffHoraire.findMany({
    where: { sortie: null, notified: false },
    include: { staff: { include: { assignments: true } }, logement: true },
  });
  for (const h of open) {
    const assignment = h.staff.assignments.find((a) => a.logementId === h.logementId);
    const endHour = assignment?.endHour ?? 18;
    if (nowHour > endHour + 0.75) {
      await db.staffHoraire.update({ where: { id: h.id }, data: { notified: true } });
      await notifyUsers({
        userIds: await memberUserIdsOfLogement(h.logementId),
        title: "Personnel : dépassement d'horaire",
        body: `${h.staff.name} est toujours présent dans ${h.logement.name} à ${now.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })} alors que le service autorisé se termine à ${endHour}h.`,
        type: "STAFF",
      });
    }
  }
}
