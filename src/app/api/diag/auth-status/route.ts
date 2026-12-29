import { db } from "@/lib/db";
import { jsonOk } from "@/lib/api";
import { existsSync } from "fs";

/**
 * DIAGNOSTIC TEMPORAIRE (lecture seule, aucune donnée sensible) :
 * état réel de la base vue par le conteneur — compteurs et booléens.
 * Endpoint à retirer après résolution du problème de connexion démo.
 */
export async function GET() {
  const dbUrl = process.env.DATABASE_URL ?? "(non définie)";
  const safePath = dbUrl.replace(/^file:/, "").replace(/^file:\/\//, "");

  let userCols: string[] = [];
  try {
    const rows = await db.$queryRawUnsafe<{ name: string }[]>(`PRAGMA table_info("User")`);
    userCols = rows.map((r) => r.name);
  } catch (e) {
    return jsonOk({ fatal: "PRAGMA échoué", error: String(e).slice(0, 200) });
  }

  let totalUsers = -1;
  let withPassword = -1;
  let withEmail = -1;
  let residences = -1;
  try {
    totalUsers = await db.user.count();
    withPassword = await db.user.count({ where: { passwordHash: { not: null } } });
    withEmail = await db.user.count({ where: { email: { not: null } } });
    residences = await db.residence.count();
  } catch (e) {
    return jsonOk({ userCols, fatal: "counts échoué", error: String(e).slice(0, 200) });
  }

  const demoAccounts: Record<string, { exists: boolean; hasEmail: boolean; hasPasswordHash: boolean }> = {};
  const demoPhones: Record<string, string> = {
    admin: "+221770000000",
    syndic: "+221771234567",
    gardien: "+221775550000",
    resident: "+221776000000",
  };
  for (const [label, phone] of Object.entries(demoPhones)) {
    try {
      const u = await db.user.findUnique({ where: { phone } });
      demoAccounts[label] = {
        exists: Boolean(u),
        hasEmail: Boolean(u?.email),
        hasPasswordHash: Boolean(u?.passwordHash),
      };
    } catch {
      demoAccounts[label] = { exists: false, hasEmail: false, hasPasswordHash: false };
    }
  }

  return jsonOk({
    nodeEnv: process.env.NODE_ENV,
    dbConfigured: process.env.DATABASE_URL ? "oui" : "NON",
    dbPath: safePath.split("/").slice(-2).join("/"),
    dataFileExists: existsSync(safePath),
    seedDefaultsPresent: existsSync("/app/app-defaults/seed.db"),
    otpDevFallback: process.env.OTP_DEV_FALLBACK === "true",
    userCols,
    totalUsers,
    withPassword,
    withEmail,
    residences,
    demoAccounts,
  });
}
