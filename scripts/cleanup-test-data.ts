import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const items = await db.shoppingItem.deleteMany({
    where: { name: { startsWith: "Test" } },
  });
  console.log("shoppingItems supprimés:", items.count);
  const anns = await db.announcement.deleteMany({
    where: { title: { startsWith: "Test" } },
  });
  console.log("annonces supprimées:", anns.count);
  const res = await db.residence.deleteMany({
    where: { OR: [{ name: { startsWith: "Test" } }, { name: { contains: "Test Intégration" } }] },
  });
  console.log("résidences supprimées:", res.count);
  const invs = await db.invitation.deleteMany({
    where: { guestName: { startsWith: "Test" } },
  });
  console.log("invitations supprimées:", invs.count);
  await db.logement.updateMany({ data: { absenceActive: false } });
  console.log("mode absent désactivé partout");
  await db.$disconnect();
}

main();
