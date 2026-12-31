// Applique le schéma SQL généré au build (prisma/schema.sql) sur la base existante.
// Idempotent, additif et résilient, en 4 phases : 1 tables, 2 colonnes, 2.5 réparation
// des contraintes NOT NULL obsolètes, 3 index.
//   1. CREATE TABLE IF NOT EXISTS (tables manquantes) — statement par statement :
//      une table à jour ne peut plus faire échouer la création des suivantes.
//   2. ALTER TABLE ADD COLUMN pour les colonnes manquantes des tables existantes
//      (ex. User.passwordHash sur une base créée avant la connexion email).
//      Colonnes NOT NULL sans défaut ignorées : SQLite ne permet pas de les
//      ajouter sans réécrire la table (cas non concerné par l'évolution actuelle).
//   2.5 Réparation des contraintes NOT NULL obsolètes : une colonne devenue
//      nullable dans le schéma actuel mais NOT NULL dans une base créée par une
//      ancienne version (ex. Payment.factureId, requis à l'origine puis nullable
//      depuis les paiements CASH marketplace) échappe à la phase 2 — la colonne
//      existe déjà — et fait échouer chaque INSERT avec null (Prisma P2011
//      "Null constraint violation"). Réparation standard SQLite : nouvelle table
//      avec la DDL du schéma courant, recopie des données, suppression de
//      l'ancienne, renommage — dans une transaction par table. Les index de la
//      table reconstruite sont recréés en phase 3.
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

  // Phase 0 : renommage de l'ancienne table de scan "Scan" → "scan_legacy".
  // SQLite compare les noms de table SANS sensibilité de casse : la nouvelle
  // table unifiée "scans" (les 3 produits) entrerait en collision avec l'ex-
  // istante "Scan". Le code Prisma existant (db.scan) reste inchangé via @@map.
  // Le renommage DOIT précéder la phase 1, sinon CREATE TABLE scan_legacy
  // créerait une table vide et bloquerait le renommage.
  try {
    const tbls = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((r) => r.name.toLowerCase());
    if (tbls.includes("scan") && !tbls.includes("scan_legacy")) {
      db.exec(`ALTER TABLE "Scan" RENAME TO "scan_legacy"`);
      console.log("[schema] Table Scan renommée → scan_legacy (journal unifié scans)");
    }
  } catch (e) {
    console.warn(`[schema] Phase 0 renommage ignoré (${e.message.split("\n")[0]})`);
  }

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
      // NOT NULL sans DEFAULT : impossible en ALTER ADD COLUMN sur table non
      // vide. On ajoute la colonne avec une constante par défaut — Prisma
      // Client (@updatedAt / champs requis) remplit la valeur à chaque écriture.
      if (/NOT NULL/i.test(def) && !/DEFAULT/i.test(def)) {
        const relaxed = def.replace(/NOT NULL/i, "DEFAULT '1970-01-01 00:00:00'");
        try {
          db.exec(`ALTER TABLE "${table}" ADD COLUMN "${name}" ${relaxed}`);
          console.log(`[schema] Colonne ajoutée (défaut constant): ${table}.${name}`);
          addedCols++;
          continue;
        } catch (e2) {
          console.warn(`[schema] IGNORÉ ${table}.${name} (NOT NULL sans défaut, ajout manuel requis)`);
          continue;
        }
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

  // Phase 2.5 : réparation des contraintes NOT NULL obsolètes.
  // Compare, pour chaque colonne du schéma actuel, la nullabilité attendue
  // (présence de "NOT NULL" dans la DDL générée) avec la nullabilité réelle
  // de la base (PRAGMA table_info). Tout écart (nullable attendu vs NOT NULL
  // réel) rend la table incompatible avec Prisma Client : chaque INSERT avec
  // null échoue (P2011). La table est reconstruite avec la DDL actuelle et
  // ses données recopiées — jamais abandonnées.
  let repairedTables = 0;
  let failedRepairs = 0;
  const repairs = [];
  try {
    const ddlMap = {};
    for (const st of tables) {
      const m = st.match(/CREATE TABLE (?:IF NOT EXISTS )?"([^"]+)"/i);
      if (m) ddlMap[m[1]] = st.replace(/CREATE TABLE IF NOT EXISTS /i, "CREATE TABLE ");
    }
    // node:sqlite active les clés étrangères par défaut : OFF pendant la
    // reconstruction (DROP + RENAME), ON pour le contrôle final.
    db.exec("PRAGMA foreign_keys = OFF");
    for (const [table, cols] of Object.entries(spec)) {
      if (!existing.has(table)) continue; // table neuve : déjà conforme
      const ddl = ddlMap[table];
      if (!ddl) continue; // pas de DDL exploitable — rien à réparer ici
      const stale = [];
      let info = [];
      try {
        info = db.prepare(`PRAGMA table_info("${table}")`).all();
      } catch {
        continue;
      }
      const actual = new Map(info.map((c) => [c.name, c.notnull === 1]));
      for (const { name, def } of cols) {
        const requiredInSchema = /NOT NULL/i.test(def);
        if (!requiredInSchema && actual.get(name) === true) stale.push(name);
      }
      if (stale.length === 0) continue;
      const repairName = `__repair_${table}`;
      const colList = cols.map((c) => `"${c.name}"`).join(", ");
      const repairDdl = ddl.replace(
        new RegExp(`CREATE TABLE "${table}"`, "i"),
        `CREATE TABLE "${repairName}"`
      );
      db.exec("BEGIN");
      try {
        db.exec(repairDdl);
        db.exec(`INSERT INTO "${repairName}" (${colList}) SELECT ${colList} FROM "${table}"`);
        db.exec(`DROP TABLE "${table}"`);
        db.exec(`ALTER TABLE "${repairName}" RENAME TO "${table}"`);
        db.exec("COMMIT");
        repairedTables++;
        repairs.push(table);
        console.log(`[schema] Table réparée (NOT NULL obsolètes → nullable): ${table} (${stale.join(", ")})`);
      } catch (e) {
        try { db.exec("ROLLBACK"); } catch {}
        failedRepairs++;
        console.warn(`[schema] Réparation ignorée ${table} (${e.message.split("\n")[0]})`);
      }
    }
    db.exec("PRAGMA foreign_keys = ON");
    const fkViolations = db.prepare("PRAGMA foreign_key_check").all();
    for (const v of fkViolations) {
      console.warn(`[schema] Violation de clé étrangère détectée: ${v.table} → ${v.parent} (rowid ${v.rowid})`);
    }
  } catch (e) {
    failedRepairs++;
    console.warn(`[schema] Phase 2.5 ignorée (${e.message.split("\n")[0]})`);
  }

  // Phase 2.7 (supprimée) : l'ancienne duplication residences → organisations CITE
  // + logements → unites + rôles → membres_organisation créait DEUX vérités pour
  // Smart Cité. Depuis l'architecture « contextes étanches » :
  //   - Smart Cité   : Residence / Logement / User.residenceId + LogementMember
  //     (aucune organisation CITE n'est plus créée ; les lignes historiques
  //     éventuelles restent inoffensives — jamais lues) ;
  //   - Smart School / Smart Business : Organisation + Unite + MembreOrganisation ;
  //   - le journal unifié "scans" est alimenté par School/Business uniquement,
  //     le journal cité vit dans scan_legacy.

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
      `${addedCols} colonne(s) ajoutée(s), ${repairedTables} table(s) réparée(s), ` +
      `${createdIndexes} index ` +
      `(échecs non bloquants: ${failedTables} table(s), ${failedCols} colonne(s), ` +
      `${failedRepairs} réparation(s), ${failedIndexes} index)`
  );
} catch (err) {
  console.error("[schema] Erreur:", err.message);
  process.exit(1);
}
