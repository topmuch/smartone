/**
 * Exécute le seed UNIQUEMENT si la base est vide (premier démarrage).
 * Sinon, les données existantes sont conservées.
 */
const { PrismaClient } = require("@prisma/client");

const db = new PrismaClient();

db.user
  .count()
  .then(async (count) => {
    if (count > 0) {
      console.log(`Base déjà initialisée (${count} utilisateurs) — seed ignoré.`);
      await db.$disconnect();
      return;
    }
    console.log("Base vide — injection des données de démonstration SmartOne…");
    require("./dist/seed.js");
    await db.$disconnect();
  })
  .catch(async (e) => {
    console.error("Erreur seed-runner:", e);
    await db.$disconnect();
    process.exit(1);
  });
