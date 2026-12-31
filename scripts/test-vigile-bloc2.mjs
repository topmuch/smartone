// Test API du bloc 2 — flux vigile Smart School (détection auto, statuts
// horaires, remise TUT-/AUT-, annulation, cantine, bus, refus de sortie,
// carte bloquée, sexe obligatoire, téléphones masqués).
// Usage : bun scripts/test-vigile-bloc2.mjs
import { readFileSync } from "fs";

const BASE = "http://localhost:3000";
const S = JSON.parse(readFileSync("/tmp/vigile-test.json", "utf8"));
const COOKIE_V = `smartone_session=${S.vigileCookie}`;
const COOKIE_D = `smartone_session=${S.directeurCookie}`;
const COOKIE_P = `smartone_session=${S.parentCookie}`;

let pass = 0;
let fail = 0;
const results = [];

function check(name, cond, extra = "") {
  if (cond) {
    pass++;
    results.push(`PASS  ${name}${extra ? ` — ${extra}` : ""}`);
  } else {
    fail++;
    results.push(`FAIL  ${name}${extra ? ` — ${extra}` : ""}`);
  }
}

async function api(path, { method = "GET", body, cookie = COOKIE_V } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text.slice(0, 200) };
  }
  return { status: res.status, json, text };
}

async function setHoraires({ debut = "21:00", fin = "23:30", tolerance = 120 } = {}) {
  const r = await api("/api/school/horaires", {
    method: "PATCH",
    cookie: COOKIE_D,
    body: { orgId: S.orgId, debutClasse: debut, finClasse: fin, toleranceRetardMin: tolerance },
  });
  check(`setHoraires(${debut}/${fin}/tol ${tolerance})`, r.status === 200 && r.json?.reglages?.toleranceRetardMin === tolerance, JSON.stringify(r.json?.reglages ?? r.json));
}

async function journalRows(orgId) {
  // lecture directe sqlite via API impossible — on passe par le dashboard? Non :
  // le script test utilise la réponse API uniquement. (Vérification DB séparée.)
  return [];
}

