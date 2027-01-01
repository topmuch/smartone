// Bascule la démo entre « jour de fermeture » et « journée normale » :
// retire / restaure les fermetures couvrant aujourd'hui (vacances de Noël +
// Jour de l'an 2027-01-01). Usage : bun run scripts/toggle-fermeture.ts off|on
import { PrismaClient } from "@prisma/client";
import { readFileSync, writeFileSync } from "fs";

const db = new PrismaClient();
const S = JSON.parse(readFileSync("/tmp/school-demo.json", "utf8"));
const action = process.argv[2] ?? "off";

const backupFile = "/tmp/fermetures-backup.json";

if (action === "off") {
  const rows = await db.jourFermeture.findMany({
    where: { organisationId: S.orgId, startDate: { lte: "2027-01-01" }, endDate: { gte: "2027-01-01" } },
  });
  writeFileSync(backupFile, JSON.stringify(rows, null, 2));
  await db.jourFermeture.deleteMany({
    where: { id: { in: rows.map((r) => r.id) } },
  });
  console.log(`Fermetures retirées pour aujourd'hui : ${rows.map((r) => r.label).join(", ")}`);
} else {
  const rows = JSON.parse(readFileSync(backupFile, "utf8"));
  for (const r of rows) {
    const exists = await db.jourFermeture.findFirst({ where: { organisationId: S.orgId, label: r.label, startDate: r.startDate }, select: { id: true } });
    if (!exists) {
      await db.jourFermeture.create({
        data: { organisationId: S.orgId, type: r.type, label: r.label, startDate: r.startDate, endDate: r.endDate, createdByUserId: r.createdByUserId },
      });
    }
  }
  console.log("Fermetures restaurées :", rows.map((r: { label: string }) => r.label).join(", "));
}
await db.$disconnect();
