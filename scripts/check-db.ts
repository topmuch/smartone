import { PrismaClient } from "@prisma/client";

const db = new PrismaClient();

async function main() {
  const invs = await db.invitation.findMany({
    take: 10,
    orderBy: { createdAt: "desc" },
    select: { guestName: true, qrCode: true, status: true, type: true, usedCount: true, maxUses: true },
  });
  console.log(JSON.stringify(invs, null, 1));
  const scans = await db.scan.count();
  console.log("scans total:", scans);
  await db.$disconnect();
}

main();
