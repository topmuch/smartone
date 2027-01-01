import { db } from "@/lib/db";
import { notifyUsers, memberUserIdsOfLogement, staffUserIdsOfResidence } from "@/lib/notify";
import { isModuleActive } from "@/core/modules";
import { residenceOrgKey } from "@/core/modules-catalog";
import { FACTURE_TYPE_LABELS } from "@/lib/constants";
import { dateStr, minutesNow } from "@/lib/amenities";
import { sendWhatsApp, isWhatsAppConfigured } from "@/lib/whatsapp";
import { isPushConfigured } from "@/lib/push";
import { generateCommandeCode } from "@/lib/qr";
import { sweepSchoolAlerts } from "@/core/school";
import { sweepCameleon } from "@/core/cameleon";
import { sweepBusinessAlerts } from "@/core/business";

const SWEEP_KEY = "main";
const SWEEP_INTERVAL_MS = 55_000;

/**
 * Planificateur « lazy » : exécuté à chaque chargement clé des panneaux,
 * throttlé à une exécution par minute via la table SweepState.
 * Traite : rappels réservations (30 min avant), relances factures (J-3 / J / J+5),
 * expiration des petites annonces, dépassements d'horaire du personnel,
 * commandes récurrentes marketplace, véhicule inconnu stationné > 2h, fin des séjours locatifs,
 * alertes Smart School (élève non arrivé à l'heure configurée),
 * alertes Smart Business (boutique toujours fermée, absence de pointage).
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
    processRecurringCommandes(now),
    unknownVehicleCheck(now),
    sejourLifecycle(now),
    sweepBusinessAlerts(now),
    sweepSchoolAlerts(now), // Smart School : alerte « élève non arrivé » (best-effort, try/catch interne)
    sweepCameleon(now), // Smart School : caméléon + veilles de fermeture (best-effort, try/catch interne)
    sweepTrash(now), // Corbeille : purge définitive après 30 jours (écoles + comptes)
  ]);
}

/** Corbeille — purge définitive après 30 jours : écoles supprimées (données
 *  élève/classes/comptes, scans conservés pour l'audit) et comptes
 *  enseignant/gardien en corbeille. Best-effort, jamais bloquant. */
