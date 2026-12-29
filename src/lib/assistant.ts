import { db } from "@/lib/db";
import { resolveUserContext, type ResidentContext } from "@/lib/assistant-context";
import { createReservationWithRules, availableSlotsForDate } from "@/lib/booking";
import { dateStr, minutesNow, minutesToLabel, slotsForEspace } from "@/lib/amenities";
import { llmChat, isLlmConfigured } from "@/lib/llm";

/**
 * Module 9 — Assistant IA résidence.
 * Deux niveaux réels :
 *  1. Intentions branchées en base : réservations réelles, pharmacies de garde, artisans,
 *     factures, résumé du matin, événements, commandes marketplace — actions exécutées
 *     avec les mêmes règles métier que les API (aucune donnée inventée).
 *  2. LLM réel (si LLM_API_KEY) nourri avec le contexte réel de la résidence pour les
 *     questions libres. Sans LLM configuré, message honnête + suggestions (pas de mock).
 */

export type AssistantReply = { reply: string; action?: string };

function fmtSlot(startMin: number, endMin: number) {
  return `${minutesToLabel(startMin)}-${minutesToLabel(endMin)}`;
}

function dayLabel(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}

function parseDateOffset(text: string): { offset: number; matched: boolean } {
  const t = text.toLowerCase();
  if (/\b(aujourd'hui|aujourdhui|ce soir|ce matin|now)\b/.test(t)) return { offset: 0, matched: true };
  if (/\b(demain|tomorrow)\b/.test(t)) return { offset: 1, matched: true };
  if (/\b(apr\u00e8s-demain|apres demain)\b/.test(t)) return { offset: 2, matched: true };
  return { offset: 1, matched: false }; // par défaut demain pour une demande de réservation
}

function parseHour(text: string): number | null {
  const m = text.match(/\b(\d{1,2})\s*[h:]\s*(\d{2})?\b/);
  if (!m) return null;
  const h = Number(m[1]);
  if (h < 0 || h > 23) return null;
  return h;
}

const ESPACE_KEYWORDS: { keywords: string[]; match: (name: string) => boolean }[] = [
  { keywords: ["tennis"], match: (n) => /tennis/i.test(n) },
  { keywords: ["piscine"], match: (n) => /piscine/i.test(n) },
  { keywords: ["sport", "salle de sport", "fitness", "gym"], match: (n) => /sport|fitness|gym/i.test(n) },
  { keywords: ["fête", "fete", "salle de fête", "salle des fêtes", "party"], match: (n) => /fête|fete/i.test(n) },
  { keywords: ["yoga"], match: (n) => /yoga/i.test(n) },
];

// ─────────────────────────── Intentions en base ───────────────────────────

async function handleReservationIntent(ctx: ResidentContext, text: string): Promise<AssistantReply | null> {
  if (!/\b(r[ée]serve|book)\b|réserve/i.test(text)) return null;

  const espaces = await db.espace.findMany({ where: { residenceId: ctx.residenceId, active: true } });
  const target = espaces.find((e) => ESPACE_KEYWORDS.some((k) => k.keywords.some((kw) => text.toLowerCase().includes(kw)) && k.match(e.name)));
  if (!target) {
    const list = espaces.map((e) => e.name).join(", ") || "aucun espace actif";
    return { reply: `Je n'ai pas identifié l'espace. Espaces disponibles à ${ctx.residenceName} : ${list}. Dites par exemple : « Réserve le tennis demain à 18h ».` };
  }

  const { offset } = parseDateOffset(text);
  const date = dateStr(new Date(Date.now() + offset * 86_400_000));
  const hour = parseHour(text);

  const dayReservations = await db.reservation.findMany({
    where: { espaceId: target.id, date, statut: { in: ["CONFIRMED", "USED", "WAITLIST"] } },
    select: { startMin: true, statut: true },
  });

  const slots = slotsForEspace(target);
  if (hour === null) {
    const free = availableSlotsForDate(target, dayReservations);
    return {
      reply: `Voici les créneaux disponibles pour ${target.name} le ${dayLabel(offset)} : ${free.map((s) => fmtSlot(s.startMin, s.endMin)).join(", ") || "aucun — tout est complet"}. Précisez l'heure, par exemple : « Réserve le tennis demain à 18h ».`,
    };
  }

  // Trouve le créneau contenant l'heure demandée
  const slot = slots.find((s) => hour * 60 >= s.startMin && hour * 60 < s.endMin) ?? slots.find((s) => s.startMin === hour * 60);
  if (!slot) {
    const free = availableSlotsForDate(target, dayReservations);
    return {
      reply: `${target.name} est ouvert de ${target.openHour}h à ${target.closeHour}h par créneaux de ${target.slotMinutes} min. Créneaux libres le ${dayLabel(offset)} : ${free.map((s) => fmtSlot(s.startMin, s.endMin)).join(", ") || "aucun"}.`,
    };
  }

  const already = dayReservations.some((r) => r.startMin === slot.startMin);
  if (already) {
    const free = availableSlotsForDate(target, dayReservations);
    return { reply: `Le créneau ${fmtSlot(slot.startMin, slot.endMin)} du ${dayLabel(offset)} est déjà réservé par un autre logement. Créneaux libres : ${free.map((s) => fmtSlot(s.startMin, s.endMin)).join(", ") || "aucun"}.` };
  }

  const outcome = await createReservationWithRules(ctx.userId, target.id, date, slot.startMin);
  if (outcome.ok) {
    return {
      action: "RESERVATION_CREEE",
      reply:
        outcome.statut === "CONFIRMED"
          ? `C'est fait : ${target.name} réservé le ${dayLabel(offset)} de ${fmtSlot(outcome.startMin, outcome.endMin)}. Votre QR d'accès est dans Mes réservations.`
          : `Le créneau ${fmtSlot(outcome.startMin, outcome.endMin)} du ${dayLabel(offset)} était complet : je vous ai mis en liste d'attente sur ${target.name}. Si une annulation arrive, le créneau sera automatiquement confirmé.`,
    };
  }
  return { reply: `Je n'ai pas pu réserver : ${outcome.error}` };
}

async function handlePharmacyIntent(ctx: ResidentContext, text: string): Promise<AssistantReply | null> {
  if (!/pharmacie/i.test(text)) return null;
  const pharmacies = await db.service.findMany({
    where: { category: "PHARMACY" },
    orderBy: [{ isOnDuty: "desc" }, { distanceKm: "asc" }],
  });
  void ctx;
  if (pharmacies.length === 0) return { reply: "Aucune pharmacie enregistrée pour le moment." };
  const onDuty = pharmacies.filter((p) => p.isOnDuty);
  const night = pharmacies.filter((p) => p.dutyPeriod === "NIGHT");
  const lines: string[] = [];
  if (onDuty.length > 0) {
    lines.push(`Pharmacies de garde actuelles : ${onDuty.map((p) => `${p.name} (${p.zone}, ${p.phone})`).join(" · ")}`);
  } else {
    lines.push("Aucune pharmacie de garde en ce moment.");
  }
  if (night.length > 0) lines.push(`Garde de nuit habituelle : ${night.map((p) => p.name).join(", ")}.`);
  lines.push(`Autres pharmacies proches : ${pharmacies.filter((p) => !p.isOnDuty).slice(0, 2).map((p) => `${p.name} (${p.distanceKm} km)`).join(", ")}.`);
  return { action: "PHARMACIE_GARDE", reply: lines.join(" ") };
}

async function handleArtisanIntent(text: string): Promise<AssistantReply | null> {
  const m = text.match(/plombier|électricien|electricien|serrurier|clim|artisan|menuisier|dépannage|depannage/i);
  if (!m) return null;
  const term = m[0].toLowerCase();
  const mapping: Record<string, string[]> = {
    plombier: ["Plombier"],
    électricien: ["Électricien"],
    electricien: ["Électricien"],
    serrurier: ["Serrurier"],
    clim: ["Climatisation"],
  };
  const specialties = mapping[term] ?? [];
  const artisans = await db.service.findMany({
    where: { category: "ARTISAN", available: true },
    orderBy: { rating: "desc" },
  });
  const filtered = specialties.length ? artisans.filter((a) => a.specialty && specialties.some((s) => a.specialty!.toLowerCase().includes(s.toLowerCase()))) : artisans;
  const list = (filtered.length ? filtered : artisans).slice(0, 3);
  if (list.length === 0) return { reply: "Aucun artisan disponible actuellement. Passez par la conciergerie Premium : ils trouveront un prestataire fiable." };
  return {
    action: "ARTISANS_TROUVES",
    reply: `Artisans disponibles maintenant : ${list.map((a) => `${a.name} (${a.specialty ?? "artisan"}, ${a.zone}, ${a.phone}${a.rating > 0 ? `, note ${a.rating.toFixed(1)}/5` : ""})`).join(" · ")}. Ils sont dans l'onglet Services → Artisans vérifiés pour les contacter directement.`,
  };
}

async function handleFactureIntent(ctx: ResidentContext, text: string): Promise<AssistantReply | null> {
  if (!/facture|charges|impay|à payer|a payer|montant/i.test(text)) return null;
  const unpaid = ctx.factures.filter((f) => f.statut === "UNPAID");
  if (unpaid.length === 0) return { reply: "Bonne nouvelle : aucune facture impayée sur vos logements." };
  const lines = unpaid.map((f) => `• ${f.label || f.type} ${f.mois} — ${f.montant.toLocaleString("fr-FR")} FCFA (échéance ${f.dateEcheance.toISOString().slice(0, 10)})`);
  const total = unpaid.reduce((s, f) => s + f.montant, 0);
  const prochaine = unpaid[0] ? unpaid[0].dateEcheance.toISOString().slice(0, 10) : "";
  return { action: "FACTURES_LISTEES", reply: `Vous avez ${unpaid.length} facture(s) impayée(s), total ${total.toLocaleString("fr-FR")} FCFA :\n${lines.join("\n")}.\nPayez en 1 tap avec Wave ou Orange Money depuis l'onglet Charges (prochaine échéance : ${prochaine}).` };
}

async function handleSummaryIntent(ctx: ResidentContext, text: string): Promise<AssistantReply | null> {
  if (!/r[ée]sum|bonjour|matin|journ[ée]e|quoi de neuf|news/i.test(text)) return null;
  return { action: "RESUME_MATIN", reply: buildSummaryText(ctx) };
}

async function handleEvenementIntent(ctx: ResidentContext, text: string): Promise<AssistantReply | null> {
  if (!/[ée]v[ée]nement|activit|sortie|groupe|sondage|communaut/i.test(text)) return null;
  const events = await db.evenement.findMany({
    where: { residenceId: ctx.residenceId, statut: "ACTIVE", date: { gte: dateStr() } },
    orderBy: [{ date: "asc" }, { startMin: "asc" }],
    take: 3,
    include: { inscriptions: { select: { id: true } } },
  });
  if (events.length === 0) return { reply: "Aucun événement prévu à la résidence pour l'instant. Les résidents et le syndic peuvent en créer depuis l'onglet Communauté." };
  return {
    action: "EVENEMENTS_LISTES",
    reply: `Prochains événements à ${ctx.residenceName} :\n${events.map((e) => `• ${e.title} — ${dayLabelForDate(e.date)} ${minutesToLabel(e.startMin)} à ${e.location} (${e.inscriptions.length} inscrit${e.inscriptions.length > 1 ? "s" : ""})`).join("\n")}\nInscription en 1 clic dans l'onglet Communauté, avec QR d'entrée.`,
  };
}

function dayLabelForDate(dateStrValue: string): string {
  const d = new Date(`${dateStrValue}T12:00:00Z`);
  return d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "short" });
}

