// Seed des données de démo pour les 7 nouveaux modules (idempotent).
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const almadies = await db.residence.findFirst({ where: { neighborhood: { contains: "Almadies" } } });
  if (!almadies) {
    console.log("Résidence Almadies introuvable — seed ignoré");
    return;
  }

  // ── Espaces communs ──
  const espacesData = [
    { name: "Piscine", icon: "Waves", capacity: 2, openHour: 8, closeHour: 21, slotMinutes: 120 },
    { name: "Tennis", icon: "Dumbbell", capacity: 1, openHour: 7, closeHour: 22, slotMinutes: 90 },
    { name: "Salle de sport", icon: "Dumbbell", capacity: 4, openHour: 6, closeHour: 22, slotMinutes: 120 },
    { name: "Salle de fête", icon: "PartyPopper", capacity: 1, openHour: 18, closeHour: 23, slotMinutes: 300 },
  ];
  for (const e of espacesData) {
    const exists = await db.espace.findFirst({ where: { residenceId: almadies.id, name: e.name } });
    if (!exists) await db.espace.create({ data: { residenceId: almadies.id, ...e } });
  }

  // ── Logements & membres pour les démos ──
  const awa = await db.user.findFirst({ where: { phone: { contains: "776000000" } } });
  const villa12 = awa
    ? await db.logementMember.findFirst({ where: { userId: awa.id }, include: { logement: true } })
    : null;
  const logementId = villa12?.logement.id;
  const residenceId = almadies.id;

  // ── Personnel de maison ──
  if (logementId && awa) {
    const staffExists = await db.staffMember.findFirst({ where: { residenceId, name: "Fatou Sow" } });
    if (!staffExists) {
      await db.staffMember.create({
        data: {
          residenceId,
          ownerLogementId: logementId,
          name: "Fatou Sow",
          phone: "+221776001001",
          type: "NOUNOU",
          qrCode: `STAFF-DEMO1A`,
          assignments: { create: { logementId, days: "1,2,3,4,5", startHour: 8, endHour: 18 } },
        },
      });
    }
    const staff2 = await db.staffMember.findFirst({ where: { residenceId, name: "Moussa Diagne" } });
    if (!staff2) {
      await db.staffMember.create({
        data: {
          residenceId,
          ownerLogementId: logementId,
          name: "Moussa Diagne",
          phone: "+221776001002",
          type: "CHAUFFEUR",
          qrCode: "STAFF-DEMO2B",
          assignments: { create: { logementId, days: "1,2,3,4,5,6", startHour: 7, endHour: 19 } },
        },
      });
    }
  }

  // ── Petites annonces ──
  if (logementId && awa) {
    const ad = await db.classified.findFirst({ where: { titre: { contains: "Vélo d'appartement" } } });
    if (!ad) {
      await db.classified.create({
        data: {
          residenceId,
          logementId,
          authorId: awa.id,
          categorie: "VENTE",
          titre: "Vélo d'appartement presque neuf",
          description: "Très peu utilisé, acheté il y a 6 mois. Parfait pour rester en forme à la maison. À récupérer sur place à la Villa 12.",
          prix: 45000,
          photos: "[]",
          expiresAt: new Date(Date.now() + 14 * 86400000),
        },
      });
    }
    const ad2 = await db.classified.findFirst({ where: { titre: { contains: "Nounou recommandée" } } });
    if (!ad2) {
      await db.classified.create({
        data: {
          residenceId,
          logementId,
          authorId: awa.id,
          categorie: "NOUNOU",
          titre: "Nounou recommandée — disponible mornings",
          description: "Fatou s'occupe de nos enfants depuis 2 ans, ponctuelle et adorable. Elle cherche un complément d'heures le matin.",
          prix: null,
          photos: "[]",
          expiresAt: new Date(Date.now() + 14 * 86400000),
        },
      });
    }
  }

  // ── Cours à domicile : prestataires validés ──
  const profs = [
    { name: "M. Cheikh Fall", categories: ["MATHS", "FRANCAIS"], pricePerHour: 6000, bio: "Prof de maths au lycée, 10 ans d'expérience, du collège au terminale." },
    { name: "Mme Aïssatou Ndiaye", categories: ["ANGLAIS"], pricePerHour: 5000, bio: "Bilingue, cours d'anglais tous niveaux, enfants et adultes." },
    { name: "Coach Ousmane Bâ", categories: ["SPORT", "NATATION"], pricePerHour: 7000, bio: "Coach sportif diplômé, natation enfants, remise en forme." },
    { name: "M. Ibrahima Sarr", categories: ["PIANO"], pricePerHour: 8000, bio: "Pianiste du Conservatoire, cours à domicile tous âges." },
  ];
  for (const p of profs) {
    const exists = await db.coursPrestataire.findFirst({ where: { residenceId, name: p.name } });
    if (!exists) {
      await db.coursPrestataire.create({
        data: { residenceId, name: p.name, categories: JSON.stringify(p.categories), pricePerHour: p.pricePerHour, bio: p.bio, isValidated: true },
      });
    }
  }

  // ── Factures du mois courant (démo) ──
  const housings = await db.logement.findMany({ where: { residenceId }, select: { id: true, name: true } });
  const mois = new Date().toISOString().slice(0, 7);
  const echeance = new Date(Date.now() + 10 * 86400000);
  let i = 0;
  for (const h of housings) {
    i += 1;
    const existsCharges = await db.facture.findUnique({ where: { logementId_type_mois: { logementId: h.id, type: "CHARGES", mois } } });
    if (!existsCharges) {
      await db.facture.create({
        data: { residenceId, logementId: h.id, type: "CHARGES", mois, montant: 25000 + i * 2500, label: "Charges communes", detail: "Gardiennage, espaces verts, nettoyage des parties communes", dateEcheance: echeance },
      });
    }
  }

  console.log("Seed modules OK :");
  console.log("  - Espaces communs :", await db.espace.count({ where: { residenceId } }));
  console.log("  - Personnel :", await db.staffMember.count({ where: { residenceId } }));
  console.log("  - Annonces :", await db.classified.count({ where: { residenceId } }));
  console.log("  - Profs :", await db.coursPrestataire.count({ where: { residenceId } }));
  console.log("  - Factures mois :", await db.facture.count({ where: { residenceId, mois } }));
}

main()
  .catch(console.error)
  .finally(() => db.$disconnect());