async function sweepTrash(now: Date): Promise<void> {
  try {
    const limite = new Date(now.getTime() - 30 * 86_400_000);

    // Écoles : purge définitive au-delà de 30 jours en corbeille.
    const ecoles = await db.organisation.findMany({
      where: { type: "SCHOOL", deletedAt: { lt: limite } },
      select: { id: true, name: true },
    });
    for (const org of ecoles) {
      try {
        const eleves = await db.eleve.findMany({ where: { organisationId: org.id }, select: { id: true } });
        const eleveIds = eleves.map((e) => e.id);
        await db.$transaction([
          db.tuteur.deleteMany({ where: { eleveId: { in: eleveIds } } }),
          db.personneAutorisee.deleteMany({ where: { eleveId: { in: eleveIds } } }),
          db.declarationAbsence.deleteMany({ where: { eleveId: { in: eleveIds } } }),
          db.alerteNonArrive.deleteMany({ where: { organisationId: org.id } }),
          db.abonnementCantine.deleteMany({ where: { eleveId: { in: eleveIds } } }),
          db.affectationBus.deleteMany({ where: { eleveId: { in: eleveIds } } }),
          db.eleve.deleteMany({ where: { organisationId: org.id } }),
          db.unite.deleteMany({ where: { organisationId: org.id } }),
          db.membreOrganisation.deleteMany({ where: { organisationId: org.id } }),
          db.anneeScolaire.deleteMany({ where: { organisationId: org.id } }),
          db.bus.deleteMany({ where: { organisationId: org.id } }),
          db.organisation.delete({ where: { id: org.id } }),
        ]);
        console.log(`[sweep] Corbeille : école « ${org.name} » purgée définitivement.`);
      } catch (e) {
        console.error(`[sweep] Purge école ${org.name} échouée:`, e);
      }
    }

    // Comptes enseignant/gardien en corbeille : purge des comptes sans lien.
    const comptes = await db.user.findMany({
      where: { deletedAt: { lt: limite } },
      select: { id: true, name: true },
      take: 50,
    });
    for (const u of comptes) {
      try {
        const [tuteurs, logements, orgs] = await Promise.all([
          db.tuteur.count({ where: { userId: u.id } }),
          db.logementMember.count({ where: { userId: u.id } }),
          db.membreOrganisation.count({ where: { userId: u.id } }),
        ]);
        if (tuteurs === 0 && logements === 0 && orgs === 0) {
          await db.$transaction([
            db.session.deleteMany({ where: { userId: u.id } }),
            db.pushSubscription.deleteMany({ where: { userId: u.id } }),
            db.user.delete({ where: { id: u.id } }),
          ]);
          console.log(`[sweep] Corbeille : compte « ${u.name} » purgé définitivement.`);
        } else {
          // Toujours rattaché ailleurs : simple désactivation, pas de suppression.
          await db.user.update({ where: { id: u.id }, data: { blocked: true } });
        }
      } catch (e) {
        console.error(`[sweep] Purge compte ${u.name} échouée:`, e);
      }
    }
  } catch (e) {
    console.error("[sweep] Corbeille échouée:", e);
  }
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
      // Module « Espaces communs » désactivé → plus de rappel (données intactes).
      if (!(await isModuleActive(residenceOrgKey(r.espace.residenceId), "espaces"))) continue;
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
    // Module « Factures & charges » désactivé → plus de relances (factures conservées).
    if (!(await isModuleActive(residenceOrgKey(f.residenceId), "factures"))) continue;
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
    // Module « Petites annonces » désactivé → expiration silencieuse (données conservées).
    if (!(await isModuleActive(residenceOrgKey(c.residenceId), "classifieds"))) {
      await db.classified.update({ where: { id: c.id }, data: { statut: "EXPIRED" } });
      continue;
    }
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
      // Module « Personnel de maison » désactivé → plus d'alerte horaire.
      if (!(await isModuleActive(residenceOrgKey(h.logement.residenceId), "personnel"))) continue;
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

/** Commandes récurrentes (marketplace) : à l'heure programmée, génère la commande à confirmer. */
async function processRecurringCommandes(now: Date) {
  const due = await db.commandeRecurrente.findMany({
    where: { active: true, nextRunAt: { lte: now } },
    include: { logement: true, boutique: true },
  });
  for (const r of due) {
    // Module « Marketplace » désactivé → commandes récurrentes en pause.
    if (!(await isModuleActive(residenceOrgKey(r.logement.residenceId), "marketplace"))) continue;
    // Marque d'abord le prochain run pour éviter les doublons en cas d'erreur métier
    const nextRunAt = nextRunFor(r.jours, r.heure, now);
    await db.commandeRecurrente.update({ where: { id: r.id }, data: { nextRunAt } });

    const items = JSON.parse(r.items || "[]") as { produitId?: string | null; name: string; price: number; qty: number }[];
    if (items.length === 0) continue;
    const rate = Math.min(0.10, Math.max(0.05, r.boutique.commissionRate));
    const total = items.reduce((s, l) => s + l.price * l.qty, 0);
    const commission = Math.round(total * rate);
    const token = generateCommandeCode();

    const commande = await db.commande.create({
      data: {
        residenceId: r.logement.residenceId,
        logementId: r.logementId,
        boutiqueId: r.boutiqueId,
        userId: r.userId,
        statut: "A_CONFIRMER",
        total,
        commission,
        deliveryQrToken: token,
        recurrentId: r.id,
      },
    });
    await db.commandeLigne.createMany({
      data: items.map((l) => ({ commandeId: commande.id, produitId: l.produitId ?? null, name: l.name, price: l.price, qty: l.qty })),
    });
    await db.commandeRecurrente.update({ where: { id: r.id }, data: { lastCommandeId: commande.id } });
    await notifyUsers({
      userIds: await memberUserIdsOfLogement(r.logementId),
      title: "Commande récurrente prête",
      body: `Votre commande récurrente (${items.map((l) => `${l.qty}× ${l.name}`).join(", ")}) chez ${r.boutique.name} est prête à être payée : ${total.toLocaleString("fr-FR")} FCFA en 1 tap (Wave / Orange Money / espèces) depuis l'onglet Marketplace.`,
      type: "MARKETPLACE",
      push: true,
    });
  }
}

/** Prochaine exécution d'une commande récurrente selon les jours/heures programmés. */
function nextRunFor(jours: string, heure: number, now: Date): Date {
  const daySet = new Set(jours.split(",").map((n) => Number(n.trim())).filter((n) => n >= 1 && n <= 7));
  for (let add = 1; add <= 8; add++) {
    const d = new Date(now.getTime() + add * 86_400_000);
    const dow = d.getUTCDay() === 0 ? 7 : d.getUTCDay(); // 1 = lundi
    if (!daySet.has(dow)) continue;
    d.setUTCHours(heure, 0, 0, 0);
    if (d.getTime() > now.getTime()) return d;
  }
  const fallback = new Date(now.getTime() + 24 * 3_600_000);
  fallback.setUTCHours(heure, 0, 0, 0);
  return fallback;
}

/** Alerte véhicule inconnu stationné depuis plus de 2h dans la résidence. */
const VEHICULE_INCONNU_ALERT_MS = 2 * 3_600_000;
async function unknownVehicleCheck(now: Date) {
  const alerts = await db.securiteEvenement.findMany({
    where: { type: "VEHICULE_INCONNU", statut: "ALERTE", detail: { not: { contains: "[2h-notifiée]" } }, createdAt: { lt: new Date(now.getTime() - VEHICULE_INCONNU_ALERT_MS) } },
    take: 20,
  });
  for (const alerte of alerts) {
    // Module « Sécurité avancée » désactivé → alerte véhicule en pause (SOS et
    // visiteurs refusés, eux, restent toujours notifiés — alertes critiques).
    if (!(await isModuleActive(residenceOrgKey(alerte.residenceId), "securite"))) continue;
    await db.securiteEvenement.update({
      where: { id: alerte.id },
      data: { detail: `${alerte.detail ?? ""} [2h-notifiée]` },
    });
    await notifyUsers({
      userIds: await staffUserIdsOfResidence(alerte.residenceId),
      title: "Véhicule inconnu stationné depuis plus de 2h",
      body: `Le véhicule ${alerte.plate ?? "plaque inconnue"} (${alerte.position ?? "zone non précisée"}) est stationné dans la résidence depuis plus de 2 heures. Vérifiez et gérez depuis le module Sécurité du syndic.`,
      type: "SECURITY",
      push: true,
    });
  }
}

/** Séjours locatifs : passage EN_COURS au début, TERMINE + révocation du QR à la fin. */
async function sejourLifecycle(now: Date) {
  const today = now.toISOString().slice(0, 10);

  const starting = await db.sejour.findMany({ where: { statut: "A_VENIR", startDate: { lte: today } }, include: { logement: true } });
  for (const s of starting) {
    // Module « Locations » désactivé → cycle de séjour silencieux.
    if (!(await isModuleActive(residenceOrgKey(s.logement.residenceId), "locations"))) {
      await db.sejour.update({ where: { id: s.id }, data: { statut: "EN_COURS" } });
      continue;
    }
    await db.sejour.update({ where: { id: s.id }, data: { statut: "EN_COURS" } });
    await notifyUsers({
      userIds: [s.ownerUserId],
      title: `Séjour démarré : ${s.locataireName}`,
      body: `Le séjour de ${s.locataireName} dans ${s.logement.name} est en cours (jusqu'au ${s.endDate}). Tous les QR d'accès temporaires sont actifs jusqu'à la fin du séjour.`,
      type: "RESERVATION", // point 6 : événement ordinaire de location → historique, pas d'alerte rouge
      push: true,
    });
  }

  const ending = await db.sejour.findMany({ where: { statut: "EN_COURS", endDate: { lt: today } }, include: { logement: true } });
  for (const s of ending) {
    await db.sejour.update({ where: { id: s.id }, data: { statut: "TERMINE" } });
    if (s.invitationId) {
      await db.invitation.update({ where: { id: s.invitationId }, data: { status: "EXPIRED" } }).catch(() => undefined);
    }
    await notifyUsers({
      userIds: [s.ownerUserId],
      title: `Séjour terminé : ${s.locataireName}`,
      body: `Le séjour de ${s.locataireName} dans ${s.logement.name} est terminé (${s.endDate}). Tous les accès temporaires (QR entrée, piscine, wifi partagé) ont expiré automatiquement. Réalisez l'état des lieux de sortie et réservez le ménage depuis l'onglet Locations.`,
      type: "RESERVATION", // point 6 : événement ordinaire de location → historique, pas d'alerte rouge
      push: true,
    });
  }
}