// ─────────────────────────────────────────────────────────────
const main = async () => {
  console.log(`École : ${S.orgName} — élève A ${S.eleveACode} (F, tuteur requis), élève B ${S.eleveBCode} (M, autonome)`);

  // ── Phase 1 : À L'HEURE (début 21:00, tolérance 120) ──
  await setHoraires({ tolerance: 120 });

  const t1 = await api("/api/school/scan", {
    method: "POST",
    body: { orgId: S.orgId, code: S.eleveACode }, // pas de direction → AUTO
  });
  check("T1 entrée AUTO acceptée", t1.json?.status === "ACCEPTED", JSON.stringify({ status: t1.json?.status, entryStatut: t1.json?.entryStatut, err: t1.json?.error }));
  check("T1 statut À L'HEURE", t1.json?.entryStatut === "A_L_HEURE" && t1.json?.retardMin === 0, `entryStatut=${t1.json?.entryStatut}`);
  check("T1 preuve alerte envoyée", t1.json?.alerteParent?.envoyee === true && !!t1.json?.alerteParent?.tuteur, JSON.stringify(t1.json?.alerteParent));
  check("T1 tuteur principal = Astou Diop", t1.json?.alerteParent?.tuteur === "Astou Diop", t1.json?.alerteParent?.tuteur);
  check("T1 heure présente", !!t1.json?.jour?.entreeAt, t1.json?.jour?.entreeAt);
  check("T1 sexe F exposé", t1.json?.eleve?.sexe === "F", t1.json?.eleve?.sexe);

  // ── Phase 2 : re-scan → SORTIE auto → ATTENTE_TUTEUR + téléphones masqués ──
  const t2 = await api("/api/school/scan", {
    method: "POST",
    body: { orgId: S.orgId, code: S.eleveACode },
  });
  check("T2 re-scan → ATTENTE_TUTEUR (détection auto EXIT)", t2.json?.status === "ATTENTE_TUTEUR", JSON.stringify({ status: t2.json?.status, reason: t2.json?.reason }));
  const personnes = t2.json?.personnes ?? [];
  check("T2 3 personnes autorisées (2 tuteurs + tante)", personnes.length === 3, `n=${personnes.length}`);
  const telMaman = personnes.find((p) => p.name === "Astou Diop")?.phone ?? "";
  check("T2 téléphone masqué Astou", /^\+221 77 ••• •• [0-9]{2}$/.test(telMaman), telMaman);
  check("T2 numéro complet JAMAIS exposé", !t2.text.includes("+22177063"), "");
  check("T2 tante dans la liste", personnes.some((p) => p.type === "AUTORISE" && p.name === "Ndeye Sarr"), "");

  // ── Phase 3 : remise DIRECTE via QR TUT- (point 13) ──
  const t3 = await api("/api/school/scan", {
    method: "POST",
    body: { orgId: S.orgId, code: `TUT-${S.tuteurMamanId}`, eleveId: S.eleveAId },
  });
  check("T3 remise TUT- acceptée directe", t3.json?.status === "ACCEPTED", JSON.stringify({ status: t3.json?.status, reason: t3.json?.reason }));
  check("T3 récupérateur = Astou Diop", t3.json?.recuperateur?.name === "Astou Diop" && t3.json?.recuperateur?.type === "TUTEUR", JSON.stringify(t3.json?.recuperateur));
  check("T3 message accordé F « récupérée »", t3.json?.alerts?.[0]?.includes("récupérée par Astou Diop"), t3.json?.alerts?.[0]);
  check("T3 alerte parents sortie envoyée", t3.json?.alerteParent?.envoyee === true, JSON.stringify(t3.json?.alerteParent));
  check("T3 heure sortie enregistrée", !!t3.json?.jour?.sortieAt, t3.json?.jour?.sortieAt);

  // ── Phase 4 : EN RETARD (tolérance 5) — élève B entrée ──
  await setHoraires({ tolerance: 5 });
  const t4 = await api("/api/school/scan", {
    method: "POST",
    body: { orgId: S.orgId, code: S.eleveBCode },
  });
  check("T4 entrée élève B acceptée", t4.json?.status === "ACCEPTED", JSON.stringify({ status: t4.json?.status, reason: t4.json?.reason }));
  check("T4 statut EN RETARD + minutes", t4.json?.entryStatut === "RETARD" && (t4.json?.retardMin ?? 0) > 0, `retardMin=${t4.json?.retardMin}`);

  // ── Phase 5 : HORS HORAIRE (fermeture 21:00 < maintenant) — élève A ré-entrée ──
  await setHoraires({ fin: "21:00", tolerance: 120 });
  const t5 = await api("/api/school/scan", {
    method: "POST",
    body: { orgId: S.orgId, code: S.eleveACode },
  });
  check("T5 ré-entrée élève A acceptée", t5.json?.status === "ACCEPTED", JSON.stringify({ status: t5.json?.status, reason: t5.json?.reason }));
  check("T5 statut HORS HORAIRE", t5.json?.entryStatut === "HORS_HORAIRE", `entryStatut=${t5.json?.entryStatut}`);

  // ── Phase 6 : annulation de la sortie en attente (point 10) ──
  await setHoraires({ fin: "23:30", tolerance: 120 });
  const t6a = await api("/api/school/scan", { method: "POST", body: { orgId: S.orgId, code: S.eleveACode } });
  check("T6a élève A → ATTENTE_TUTEUR", t6a.json?.status === "ATTENTE_TUTEUR", t6a.json?.status);
  const t6b = await api("/api/school/scan", {
    method: "POST",
    body: { orgId: S.orgId, action: "ANNULER_SORTIE", eleveId: S.eleveAId, method: "MANUEL" },
  });
  check("T6 annulation acceptée", t6b.json?.status === "ACCEPTED" && t6b.json?.annulee === true, JSON.stringify({ status: t6b.json?.status, annulee: t6b.json?.annulee }));
  check("T6 élève reste présent", (t6b.json?.alerts?.[0] ?? "").includes("reste présente"), t6b.json?.alerts?.[0]);
  // l'élève est TOUJOURS présent : un nouveau scan retombe sur ATTENTE_TUTEUR
  const t6c = await api("/api/school/scan", { method: "POST", body: { orgId: S.orgId, code: S.eleveACode } });
  check("T6b élève toujours présent (ATTENTE à nouveau)", t6c.json?.status === "ATTENTE_TUTEUR", t6c.json?.status);

  // ── Phase 7 : remise via AUT- tante — accord « récupérée » ──
  const t7 = await api("/api/school/scan", {
    method: "POST",
    body: { orgId: S.orgId, code: `AUT-${S.tanteId}`, eleveId: S.eleveAId },
  });
  check("T7 remise tante acceptée", t7.json?.status === "ACCEPTED", JSON.stringify({ status: t7.json?.status, reason: t7.json?.reason }));
  check("T7 récupérateur AUTORISE", t7.json?.recuperateur?.type === "AUTORISE" && t7.json?.recuperateur?.name === "Ndeye Sarr", JSON.stringify(t7.json?.recuperateur));

  // ── Phase 8 : cantine (point 17) ──
  const t8 = await api("/api/school/scan-cantine", { method: "POST", body: { orgId: S.orgId, code: S.eleveACode } });
  check("T8a repas validé", t8.json?.status === "ACCEPTED" && typeof t8.json?.repasRestants === "number", JSON.stringify(t8.json));
  const t8b = await api("/api/school/scan-cantine", { method: "POST", body: { orgId: S.orgId, code: S.eleveACode } });
  check("T8b déjà scanné aujourd'hui + heure", t8b.json?.status === "REFUSED" && !!t8b.json?.dejaAt, JSON.stringify({ status: t8b.json?.status, dejaAt: t8b.json?.dejaAt, reason: t8b.json?.reason }));
  const t8c = await api("/api/school/scan-cantine", { method: "POST", body: { orgId: S.orgId, code: S.eleveBCode } });
  check("T8c solde insuffisant (sans abonnement)", t8c.json?.status === "REFUSED" && t8c.json?.repasRestants === 0 && !t8c.json?.dejaAt, JSON.stringify({ status: t8c.json?.status, rest: t8c.json?.repasRestants }));

  // ── Phase 9 : bus montée / descente auto + alertes (point 18) ──
  const t9a = await api("/api/school/scan-bus", { method: "POST", body: { orgId: S.orgId, code: S.eleveACode, busId: S.busId } });
  check("T9a montée détectée", t9a.json?.status === "ACCEPTED" && t9a.json?.sens === "MONTÉE", JSON.stringify({ sens: t9a.json?.sens, err: t9a.json?.error }));
  check("T9a alerte parents envoyée", t9a.json?.alerteParent?.envoyee === true, JSON.stringify(t9a.json?.alerteParent));
  const t9b = await api("/api/school/scan-bus", { method: "POST", body: { orgId: S.orgId, code: S.eleveACode, busId: S.busId } });
  check("T9b descente détectée", t9b.json?.status === "ACCEPTED" && t9b.json?.sens === "DESCENTE", `sens=${t9b.json?.sens}`);

  // ── Phase 10 : refus de sortie (point 9) — élève A ──
  await api("/api/school/scan", { method: "POST", body: { orgId: S.orgId, code: S.eleveACode } }); // ré-entrée
  const t10a = await api("/api/school/scan", { method: "POST", body: { orgId: S.orgId, code: S.eleveACode } });
  check("T10a attente tuteur", t10a.json?.status === "ATTENTE_TUTEUR", t10a.json?.status);
  const t10b = await api("/api/school/alerte-recuperateur", {
    method: "POST",
    body: { orgId: S.orgId, eleveId: S.eleveAId, nomDeclare: "Inconnu suspect" },
  });
  check("T10b refus de sortie journalisé + alertes", t10b.status === 200 && t10b.json?.status === "REFUSED", JSON.stringify(t10b.json));
  // l'élève est toujours présent : nouveau scan → ATTENTE (pas de sortie enregistrée)
  const t10c = await api("/api/school/scan", { method: "POST", body: { orgId: S.orgId, code: S.eleveACode } });
  check("T10c élève toujours présent après refus", t10c.json?.status === "ATTENTE_TUTEUR", t10c.json?.status);
  // remise finale pour nettoyer l'état
  await api("/api/school/scan", { method: "POST", body: { orgId: S.orgId, code: `TUT-${S.tuteurPapaId}`, eleveId: S.eleveAId } });

  // ── Phase 11 : carte bloquée ──
  const t11a = await api("/api/school/eleves", {
    method: "PATCH",
    cookie: COOKIE_D,
    body: { orgId: S.orgId, id: S.eleveBId, carteActive: false },
  });
  check("T11a blocage carte par directeur", t11a.status === 200, JSON.stringify(t11a.json));
  const t11b = await api("/api/school/scan", { method: "POST", body: { orgId: S.orgId, code: S.eleveBCode } });
  check("T11b scan carte bloquée REFUSÉ", t11b.json?.status === "REFUSED" && (t11b.json?.reason ?? "").includes("désactivée"), t11b.json?.reason);
  await api("/api/school/eleves", { method: "PATCH", cookie: COOKIE_D, body: { orgId: S.orgId, id: S.eleveBId, carteActive: true } });

  // ── Phase 12 : sexe obligatoire (point 15) ──
  const t12a = await api("/api/school/eleves", {
    method: "POST",
    cookie: COOKIE_D,
    body: { orgId: S.orgId, classeId: S.classeId, firstName: "Test", lastName: "SansSexe", tuteurs: [{ name: "T", phone: "+22177066123", relation: "PERE", photoUrl: "data:image/jpeg;base64,/9j/test", isPrimary: true }] },
  });
  check("T12a création SANS sexe refusée 400", t12a.status === 400 && (t12a.json?.error ?? "").includes("sexe"), JSON.stringify({ status: t12a.status, err: t12a.json?.error }));
  const t12b = await api("/api/school/eleves", {
    method: "POST",
    cookie: COOKIE_D,
    body: { orgId: S.orgId, classeId: S.classeId, sexe: "M", firstName: "Cheikh", lastName: "Teste", photoUrl: null, tuteurs: [{ name: "T", phone: "+22177066123", relation: "PERE", photoUrl: "data:image/jpeg;base64,/9j/test", isPrimary: true }] },
  });
  check("T12b création avec sexe OK", t12b.status === 201 && !!t12b.json?.eleve?.carteCode, JSON.stringify({ status: t12b.status, code: t12b.json?.eleve?.carteCode, err: t12b.json?.error }));

  // ── Phase 13 : secours ENTRY forcée sur un élève PRÉSENT → « Déjà entré » ──
  await api("/api/school/scan", { method: "POST", body: { orgId: S.orgId, code: S.eleveACode } }); // ré-entrée
  const t13 = await api("/api/school/scan", { method: "POST", body: { orgId: S.orgId, code: S.eleveACode, direction: "ENTRY" } });
  check("T13 secours ENTRY refusé « déjà entré »", t13.json?.status === "REFUSED" && (t13.json?.reason ?? "").includes("Déjà entré"), t13.json?.reason);

  // ── Phase 14 : notifications parents (règle 19 + accords de genre) ──
  const t14 = await api("/api/parent/journal", { cookie: COOKIE_P });
  const notifs = await api("/api/notifications", { cookie: COOKIE_P });
  const titres = (notifs.json?.notifications ?? []).map((n) => n.title).join(" | ");
  check("T14a parent notifié « est arrivée » (F)", titres.includes("est arrivée à l'école"), titres.slice(0, 120));
  check("T14b parent notifié « récupérée par » (F)", titres.includes("récupérée par"), titres.slice(0, 160));
  check("T14c parent notifié montée/descente bus", titres.includes("est montée dans le bus") && titres.includes("est descendue du bus"), "");

  console.log("\n===== RÉSULTATS =====");
  results.forEach((r) => console.log(r));
  console.log(`\n${pass} PASS / ${fail} FAIL`);
  process.exit(fail > 0 ? 1 : 0);
};

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
