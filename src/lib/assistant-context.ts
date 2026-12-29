import { db } from "@/lib/db";
import { dateStr, minutesNow } from "@/lib/amenities";

/**
 * Contexte réel d'un résident pour l'assistant IA et le résumé du matin.
 * Toutes les données proviennent de la base : rien d'inventé.
 */
export type ResidentContext = {
  userId: string;
  userName: string;
  residenceId: string;
  residenceName: string;
  logementIds: string[];
  logementNames: string[];
  presence: { name: string; status: string }[];
  factures: { id: string; label: string | null; type: string; mois: string; montant: number; statut: string; dateEcheance: Date }[];
  reservationsToday: { espace: string; startMin: number; endMin: number; date: string }[];
  coursToday: { prestataire: string; startMin: number; date: string }[];
  evenementsProches: { title: string; date: string; location: string }[];
  derniereAnnonce: { title: string; createdAt: string } | null;
};

export async function resolveUserContext(userId: string): Promise<ResidentContext> {
  const user = await db.user.findUnique({ where: { id: userId } });
  if (!user) throw new Error("Utilisateur introuvable.");

  const memberships = await db.logementMember.findMany({
    where: { userId },
    include: { logement: { include: { residence: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  const main = memberships[0];
  if (!main) throw new Error("Aucun logement rattaché.");

  const logementIds = memberships.map((m) => m.logementId);
  const today = dateStr();
  const nowMin = minutesNow();

  const [members, factures, reservations, cours, evenements, annonces] = await Promise.all([
    db.logementMember.findMany({ where: { logementId: main.logementId }, include: { user: true } }),
    db.facture.findMany({ where: { logementId: { in: logementIds } }, orderBy: { dateEcheance: "asc" } }),
    db.reservation.findMany({
      where: { logementId: { in: logementIds }, statut: { in: ["CONFIRMED", "USED"] } },
      include: { espace: true },
      orderBy: [{ date: "asc" }, { startMin: "asc" }],
      take: 12,
    }),
    db.coursReservation.findMany({
      where: { logementId: { in: logementIds }, statut: { in: ["CONFIRMED"] } },
      include: { prestataire: true },
      orderBy: [{ date: "asc" }, { startMin: "asc" }],
      take: 10,
    }),
    db.evenement.findMany({
      where: { residenceId: main.logement.residenceId, statut: "ACTIVE", date: { gte: today } },
      orderBy: [{ date: "asc" }, { startMin: "asc" }],
      take: 3,
    }),
    db.announcement.findMany({ where: { residenceId: main.logement.residenceId }, orderBy: [{ pinned: "desc" }, { createdAt: "desc" }], take: 1 }),
  ]);

  const scans = await db.scan.findMany({
    where: { logementId: main.logementId, userId: { not: null }, createdAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) }, result: "AUTHORIZED" },
    orderBy: { createdAt: "desc" },
  });

  return {
    userId,
    userName: user.name,
    residenceId: main.logement.residenceId,
    residenceName: main.logement.residence.name,
    logementIds,
    logementNames: memberships.map((m) => m.logement.name),
    presence: members.map((m) => {
      const last = scans.find((s) => s.userId === m.userId);
      return { name: m.user.name, status: last ? (last.direction === "ENTRY" ? "à la maison" : "sorti") : "inconnu" };
    }),
    factures: factures.map((f) => ({ id: f.id, label: f.label, type: f.type, mois: f.mois, montant: f.montant, statut: f.statut, dateEcheance: f.dateEcheance })),
    reservationsToday: reservations
      .filter((r) => r.date === today && r.endMin > nowMin)
      .map((r) => ({ espace: r.espace.name, startMin: r.startMin, endMin: r.endMin, date: r.date })),
    coursToday: cours
      .filter((c) => c.date === today && c.endMin > nowMin)
      .map((c) => ({ prestataire: c.prestataire.name, startMin: c.startMin, date: c.date })),
    evenementsProches: evenements.map((e) => ({ title: e.title, date: e.date, location: e.location })),
    derniereAnnonce: annonces[0] ? { title: annonces[0].title, createdAt: annonces[0].createdAt.toISOString() } : null,
  };
}
