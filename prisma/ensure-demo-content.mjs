/**
 * Bootstrap idempotent du contenu des 6 nouveaux modules pour les bases EXISTANTES
 * (volumes Coolify déjà provisionnés avant l'ajout de ces modules).
 * Exécuté par docker-entrypoint.sh à chaque démarrage :
 * n'insère QUE si les tables sont vides — n'écrase jamais les données réelles des résidents.
 *   Maison intelligente : 6 appareils par logement
 *   Marketplace : 5 boutiques partenaires + 20 produits + 1 commande récurrente démo
 *   Communauté : 4 événements à venir + 3 groupes + 1 sondage du syndic
 *   Sécurité : véhicules des logements de démonstration
 *   Gestion locative : 2 séjours (en cours / à venir) avec QR temporaires
 */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

function daysAhead(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d;
}
function atTime(base, hours, minutes = 0) {
  const d = new Date(base);
  d.setHours(hours, minutes, 0, 0);
  return d;
}
function rand(prefix) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
}
function dateStr(d) {
  return d.toISOString().slice(0, 10);
}

const DEVICE_DEFAULTS = [
  { type: "PORTE", name: "Porte principale", state: "VERROUILLEE" },
  { type: "PORTAIL", name: "Portail d'entrée", state: "FERME" },
  { type: "ALARME", name: "Alarme villa", state: "DESACTIVEE" },
  { type: "CAMERA", name: "Caméra d'entrée", state: "EN_LIGNE" },
  { type: "CLIM", name: "Climatisation salon", state: "ETEINTE" },
  { type: "EAU", name: "Vanne d'eau générale", state: "OUVERTE" },
];

