// Applique le schéma SQL généré au build (idempotent : CREATE TABLE IF NOT EXISTS).
// Utilise node:sqlite — aucune dépendance externe.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, existsSync } from "node:fs";

const url = process.env.DATABASE_URL || "file:/app/data/smartone.db";
const dbPath = url.replace(/^file:/, "").replace(/^file:\/\/\//, "");

if (!existsSync(dbPath)) {
  console.log("[schema] Base absente, rien à appliquer:", dbPath);
  process.exit(0);
}

const sql = readFileSync("/app/prisma/schema.sql", "utf8");
try {
  const db = new DatabaseSync(dbPath);
  db.exec(sql);
  db.close();
  console.log("[schema] Schéma appliqué (idempotent) sur", dbPath);
} catch (err) {
  console.error("[schema] Erreur:", err.message);
  process.exit(1);
}
