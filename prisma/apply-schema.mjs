// Applique le schéma SQL généré au build (prisma/schema.sql) sur la base existante.
// Idempotent, additif et résilient, en 3 phases :
//   1. CREATE TABLE IF NOT EXISTS (tables manquantes) — statement par statement :
//      une table à jour ne peut plus faire échouer la création des suivantes.
//   2. ALTER TABLE ADD COLUMN pour les colonnes manquantes des tables existantes
//      (ex. User.passwordHash sur une base créée avant la connexion email).
//      Colonnes NOT NULL sans défaut ignorées : SQLite ne permet pas de les
//      ajouter sans réécrire la table (cas non concerné par l'évolution actuelle).
//   3. CREATE INDEX IF NOT EXISTS en dernier (best effort) — une index sur une
//      table préexistante au vieux schéma ne doit JAMAIS interrompre la sync
//      (c'était la cause de l'absence de passwordHash en production Docker).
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

// Découpe le script en statements individuels (les commentaires "--" de prisma
// sont retirés ; aucun trigger dans le SQL généré, le split sur ";" est sûr).
function splitStatements(sqlText) {
  return sqlText
    .split(";")
    .map((block) =>
      block
        .split("\n")
        .filter((line) => !line.trim().startsWith("--"))
        .join("\n")
        .trim()
    )
    .filter((st) => st.length > 0);
}

function statementKind(st) {
  if (/^CREATE TABLE/i.test(st)) return "table";
  if (/^CREATE (UNIQUE )?INDEX/i.test(st)) return "index";
  return "other";
}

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

  const statements = splitStatements(sql);
  const tables = statements.filter((st) => statementKind(st) === "table");
  const indexes = statements.filter((st) => statementKind(st) === "index");
  const others = statements.filter((st) => statementKind(st) === "other");

  // Phase 1 : tables manquantes (chaque statement isolé — un échec n'empêche
  // pas les suivants) + autres statements non-index.
  let createdTables = 0;
  let failedTables = 0;
  for (const st of [...tables, ...others]) {
    try {
      db.exec(st + ";");
      if (statementKind(st) === "table") createdTables++;
    } catch (e) {
      // La table existe déjà avec un schéma incompatible : les colonnes
      // manquantes sont complétées en phase 2, on ne bloque rien.
      failedTables++;
      console.warn(`[schema] Table ignorée (${e.message.split("\n")[0]}): ${st.slice(0, 60)}…`);
    }
  }

  // Phase 2 : colonnes manquantes sur les tables existantes.
  // SQLite refuse ALTER TABLE ADD COLUMN avec un default non constant
  // (CURRENT_TIMESTAMP etc.) : "Cannot add a column with non-constant
  // default". On réécrit ces defaults en constante — les nouveaux
  // enregistrements reçoivent la valeur côté Prisma Client (@default(now())
  // est appliqué par le client à l'INSERT), la constante ne sert qu'aux
  // lignes préexistantes. Chaque colonne est isolée par try/catch : une
  // colonne impossible ne doit JAMAIS avorter la synchronisation des autres.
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
  let failedCols = 0;
  for (const [table, cols] of Object.entries(spec)) {
    if (!existing.has(table)) continue; // table créée en phase 1, déjà complète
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
      // Defaults non constants → constante (SQLite limite ALTER ADD COLUMN)
      const fixedDef = def.replace(
        /DEFAULT\s+(CURRENT_TIMESTAMP|CURRENT_DATE|CURRENT_TIME)/gi,
        "DEFAULT '1970-01-01 00:00:00'"
      );
      try {
        db.exec(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${fixedDef}`);
        console.log(`[schema] Colonne ajoutée: ${table}.${name}`);
        addedCols++;
      } catch (e) {
        failedCols++;
        console.warn(`[schema] Colonne ignorée ${table}.${name} (${e.message.split("\n")[0]})`);
      }
    }
  }

  // Phase 3 : index en dernier — après l'ajout des colonnes, les index sur les
  // tables préexistantes deviennent créables. Best effort : un échec est
  // journalisé mais n'interrompt jamais la synchronisation.
  let createdIndexes = 0;
  let failedIndexes = 0;
  for (const st of indexes) {
    try {
      db.exec(st + ";");
      createdIndexes++;
    } catch (e) {
      failedIndexes++;
      console.warn(`[schema] Index ignoré (${e.message.split("\n")[0]}): ${st.slice(0, 70)}…`);
    }
  }

  db.close();
  console.log(
    `[schema] Schéma appliqué sur ${dbPath} — ${createdTables} table(s) créée(s), ` +
      `${addedCols} colonne(s) ajoutée(s), ${createdIndexes} index (échecs non bloquants: ` +
      `${failedTables} table(s), ${failedCols} colonne(s), ${failedIndexes} index)`
  );
} catch (err) {
  console.error("[schema] Erreur:", err.message);
  process.exit(1);
}