async function handleCommandeIntent(ctx: ResidentContext, text: string): Promise<AssistantReply | null> {
  if (!/commande|marketplace|livraison|boutique|course/i.test(text)) return null;
  const commandes = await db.commande.findMany({
    where: { logementId: { in: ctx.logementIds } },
    orderBy: { createdAt: "desc" },
    take: 3,
    include: { boutique: { select: { name: true } } },
  });
  if (commandes.length === 0) {
    return { reply: "Vous n'avez pas de commande en cours. La Marketplace de la résidence propose supérette, boulangerie, boucherie, poissonnerie et pharmacie — livraison à la villa, paiement Wave/OM." };
  }
  return {
    action: "COMMANDES_LISTEES",
    reply: `Vos dernières commandes :\n${commandes.map((c) => `• ${c.boutique.name} — ${c.total.toLocaleString("fr-FR")} FCFA (${c.statut.replaceAll("_", " ").toLowerCase()})`).join("\n")}\nSuivi et QR livreur dans l'onglet Marketplace.`,
  };
}

// ─────────────────────────── Résumé du matin ───────────────────────────

function buildSummaryText(ctx: ResidentContext): string {
  const lines: string[] = [`Bonjour ${ctx.userName.split(" ")[0]} !`];
  if (ctx.coursToday.length > 0) {
    lines.push(`Cours aujourd'hui : ${ctx.coursToday.map((c) => `${c.prestataire} à ${minutesToLabel(c.startMin)}`).join(", ")}.`);
  }
  if (ctx.reservationsToday.length > 0) {
    lines.push(`Réservations du jour : ${ctx.reservationsToday.map((r) => `${r.espace} à ${minutesToLabel(r.startMin)}`).join(", ")}.`);
  }
  const dueSoon = ctx.factures.filter((f) => f.statut === "UNPAID");
  if (dueSoon.length > 0) {
    const total = dueSoon.reduce((s, f) => s + f.montant, 0);
    const echeance = dueSoon[0]?.dateEcheance.toISOString().slice(0, 10) ?? "";
    lines.push(`${dueSoon.length} facture(s) à régler (${total.toLocaleString("fr-FR")} FCFA) — prochaine échéance ${echeance}.`);
  }
  if (ctx.evenementsProches.length > 0) {
    lines.push(`À venir : ${ctx.evenementsProches.map((e) => `${e.title} (${dayLabelForDate(e.date)})`).join(", ")}.`);
  }
  if (ctx.derniereAnnonce) {
    lines.push(`Annonce du syndic : « ${ctx.derniereAnnonce.title} ».`);
  }
  if (lines.length === 1) {
    lines.push("Votre journée est libre : aucune réservation, cours ni facture en attente. Profitez de la piscine !");
  }
  return lines.join(" ");
}

