/** Nettoyage de l'employé de test créé pour valider les jours autorisés. */
import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const employe = await db.employe.findFirst({
    where: { user: { name: "TEST PERMISSION" } },
    include: { user: true },
  });
  if (!employe) {
    console.log("Aucun employé TEST PERMISSION — rien à nettoyer.");
    return;
  }
  await db.lignePaie.deleteMany({ where: { employeId: employe.id } });
  await db.indisponibiliteEmploye.deleteMany({ where: { employeId: employe.id } });
  await db.affectationEmploye.deleteMany({ where: { employeId: employe.id } });
  await db.employe.delete({ where: { id: employe.id } });
  await db.membreOrganisation.deleteMany({ where: { userId: employe.userId, organisationId: employe.organisationId } });
  await db.session.deleteMany({ where: { userId: employe.userId } });
  await db.notification.deleteMany({ where: { userId: employe.userId } });
  await db.user.delete({ where: { id: employe.userId } });
  console.log("TEST PERMISSION supprimé (employé, compte, indisponibilités, lignes de paie).");
  await db.$disconnect();
}

/** Supprime un compte orphelin créé par un test partiellement interrompu. */
async function nettoyerUserOrphelin(email: string) {
  const user = await db.user.findUnique({ where: { email } });
  if (!user) return;
  await db.membreOrganisation.deleteMany({ where: { userId: user.id } });
  await db.session.deleteMany({ where: { userId: user.id } });
  await db.notification.deleteMany({ where: { userId: user.id } });
  await db.user.delete({ where: { id: user.id } });
  console.log(`Compte orphelin ${email} supprimé.`);
}

async function run() {
  await nettoyerUserOrphelin("test.permission@smartone.pro");
  await main();
}

run().catch(async (e) => {
  console.error((e as Error).message);
  await db.$disconnect();
  process.exit(1);
});