async function main() {
  const residences = await db.residence.findMany();
  const almadies = residences.find((r) => r.neighborhood === "Almadies") ?? residences[0];
  if (!almadies) {
    console.log("[demo-content] aucune résidence — rien à initialiser");
    return;
  }

  // ── Maison intelligente : 6 appareils par logement sans appareils (toutes résidences) ──
  const allLogements = await db.logement.findMany();
  let devicesCreated = 0;
  for (const logement of allLogements) {
    const existing = await db.maisonDevice.count({ where: { logementId: logement.id } });
    if (existing > 0) continue;
    await db.maisonDevice.createMany({
      data: DEVICE_DEFAULTS.map((d) => ({ logementId: logement.id, name: d.name, type: d.type, state: d.state })),
    });
    devicesCreated += DEVICE_DEFAULTS.length;
  }
  console.log(`[demo-content] maison : ${devicesCreated} appareil(s) créé(s)`);
  const logements = allLogements.filter((l) => l.residenceId === almadies.id);

  // ── Marketplace : boutiques + produits si aucune boutique ──
  const boutiqueCount = await db.boutique.count({ where: { residenceId: almadies.id } });
  if (boutiqueCount === 0) {
    const superette = await db.boutique.create({
      data: { residenceId: almadies.id, name: "Supérette Almadies Center", category: "SUPERETTE", phone: "+221338203455", address: "Route de Ngor, face pharmacie", commissionRate: 0.07 },
    });
    const boulangerie = await db.boutique.create({
      data: { residenceId: almadies.id, name: "Boulangerie Le Fournil", category: "BOULANGERIE", phone: "+221338204410", address: "Route des Almadies, corniche", commissionRate: 0.06 },
    });
    const boucherie = await db.boutique.create({
      data: { residenceId: almadies.id, name: "Boucherie Ba", category: "BOUCHERIE", phone: "+221775520118", address: "Marché des Almadies, allée 2", commissionRate: 0.08 },
    });
    const poissonnerie = await db.boutique.create({
      data: { residenceId: almadies.id, name: "Poissonnerie Soumbédioune Frais", category: "POISSONNERIE", phone: "+221774330920", address: "Route de Ngor, après rond-point", commissionRate: 0.08 },
    });
    const pharmacieShop = await db.boutique.create({
      data: { residenceId: almadies.id, name: "Pharmacie du Littoral", category: "PHARMACIE", phone: "+221338203322", address: "Route de la Corniche, Almadies", commissionRate: 0.05 },
    });
    await db.produit.createMany({
      data: [
        { boutiqueId: superette.id, name: "Riz brisé 25 kg", price: 12500, unit: "sac", stock: 20 },
        { boutiqueId: superette.id, name: "Lait frais 1 L", price: 1200, unit: "brique", stock: 40 },
        { boutiqueId: superette.id, name: "Huile végétale 5 L", price: 6500, unit: "bidon", stock: 15 },
        { boutiqueId: superette.id, name: "Eau Cristine 1,5 L (pack 6)", price: 2100, unit: "pack", stock: 30 },
        { boutiqueId: superette.id, name: "Œufs frais (plateau 30)", price: 3000, unit: "plateau", stock: 12 },
        { boutiqueId: superette.id, name: "Café Nescafé 100 g", price: 3500, unit: "pot", stock: 10 },
        { boutiqueId: boulangerie.id, name: "Baguette tradition", price: 250, unit: "pièce", stock: 60 },
        { boutiqueId: boulangerie.id, name: "Pain complet", price: 400, unit: "pièce", stock: 25 },
        { boutiqueId: boulangerie.id, name: "Croissant", price: 600, unit: "pièce", stock: 30 },
        { boutiqueId: boulangerie.id, name: "Pain de mie", price: 1500, unit: "paquet", stock: 14 },
        { boutiqueId: boucherie.id, name: "Bœuf de brousse", price: 5500, unit: "kg", stock: 18 },
        { boutiqueId: boucherie.id, name: "Poulet fermier", price: 4500, unit: "pièce", stock: 10 },
        { boutiqueId: boucherie.id, name: "Mouton", price: 6500, unit: "kg", stock: 12 },
        { boutiqueId: poissonnerie.id, name: "Thiof", price: 8000, unit: "kg", stock: 8 },
        { boutiqueId: poissonnerie.id, name: "Capitaine", price: 6000, unit: "kg", stock: 10 },
        { boutiqueId: poissonnerie.id, name: "Sardines", price: 2500, unit: "kg", stock: 20 },
        { boutiqueId: poissonnerie.id, name: "Crevettes roses", price: 12000, unit: "kg", stock: 6 },
        { boutiqueId: pharmacieShop.id, name: "Paracétamol 500 mg (16 cp)", price: 1500, unit: "boîte", stock: 40 },
        { boutiqueId: pharmacieShop.id, name: "Sirop vitamines enfant", price: 3500, unit: "flacon", stock: 20 },
        { boutiqueId: pharmacieShop.id, name: "Gel hydroalcoolique 250 ml", price: 2000, unit: "flacon", stock: 25 },
      ],
    });
    console.log("[demo-content] marketplace : 5 boutiques + 20 produits créés");

    // Commande récurrente démo "Pain + lait tous les matins à 7h" — résident principal démo
    const awa = await db.user.findUnique({ where: { email: "resident@smartone.pro" } });
    const villa12 = logements.find((l) => l.name === "Villa 12");
    if (awa && villa12) {
      const baguette = await db.produit.findFirst({ where: { boutiqueId: boulangerie.id, name: "Baguette tradition" } });
      const lait = await db.produit.findFirst({ where: { boutiqueId: superette.id, name: "Lait frais 1 L" } });
      const nextRun = atTime(daysAhead(1), 7);
      await db.commandeRecurrente.create({
        data: {
          logementId: villa12.id,
          boutiqueId: boulangerie.id,
          userId: awa.id,
          items: JSON.stringify([
            { produitId: baguette?.id ?? null, name: "Baguette tradition", price: 250, qty: 2 },
            { produitId: lait?.id ?? null, name: "Lait frais 1 L", price: 1200, qty: 1 },
          ]),
          heure: 7,
          jours: "1,2,3,4,5,6,7",
          nextRunAt: nextRun,
        },
      });
      console.log("[demo-content] commande récurrente pain + lait créée (7h)");
    }
  }

  // ── Communauté : événements si aucun ──
  const eventCount = await db.evenement.count({ where: { residenceId: almadies.id } });
  const manager = await db.user.findFirst({ where: { residenceId: almadies.id, role: "MANAGER" } });
  if (eventCount === 0 && manager) {
    const created = [];
    const defs = [
      { title: "Fête des voisins", description: "Grillades et jus offerts par le syndic. Apportez une spécialité à partager ! Musique live à partir de 19h.", category: "FETE", location: "Espace vert central", day: 3, startMin: 17 * 60, endMin: 22 * 60, capacity: null },
      { title: "Tournoi de tennis de la résidence", description: "Tournoi en double, niveau libre. Raquettes fournies. Inscription par logement, 16 places.", category: "SPORT", location: "Cour de tennis", day: 6, startMin: 16 * 60, endMin: 19 * 60, capacity: 16 },
      { title: "Yoga piscine", description: "Séance de yoga au bord de la piscine avec coach diplômée. Tapis fournis, apportez de l'eau.", category: "YOGA", location: "Piscine centrale", day: 2, startMin: 7 * 60, endMin: 8 * 60, capacity: 15 },
      { title: "Vide-grenier des résidents", description: "Vendez ce qui dort dans votre garage. Emplacement 2x2 m offert, inscrivez-vous à la guérite.", category: "VIDE_GRENIER", location: "Parking visiteurs", day: 12, startMin: 9 * 60, endMin: 14 * 60, capacity: null },
    ];
    for (const d of defs) {
      created.push(
        await db.evenement.create({
          data: {
            residenceId: almadies.id,
            createdBy: manager.id,
            title: d.title,
            description: d.description,
            category: d.category,
            location: d.location,
            date: dateStr(daysAhead(d.day)),
            startMin: d.startMin,
            endMin: d.endMin,
            capacity: d.capacity,
            qrToken: rand("EVT"),
          },
        })
      );
    }
    // Inscriptions de démonstration sur la fête des voisins
    const demoMembers = await db.logementMember.findMany({
      where: { logement: { residenceId: almadies.id } },
      include: { user: true },
      take: 12,
    });
    let inscriptions = 0;
    for (const m of demoMembers) {
      if (!m.user.email) continue;
      const exists = await db.evenementInscription.findUnique({
        where: { evenementId_userId: { evenementId: created[0].id, userId: m.user.id } },
      });
      if (exists) continue;
      try {
        await db.evenementInscription.create({
          data: { evenementId: created[0].id, userId: m.user.id, logementId: m.logementId, qrCode: rand("EVR") },
        });
        inscriptions++;
      } catch {
        // QR dupliqué : ignore
      }
    }
    console.log(`[demo-content] communauté : 4 événements créés, ${inscriptions} inscription(s)`);

    // Groupes
    const groupCount = await db.groupe.count({ where: { residenceId: almadies.id } });
    if (groupCount === 0) {
      const karim = await db.user.findUnique({ where: { email: "karim.diallo@smartone.pro" } });
      const awa = await db.user.findUnique({ where: { email: "resident@smartone.pro" } });
      const sophie = await db.user.findUnique({ where: { email: "sophie.martin@smartone.pro" } });
      const creator = karim ?? manager;
      const grpFoot = await db.groupe.create({
        data: { residenceId: almadies.id, name: "Foot du dimanche", theme: "SPORT", description: "Match amical chaque dimanche 10h au stade Lat Dior. Tous niveaux.", createdBy: creator.id },
      });
      const grpMamans = await db.groupe.create({
        data: { residenceId: almadies.id, name: "Mamans de la résidence", theme: "MAMANS", description: "Entraide entre mamans : nounous recommandées, covoiturage école.", createdBy: (awa ?? manager).id },
      });
      const grpRunning = await db.groupe.create({
        data: { residenceId: almadies.id, name: "Running Almadies", theme: "RUNNING", description: "Sortie running mardi et jeudi 6h, corniche des Almadies. Tous niveaux.", createdBy: (sophie ?? manager).id },
      });
      const memberships = [
        { groupId: grpFoot.id, userId: creator.id, role: "ADMIN" },
        ...(karim ? [{ groupId: grpMamans.id, userId: karim.id, role: "MEMBRE" }] : []),
        ...(awa ? [{ groupId: grpMamans.id, userId: awa.id, role: "ADMIN" }] : []),
        ...(sophie ? [{ groupId: grpRunning.id, userId: sophie.id, role: "ADMIN" }] : []),
      ];
      for (const gm of memberships) {
        await db.groupeMembre.createMany({ data: [gm], skipDuplicates: true }).catch(() => undefined);
      }
      console.log("[demo-content] 3 groupes créés");
    }

    // Sondage du syndic
    const pollCount = await db.sondage.count({ where: { residenceId: almadies.id } });
    if (pollCount === 0) {
      await db.sondage.create({
        data: {
          residenceId: almadies.id,
          createdBy: manager.id,
          question: "On repeint le hall en blanc ou beige ?",
          options: JSON.stringify(["Blanc", "Beige", "Terracotta"]),
          closesAt: daysAhead(5),
        },
      });
      console.log("[demo-content] sondage du syndic créé");
    }
  }

  // ── Sécurité : véhicules de démonstration si aucun ──
  const vehiculeCount = await db.vehicule.count({ where: { residenceId: almadies.id } });
  if (vehiculeCount === 0) {
    const pairs = [
      { email: "resident@smartone.pro", logement: "Villa 12", plate: "DK-4412-AB", model: "Toyota Land Cruiser", color: "Blanc" },
      { email: "omar.ndiaye@smartone.pro", logement: "Villa 12", plate: "DK-8177-CD", model: "Hyundai Tucson", color: "Noir" },
      { email: "karim.diallo@smartone.pro", logement: "Villa 7", plate: "DK-2390-CD", model: "Peugeot 3008", color: "Gris" },
      { email: "sophie.martin@smartone.pro", logement: "Villa 21", plate: "DK-5634-EF", model: "Mercedes Classe A", color: "Argent" },
    ];
    let created = 0;
    for (const p of pairs) {
      const user = await db.user.findUnique({ where: { email: p.email } });
      const logement = logements.find((l) => l.name === p.logement);
      if (!user || !logement) continue;
      try {
        await db.vehicule.create({
          data: { residenceId: almadies.id, logementId: logement.id, userId: user.id, plate: p.plate, model: p.model, color: p.color },
        });
        created++;
      } catch {
        // plaque déjà présente : ignore
      }
    }
    console.log(`[demo-content] véhicules : ${created} créé(s)`);
  }

  // ── Gestion locative : séjours de démonstration si aucun ──
  const sejourCount = await db.sejour.count({ where: { residenceId: almadies.id } });
  if (sejourCount === 0) {
    const owners = [
      { email: "sophie.martin@smartone.pro", logement: "Villa 21", locataire: "Claire Dubois", phone: "+33780123456", start: -1, end: 4, persons: 3, wifi: "Almadies-Guest-2026", caution: 100000 },
      { email: "karim.diallo@smartone.pro", logement: "Villa 7", locataire: "Thierno Diaw", phone: "+221779990011", start: 7, end: 12, persons: 2, wifi: "Villa7-Wifi", caution: 50000 },
    ];
    let created = 0;
    for (const o of owners) {
      const owner = await db.user.findUnique({ where: { email: o.email } });
      const logement = logements.find((l) => l.name === o.logement);
      if (!owner || !logement) continue;
      const startDate = dateStr(daysAhead(o.start));
      const endDate = dateStr(daysAhead(o.end));
      const invitation = await db.invitation.create({
        data: {
          logementId: logement.id,
          guestName: `${o.locataire} (locataire)`,
          qrCode: rand("INV"),
          type: "GUEST",
          startAt: atTime(daysAhead(o.start), 12),
          endAt: atTime(daysAhead(o.end), 12),
          maxUses: 9999,
          note: "Séjour locataire — accès complet (entrée, villa, piscine) jusqu'à la fin du séjour",
        },
      });
      await db.sejour.create({
        data: {
          residenceId: almadies.id,
          logementId: logement.id,
          ownerUserId: owner.id,
          locataireName: o.locataire,
          locatairePhone: o.phone,
          startDate,
          endDate,
          persons: o.persons,
          wifiCode: o.wifi,
          caution: o.caution,
          statut: o.start <= 0 ? "EN_COURS" : "A_VENIR",
          invitationId: invitation.id,
        },
      });
      created++;
    }
    console.log(`[demo-content] séjours locatifs : ${created} créé(s)`);
  }

  // ── Logements : complète propriétaire / adresse des logements de démonstration ──
  // Idempotent : ne touche QUE les logements de démo dont ownerName+ownerPhone+address sont tous vides.
  const OWNER_FALLBACKS = [
    { name: "Villa 12", ownerName: "Awa Ndiaye", ownerPhone: "+221776000000", ownerEmail: "resident@smartone.pro", address: "Villa 12, allée des Baobabs, Almadies" },
    { name: "Villa 7", ownerName: "Karim Diallo", ownerPhone: "+221777000000", ownerEmail: "karim.diallo@smartone.pro", address: "Villa 7, allée des Baobabs, Almadies" },
    { name: "Villa 21", ownerName: "Sophie Martin", ownerPhone: "+221776500000", ownerEmail: "sophie.martin@smartone.pro", address: "Villa 21, impasse des Flamants, Almadies" },
    { name: "Appartement A3", ownerName: "Moussa Sarr", ownerPhone: "+221779000000", ownerEmail: "moussa.sarr@smartone.pro", address: "Résidence Almadies 2000, bâtiment A, appartement 3" },
    { name: "Villa Alba", ownerName: "Alioune Badara", ownerPhone: "+221778000000", ownerEmail: "alioune.badara@smartone.pro", address: "Villa Alba, route de Ngor, lot 12" },
    { name: "Appartement B2", ownerName: "Ndèye Fall", ownerPhone: "+221779000001", ownerEmail: "ndeye.fall@smartone.pro", address: "Résidence Ngor Les Pins, bâtiment B, appartement 2" },
  ];
  let ownersCompleted = 0;
  for (const fb of OWNER_FALLBACKS) {
    const logement = allLogements.find((l) => l.name === fb.name);
    if (!logement) continue;
    if (!logement.ownerName && !logement.ownerPhone && !logement.address) {
      await db.logement.update({
        where: { id: logement.id },
        data: { ownerName: fb.ownerName, ownerPhone: fb.ownerPhone, ownerEmail: fb.ownerEmail, address: fb.address },
      });
      ownersCompleted++;
    }
    // Accès principal manquant → rattachement du compte propriétaire (créé au besoin).
    const primaryCount = await db.logementMember.count({ where: { logementId: logement.id, isPrimary: true } });
    if (primaryCount === 0) {
      let ownerUser = await db.user.findUnique({ where: { phone: fb.ownerPhone } });
      if (!ownerUser) {
        const emailTaken = await db.user.findUnique({ where: { email: fb.ownerEmail } });
        ownerUser = emailTaken
          ?? (await db.user.create({
              data: {
                phone: fb.ownerPhone,
                name: fb.ownerName,
                email: fb.ownerEmail,
                civility: fb.ownerName === "Awa Ndiaye" || fb.ownerName === "Sophie Martin" || fb.ownerName === "Ndèye Fall" ? "MME" : "MR",
                role: "RESIDENT",
                isVerified: true,
              },
            }));
      }
      await db.logementMember.create({
        data: { userId: ownerUser.id, logementId: logement.id, type: "RESIDENT", isPrimary: true },
      });
      ownersCompleted++;
    }
  }
  if (ownersCompleted > 0) console.log(`[demo-content] logements complétés (propriétaire + accès) : ${ownersCompleted}`);

  console.log("[demo-content] terminé");
}

main()
  .catch((e) => {
    console.error("[demo-content] ERREUR:", e?.message ?? e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());