export async function morningSummaryFor(userId: string): Promise<string> {
  const ctx = await resolveUserContext(userId);
  return buildSummaryText(ctx);
}

// ─────────────────────────── Entrée principale ───────────────────────────

const SYSTEM_PROMPT = `Tu es l'assistant IA officiel de SmartOne, une app de résidences sécurisées de luxe à Dakar (Sénégal).
Tu réponds en français, en 3 phrases maximum, de manière chaleureuse et efficace.
Tu ne connais QUE la résidence de l'utilisateur via le contexte JSON fourni : ne jamais inventer de réservation, facture, prix ou événement qui n'y figure pas.
Si le contexte ne contient pas l'information, dis honnêtement que tu ne la possèdes pas et propose l'onglet correspondant de l'app.
Monnaie : FCFA. Exemples de questions : pharmacie de garde, réservation tennis, plombier disponible, résumé de la journée.`;

export async function handleAssistantMessage(userId: string, message: string): Promise<AssistantReply> {
  const ctx = await resolveUserContext(userId);

  const handlers = [
    handleSummaryIntent(ctx, message),
    handleReservationIntent(ctx, message),
    handlePharmacyIntent(ctx, message),
    handleArtisanIntent(message),
    handleFactureIntent(ctx, message),
    handleEvenementIntent(ctx, message),
    handleCommandeIntent(ctx, message),
  ];
  for (const pending of handlers) {
    const result = await pending;
    if (result) return result;
  }

  // Question libre → LLM réel nourri avec le contexte réel
  if (isLlmConfigured()) {
    const result = await llmChat([
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: `Contexte réel de la résidence (JSON) :\n${JSON.stringify(buildLlmContext(ctx))}\n\nQuestion du résident : ${message}` },
    ], { maxTokens: 400 });
    if (result.ok) return { reply: result.content };
    return { reply: `Je n'ai pas réussi à joindre l'IA (${result.error}). Les services de la résidence restent accessibles : réservations, charges, marketplace, événements, SOS.` };
  }

  return {
    reply:
      "Je gère les actions de la résidence : réserver un espace (dites « réserve le tennis demain à 18h »), pharmacies de garde, trouver un artisan, vos factures, événements et commandes. Pour les questions libres, l'administrateur doit configurer la clé LLM_API_KEY sur le serveur — je préfère vous le dire franchement plutôt que d'inventer une réponse.",
  };
}

function buildLlmContext(ctx: ResidentContext) {
  return {
    residence: ctx.residenceName,
    logement: ctx.logementNames,
    user: ctx.userName,
    dateDuJour: dateStr(),
    heuresActuelles: `${minutesNow()} min`,
    facturesImpayees: ctx.factures.filter((f) => f.statut === "UNPAID").map((f) => ({ label: f.label || f.type, mois: f.mois, montant: f.montant, echeance: f.dateEcheance.toISOString().slice(0, 10) })),
    reservationsAujourdhui: ctx.reservationsToday,
    coursAujourdui: ctx.coursToday,
    evenementsProches: ctx.evenementsProches,
    derniereAnnonce: ctx.derniereAnnonce,
    membresPresent: ctx.presence,
  };
}
