// Test de la migration multi-organisations sur une base "ancienne version".
// Crée une DB avec le schéma git HEAD + des données réalistes, puis compare
// avant/après l'exécution de prisma/apply-schema.mjs.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, existsSync, unlinkSync } from "node:fs";
import { execFileSync } from "node:child_process";

const DB = "/tmp/test-old.db";
if (existsSync(DB)) unlinkSync(DB);

const db = new DatabaseSync(DB);
db.exec(readFileSync("/tmp/old-schema.sql", "utf8"));
db.exec("PRAGMA foreign_keys = ON");

// Données réalistes (une résidence, 2 logements, 4 users, 1 membre, 3 scans)
db.exec(`INSERT INTO "Residence" (id, name, neighborhood, address, joinCode, status, createdAt)
  VALUES ('res_1', 'Résidence Almadies', 'Almadies', 'Rue des Almadies, Dakar', 'JOIN-ALM', 'ACTIVE', '2026-11-01T08:00:00.000Z')`);
db.exec(`INSERT INTO "Logement" (id, residenceId, name, type, qrHouseCode, ownerName, ownerPhone, createdAt)
  VALUES ('log_1', 'res_1', 'Villa 12', 'VILLA', 'HOUSE-AAA111', 'Awa Ndiaye', '+221776000000', '2026-11-01T08:05:00.000Z')`);
db.exec(`INSERT INTO "Logement" (id, residenceId, name, type, qrHouseCode, ownerName, ownerPhone, latitude, longitude, bookingBlockedUntil, createdAt)
  VALUES ('log_2', 'res_1', 'Villa 14', 'VILLA', 'HOUSE-BBB222', 'Moussa Diop', '+221776111111', 14.74, -17.51, '2026-12-01T10:00:00.000Z', '2026-11-01T08:06:00.000Z')`);
db.exec(`INSERT INTO "User" (id, phone, name, role, residenceId, isVerified, createdAt)
  VALUES ('u_mgr', '+221771234567', 'Syndic Test', 'MANAGER', 'res_1', 1, '2026-11-01T09:00:00.000Z')`);
db.exec(`INSERT INTO "User" (id, phone, name, role, residenceId, isVerified, createdAt)
  VALUES ('u_grd', '+221775550000', 'Gardien Test', 'GUARD', 'res_1', 1, '2026-11-01T09:01:00.000Z')`);
db.exec(`INSERT INTO "User" (id, phone, name, role, isVerified, createdAt)
  VALUES ('u_admin', '+221770000000', 'Superadmin', 'SUPERADMIN', 1, '2026-11-01T09:02:00.000Z')`);
db.exec(`INSERT INTO "User" (id, phone, name, role, residenceId, isVerified, createdAt)
  VALUES ('u_awa', '+221776000000', 'Awa Ndiaye', 'RESIDENT', 'res_1', 1, '2026-11-01T09:03:00.000Z')`);
db.exec(`INSERT INTO "User" (id, phone, name, role, isVerified, createdAt)
  VALUES ('u_mari', '+221776999999', 'Marie Bassene', 'RESIDENT', 1, '2026-11-02T09:00:00.000Z')`);
db.exec(`INSERT INTO "LogementMember" (id, userId, logementId, type, isPrimary, createdAt)
  VALUES ('lm_1', 'u_awa', 'log_1', 'RESIDENT', 1, '2026-11-01T09:04:00.000Z')`);
db.exec(`INSERT INTO "LogementMember" (id, userId, logementId, type, isPrimary, createdAt)
  VALUES ('lm_2', 'u_mari', 'log_1', 'CONJOINT', 0, '2026-11-02T09:01:00.000Z')`);
const scans = [
  ['sc_1', 'log_1', 'u_awa', null, 'Awa Ndiaye', 'MEMBER', 'ENTRY', 'AUTHORIZED', 'u_grd', 'Gardien Test', '2026-12-20T08:12:00.000Z'],
  ['sc_2', 'log_1', 'u_awa', null, 'Awa Ndiaye', 'MEMBER', 'EXIT', 'AUTHORIZED', 'u_grd', 'Gardien Test', '2026-12-20T18:40:00.000Z'],
  ['sc_3', 'log_2', null, null, 'Livreur Express', 'DELIVERY', 'ENTRY', 'DENIED', 'u_grd', 'Gardien Test', '2026-12-21T12:00:00.000Z'],
];
for (const [id, logementId, userId, invitationId, personName, personType, direction, result, byId, byName, at] of scans) {
  db.prepare(`INSERT INTO "Scan" (id, logementId, userId, invitationId, personName, personType, direction, result, scannedById, scannedByName, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, logementId, userId, invitationId, personName, personType, direction, result, byId, byName, at);
}
db.close();

// Lancement de la migration (même pipeline que le conteneur)
const env = { ...process.env, SCHEMA_SQL_PATH: "/home/z/my-project/prisma/schema.sql", DATABASE_URL: "file:" + DB };
console.log(execFileSync("node", ["--experimental-sqlite", "prisma/apply-schema.mjs"], { env, encoding: "utf8", cwd: "/home/z/my-project" }));

// Vérifications
const d2 = new DatabaseSync(DB);
const count = (t) => d2.prepare(`SELECT COUNT(*) n FROM "${t}"`).get().n;
const checks = [
  ["Residence conservée", count("Residence") === 1],
  ["Logement conservé", count("Logement") === 2],
  ["User conservé", count("User") === 5],
  ["scan_legacy conservé", count("scan_legacy") === 3],
  ["organisations = 1", count("organisations") === 1],
  ["unites = 2", count("unites") === 2],
  ["membres_organisation = 5 (mgr+grd+awa+mari, superadmin exclu)", count("membres_organisation") === 4],
  ["scans unifiés = 3", count("scans") === 3],
];
const org = d2.prepare('SELECT id, name, type FROM "organisations"').get();
checks.push(["organisation type CITE + même id", org.id === "res_1" && org.type === "CITE"]);
const u2 = d2.prepare('SELECT id, type, details FROM "unites" WHERE id = ?').get("log_2");
const details = JSON.parse(u2.details);
checks.push(["unité log_2 avec lat/lng en JSON", u2.type === "LOGEMENT" && details.latitude === 14.74]);
const roles = d2.prepare('SELECT role, COUNT(*) n FROM "membres_organisation" GROUP BY role ORDER BY role').all();
console.log("Rôles migrés:", JSON.stringify(roles));
const scs = d2.prepare(`SELECT id, sujetType, sujetId, result, reason, prevHash IS NOT NULL AND prevHash != '' AS linked FROM "scans" ORDER BY serverTime`).all();
console.log("Scans unifiés:", JSON.stringify(scs, null, 1));
const chainOk = (() => {
  // vérifie que chaque prevHash = payloadHash du précédent
  const rows = d2.prepare('SELECT payloadHash, prevHash FROM "scans" ORDER BY serverTime').all();
  for (let i = 1; i < rows.length; i++) if (rows[i].prevHash !== rows[i - 1].payloadHash) return false;
  return rows[0].payloadHash !== "" && rows[0].prevHash === "";
})();
checks.push(["chaîne de hash reconstructée", chainOk]);

let fail = 0;
for (const [label, ok] of checks) {
  console.log(ok ? "  OK  " : "  FAIL", label);
  if (!ok) fail++;
}
d2.close();
process.exit(fail ? 1 : 0);
