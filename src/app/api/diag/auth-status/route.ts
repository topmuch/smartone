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
    liveTables: await liveTables(),
    probe: await probeRoutes(),
    repair: await repairColumns(),
  });
}

async function liveTables(): Promise<string[]> {
  try {
    const rows = await db.$queryRawUnsafe<{ name: string }[]>(
      `SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_prisma%' ORDER BY name`
    );
    return rows.map((r) => r.name);
  } catch {
    return [];
  }
}

/** Sonde les requêtes exactes des routes qui renvoient 500 en production. */
async function probeRoutes(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  try {
    await db.payment.findMany({ take: 1, orderBy: { createdAt: "desc" } });
    out.payment_orderBy_createdAt = "OK";
  } catch (e) {
    out.payment_orderBy_createdAt = String(e).slice(0, 160);
  }
  try {
    await db.facture.findMany({
      take: 1,
      include: { logement: { select: { name: true } }, payments: { orderBy: { createdAt: "desc" } } },
    });
    out.facture_include_payments = "OK";
  } catch (e) {
    out.facture_include_payments = String(e).slice(0, 160);
  }
  try {
    await db.coursPrestataire.findMany({ take: 1 });
    out.coursPrestataire = "OK";
  } catch (e) {
    out.coursPrestataire = String(e).slice(0, 160);
  }
  try {
    await db.coursPack.findMany({ take: 1 });
    out.coursPack = "OK";
  } catch (e) {
    out.coursPack = String(e).slice(0, 160);
  }
  try {
    await db.coursReservation.findMany({ take: 1 });
    out.coursReservation = "OK";
  } catch (e) {
    out.coursReservation = String(e).slice(0, 160);
  }
  return out;
}

/**
 * Réparation rapportée : pour chaque colonne attendue (schéma.sql du build)
 * absente de la base, tente l'ALTER TABLE ADD COLUMN et journalise le résultat.
 * Additif et idempotent — identique à apply-schema phase 2 mais avec capture
 * d'erreur par colonne pour identifier celle qui fait avorter la phase.
 */
async function repairColumns(): Promise<Record<string, string>> {
  const sqlPath = process.env.SCHEMA_SQL_PATH || "/app/prisma/schema.sql";
  if (!existsSync(sqlPath)) return { erreur: `schema.sql introuvable: ${sqlPath}` };
  const { readFileSync } = await import("fs");
  const sql = readFileSync(sqlPath, "utf8");

  // Parse des blocs CREATE TABLE (même regex que apply-schema.mjs)
  const out: Record<string, string> = {};
  const re = /CREATE TABLE (?:IF NOT EXISTS )?"([^"]+)" \(([\s\S]*?)\);/g;
  let m: RegExpExecArray | null;
  const existingTables = new Set(
    (
      await db.$queryRawUnsafe<{ name: string }[]>(
        `SELECT name FROM sqlite_master WHERE type='table'`
      )
    ).map((r) => r.name)
  );
  while ((m = re.exec(sql)) !== null) {
    const table = m[1];
    const body = m[2];
    if (!table || !body) continue;
    if (!existingTables.has(table)) continue; // la table sera (déjà) créée complète
    const present = new Set(
      (await db.$queryRawUnsafe<{ name: string }[]>(`PRAGMA table_info("${table}")`)).map((c) => c.name)
    );
    for (const raw of body.split("\n")) {
      const line = raw.trim().replace(/,$/, "");
      if (!line) continue;
      const cm = line.match(/^"([^"]+)"\s+([A-Z]+.*)$/i);
      if (!cm || !cm[1] || !cm[2]) continue;
      const colName = cm[1];
      const colDef = cm[2];
      if (present.has(colName)) continue;
      try {
        await db.$queryRawUnsafe(`ALTER TABLE "${table}" ADD COLUMN "${colName}" ${colDef}`);
        out[`${table}.${colName}`] = "AJOUTÉ";
      } catch (e) {
        out[`${table}.${colName}`] = `ÉCHEC: ${String(e).replace(/\n/g, " ").slice(0, 180)}`;
      }
    }
  }
  return out;
}
