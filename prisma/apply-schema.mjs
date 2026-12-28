// Applique le schéma SQL généré au build (prisma/schema.sql) sur la base existante.
// Idempotent et additif uniquement :
//   1. CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS (tables manquantes)
//   2. ALTER TABLE ADD COLUMN pour les colonnes manquantes de tables existantes
//      (colonnes NOT NULL sans défaut ignorées : SQLite ne permet pas de les ajouter
//       sans réécrire la table — cas non concerné par l'évolution actuelle du schéma).
// Utilise node:sqlite — aucune dépendance externe.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, existsSync } from "node:fs";

const url = process.env.DATABASE_URL || "file:/app/data/smartone.db";
const dbPath = url.replace(/^file:/, "").replace(/^file:\/\/\//, "");

if (!existsSync(dbPath)) {
  console.log("[schema] Base absente, rien à appliquer:", dbPath);
  process.exit(0);
}

const sqlPath = process.env.SCHEMA_SQL_PATH || "/app/prisma/schema.sql";
const sql = readFileSync(sqlPath, "utf8");

// Parse les blocs CREATE TABLE du script : { table: [{ name, def }] }
function parseColumns(sqlText) {
  const out = {};
  const re = /CREATE TABLE (?:IF NOT EXISTS )?"([^"]+)" \(([\s\S]*?)\);/g;
  let m;
  while ((m = re.exec(sqlText)) !== null) {
    const table = m[1];
    const cols = [];
    const lines = m[2].split("\n");
    for (const raw of lines) {
      const line = raw.trim().replace(/,$/, "");
      if (!line) continue;
      const cm = line.match(/^"([^"]+)"\s+([A-Z]+.*)$/i);
      if (!cm) continue; // ligne CONSTRAINT — ignorée
      cols.push({ name: cm[1], def: cm[2] });
    }
    out[table] = cols;
  }
  return out;
}

try {
  const db = new DatabaseSync(dbPath);

  // 1. Tables et index manquants
  db.exec(sql);

  // 2. Colonnes manquantes sur les tables existantes
  const spec = parseColumns(sql);
  const existing = new Set(
    db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_prisma%'"
      )
      .all()
      .map((r) => r.name)
  );

  let addedCols = 0;
  for (const [table, cols] of Object.entries(spec)) {
    if (!existing.has(table)) continue; // table créée à l'étape 1, déjà complète
    const present = new Set(
      db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name)
    );
    for (const { name, def } of cols) {
      if (present.has(name)) continue;
      // NOT NULL sans DEFAULT impossible en ALTER ADD COLUMN sur table non vide
      if (/NOT NULL/i.test(def) && !/DEFAULT/i.test(def)) {
        console.warn(`[schema] IGNORÉ ${table}.${name} (NOT NULL sans défaut, ajout manuel requis)`);
        continue;
      }
      db.exec(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${def}`);
      console.log(`[schema] Colonne ajoutée: ${table}.${name}`);
      addedCols++;
    }
  }

  db.close();
  console.log(`[schema] Schéma appliqué sur ${dbPath} (${addedCols} colonne(s) ajoutée(s))`);
} catch (err) {
  console.error("[schema] Erreur:", err.message);
  process.exit(1);
}
