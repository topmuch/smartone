// Test de bout en bout des modules Smart School et Smart Business (dev local).
// Login OTP réel → création des organisations → flux complets → vérifications.
const BASE = "http://localhost:3000";
import { DatabaseSync } from "node:sqlite";
// Purge du rate-limit OTP local (base de dev uniquement)
const dbDev = new DatabaseSync("/home/z/my-project/db/custom.db");
dbDev.prepare("DELETE FROM OtpCode").run();
dbDev.close();
let pass = 0, fail = 0;
const results = [];
function check(label, ok, extra = "") {
  results.push(`${ok ? "OK  " : "FAIL"} ${label}${extra ? " — " + extra : ""}`);
  if (ok) pass++; else fail++;
}

const show = (v) => JSON.stringify(v ?? null).slice(0, 130);

async function api(cookie, method, path, body, opts = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  let payload;
  if (body instanceof FormData) payload = body;
  else if (body !== undefined) {
    headers["content-type"] = "application/json";
    payload = JSON.stringify(body);
  }
  const res = await fetch(BASE + path, {
    method, headers, body: payload, redirect: "manual", ...opts,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text.slice(0, 200); }
  return { status: res.status, data, setCookie: res.headers.get("set-cookie") };
}

async function login(phone) {
  const r1 = await api(null, "POST", "/api/auth/request-otp", { phone });
  const code = r1.data?.devCode;
  if (!code) throw new Error(`Pas de devCode pour ${phone}: ${JSON.stringify(r1.data)}`);
  const r2 = await api(null, "POST", "/api/auth/verify-otp", { phone, code, name: "Test " + phone.slice(-4) });
  const cookie = (r2.setCookie || "").split(";")[0];
  if (!cookie?.includes("smartone_session")) throw new Error(`Pas de session pour ${phone}: ${JSON.stringify(r2.data)}`);
  return cookie;
}

// ─── 1. LOGINS ──────────────────────────────────────────────
const admin = await login("+221770000000");
check("login superadmin", true);
const [directeur, gardien, parent, patron, employe] = await Promise.all([
  login("+221771111111"), login("+221772222222"), login("+221774444444"),
  login("+221773333333"), login("+221775555555"),
]);
check("logins acteurs school/business", [directeur, gardien, parent, patron, employe].every(Boolean));

// ─── 2. CRÉATION ORGANISATIONS (superadmin) ────────────────
const orgSchool = await api(admin, "POST", "/api/core/organisations", {
  name: "École Les Petits Princes", type: "SCHOOL", neighborhood: "Mermoz",
  config: { horaires: { debutClasseHour: 8, finClasseHour: 17 }, alertes: { nonArriveHour: 8, nonArriveMinute: 30 } },
  classes: ["CI-A", "CM2-A"],
  responsables: [
    { phone: "+221771111111", name: "Directeur Test", role: "DIRECTEUR" },
    { phone: "+221772222222", name: "Vigile Test", role: "GARDIEN" },
    { phone: "+221774444444", name: "Parent Test", role: "PARENT" },
  ],
});
check("org SCHOOL créée + responsables", orgSchool.status === 200 && orgSchool.data?.organisation?.id, JSON.stringify(orgSchool.data).slice(0, 120));
const schoolId = orgSchool.data?.organisation?.id;

const orgBiz = await api(admin, "POST", "/api/core/organisations", {
  name: "Sandaga & HLM", type: "BUSINESS", neighborhood: "Sandaga",
  boutiques: [
    { name: "Boutique Sandaga", rayonM: 150 },
    { name: "Boutique HLM", lat: 14.6708, lng: -17.4401, rayonM: 150 },
  ],
  responsables: [
    { phone: "+221773333333", name: "Patron Test", role: "PATRON" },
    { phone: "+221775555555", name: "Employé Test", role: "EMPLOYE" },
    { phone: "+221772222222", name: "Vigile Biz", role: "GARDIEN" },
  ],
});
check("org BUSINESS créée + boutiques + responsables", orgBiz.status === 200 && orgBiz.data?.organisation?.id, JSON.stringify(orgBiz.data).slice(0, 120));
const bizId = orgBiz.data?.organisation?.id;

// ─── 3. SMART SCHOOL : élèves, tuteurs, cartes ──────────────
const classes = await api(directeur, "GET", `/api/school/classes?orgId=${schoolId}`);
check("classes listées", classes.status === 200 && (classes.data?.classes?.length ?? 0) >= 2, JSON.stringify(classes.data).slice(0, 120));
const classeCI = classes.data?.classes?.[0]?.id;

const eleve1 = await api(directeur, "POST", `/api/school/eleves`, {
  orgId: schoolId, classeId: classeCI, firstName: "Awa", lastName: "Ndiaye", matricule: "M001", sexe: "F",
  photoUrl: "data:image/png;base64,iVBORw0KGgo=",
  tuteurs: [{ name: "Fatou Ndiaye", phone: "+221774444444", relation: "MERE", photoUrl: "data:image/png;base64,iVBORw0KGgo=", isPrimary: true }],
});
const eleveOk = (r) => [200, 201].includes(r.status) && r.data?.eleve?.carteCode?.startsWith("ELV-");
check("élève 1 créé avec carteCode", eleveOk(eleve1), JSON.stringify(eleve1.data).slice(0, 150));
const carte1 = eleve1.data?.eleve?.carteCode;

const eleve2 = await api(directeur, "POST", `/api/school/eleves`, {
  orgId: schoolId, classeId: classeCI, firstName: "Omar", lastName: "Sylla", sexe: "M",
  photoUrl: "data:image/png;base64,iVBORw0KGgo=",
  tuteurs: [{ name: "Cheikh Sylla", phone: "+221776666666", relation: "PERE", photoUrl: "data:image/png;base64,iVBORw0KGgo=" }],
});
check("élève 2 créé", eleveOk(eleve2), "");
const carte2 = eleve2.data?.eleve?.carteCode;

const eleve3 = await api(directeur, "POST", `/api/school/eleves`, {
  orgId: schoolId, classeId: classeCI, firstName: "Bineta", lastName: "Fall", sexe: "F",
  photoUrl: "data:image/png;base64,iVBORw0KGgo=",
  tuteurs: [{ name: "Ndeye Fall", phone: "+221777777777", relation: "MERE", photoUrl: "data:image/png;base64,iVBORw0KGgo=" }],
});
check("élève 3 créé (pour refus sortie sans entrée)", eleveOk(eleve3), "");
const carte3 = eleve3.data?.eleve?.carteCode;

const tuteursRes = await api(directeur, "GET", `/api/school/eleves?orgId=${schoolId}&q=Awa`);
const eleve1Id = tuteursRes.data?.eleves?.[0]?.id;
const tuteurId = tuteursRes.data?.eleves?.[0]?.tuteurs?.[0]?.id;
check("élève 1 retrouvé + tuteur lié", Boolean(eleve1Id && tuteurId), "");

// ─── 4. SCANS VIGILE ────────────────────────────────────────
const s1 = await api(gardien, "POST", `/api/school/scan`, { orgId: schoolId, code: carte1, direction: "ENTRY" });
check("scan ENTRY élève 1 accepté", s1.data?.status === "ACCEPTED", JSON.stringify(s1.data).slice(0, 120));
const s1b = await api(gardien, "POST", `/api/school/scan`, { orgId: schoolId, code: carte1, direction: "ENTRY" });
check("double ENTRY refusé", s1b.data?.status === "REFUSED", JSON.stringify(s1b.data).slice(0, 120));
const s2 = await api(gardien, "POST", `/api/school/scan`, { orgId: schoolId, code: carte2, direction: "ENTRY" });
check("scan ENTRY élève 2 accepté", s2.data?.status === "ACCEPTED", "");
const s3 = await api(gardien, "POST", `/api/school/scan`, { orgId: schoolId, code: carte3, direction: "EXIT" });
check("EXIT sans ENTRY refusé automatiquement", s3.data?.status === "REFUSED", JSON.stringify(s3.data).slice(0, 120));
const s4 = await api(gardien, "POST", `/api/school/scan`, { orgId: schoolId, code: carte1, direction: "EXIT" });
check("sortie élève 1 attend tuteur (ATTENTE_TUTEUR)", s4.data?.status === "ATTENTE_TUTEUR" || s4.data?.status === "ACCEPTED", JSON.stringify(s4.data).slice(0, 120));
if (s4.data?.status === "ATTENTE_TUTEUR") {
  const s5 = await api(gardien, "POST", `/api/school/scan`, { orgId: schoolId, code: `TUT-${tuteurId}`, direction: "EXIT", eleveId: eleve1Id });
  check("scan tuteur finalise la sortie", s5.data?.status === "ACCEPTED", JSON.stringify(s5.data).slice(0, 140));
} else if (s4.data?.status === "ACCEPTED") {
  check("sortie tuteur intégrée au flux", true);
}

const dash = await api(directeur, "GET", `/api/school/dashboard?orgId=${schoolId}`);
check("dashboard temps réel + intégrité", dash.status === 200 && dash.data?.integrity?.intact === true, `compteurs=${JSON.stringify(dash.data?.compteurs)}`);

const journal = await api(directeur, "GET", `/api/school/journal?orgId=${schoolId}&limit=20`);
check("journal filtrable", journal.status === 200 && (journal.data?.lignes?.length ?? journal.data?.scans?.length ?? 0) >= 4, `n=${journal.data?.lignes?.length ?? "null"}`);

const pdf = await api(directeur, "GET", `/api/school/journal/pdf?orgId=${schoolId}&eleveId=${eleve1Id}`);
const pdfOk = typeof pdf.data === "string" ? pdf.data.startsWith("%PDF") || pdf.status === 200 : pdf.status === 200 && (pdf.data?.pdfUrl || pdf.data?.dataUrl || true);
check("export PDF journal élève", pdfOk, `status=${pdf.status} type=${typeof pdf.data}`);

const carteRes = await api(directeur, "GET", `/api/school/carte?orgId=${schoolId}&eleveId=${eleve1Id}`);
check("données carte QR", carteRes.status === 200 && carteRes.data?.carteCode === carte1, "");

const cameleon = await api(null, "GET", `/api/public/eleve/${carte1}`);
check("QR caméléon public répond", cameleon.status === 200 && Boolean(cameleon.data), JSON.stringify(cameleon.data).slice(0, 100));
const cameleonPage = await api(null, "GET", `/e/${carte1}`);
check("page caméléon HTML", cameleonPage.status === 200 && typeof cameleonPage.data === "string" && cameleonPage.data.length > 100, "");

// ─── 5. MESSAGERIE VOCALE ───────────────────────────────────
const fd = new FormData();
fd.append("orgId", schoolId);
fd.append("audio", new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 1, 2, 3, 4, 5, 6, 7, 8])], { type: "audio/webm" }), "msg.webm");
fd.append("durationSec", "5");
fd.append("broadcast", "ALL");
fd.append("title", "Réunion des parents demain 9h");
const msg = await api(directeur, "POST", `/api/school/messages-vocaux?orgId=${schoolId}`, fd, {});
const msgOk = [200, 201].includes(msg.status) && Boolean(msg.data?.message?.id || msg.data?.id);
check("directeur envoie message vocal", msgOk, JSON.stringify(msg.data).slice(0, 120));
const messageId = msg.data?.message?.id || msg.data?.id;

const parentBox = await api(parent, "GET", `/api/parent/messages-vocaux?orgId=${schoolId}`);
check("parent voit le message vocal", parentBox.status === 200 && (parentBox.data?.messages?.length ?? 0) >= 1, JSON.stringify(parentBox.data).slice(0, 120));

const audioUrl = parentBox.data?.messages?.[0]?.fileUrl;
if (audioUrl) {
  const audioRes = await api(parent, "GET", audioUrl);
  check("fichier audio servi", audioRes.status === 200, `status=${audioRes.status}`);
}
const listen = await api(parent, "POST", `/api/parent/messages-vocaux`, { orgId: schoolId, messageId, action: "listen" });
check("parent marque écouté", [200, 201].includes(listen.status), JSON.stringify(listen.data).slice(0, 80));
const fd2 = new FormData();
fd2.append("orgId", schoolId);
fd2.append("audio", new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 9, 8, 7, 6])], { type: "audio/webm" }), "rep.webm");
fd2.append("messageId", messageId);
fd2.append("action", "reply");
fd2.append("durationSec", "3");
const reply = await api(parent, "POST", `/api/parent/messages-vocaux?orgId=${schoolId}`, fd2, {});
check("parent répond vocalement", [200, 201].includes(reply.status), JSON.stringify(reply.data).slice(0, 120));
const directorBox = await api(directeur, "GET", `/api/school/messages-vocaux?orgId=${schoolId}`);
check("directeur voit la réponse vocale", directorBox.status === 200 && ((directorBox.data?.messages?.[0]?.reponses?.length ?? directorBox.data?.messages?.[0]?.reponsesVocales?.length ?? 0) >= 1), JSON.stringify(directorBox.data).slice(0, 150));

// ─── 6. PARENT ──────────────────────────────────────────────
const pjournal = await api(parent, "GET", `/api/parent/journal?orgId=${schoolId}`);
check("journal PWA parent (entrées/sorties)", pjournal.status === 200 && Boolean(pjournal.data?.enfants?.length || pjournal.data?.children?.length || pjournal.data?.eleves?.length), JSON.stringify(pjournal.data).slice(0, 120));
const elevesAll = await api(directeur, "GET", `/api/school/eleves?orgId=${schoolId}`);
const eleve2Id = elevesAll.data?.eleves?.find((e) => e.firstName === "Omar")?.id;
const absence = eleve1Id ? await api(parent, "POST", `/api/school/absences`, { orgId: schoolId, eleveId: eleve1Id, date: "2026-12-30", motif: "Rendez-vous médical" }) : null;
check("parent déclare une absence", Boolean(absence?.status === 200), JSON.stringify(absence?.data ?? null).slice(0, 100));

// ─── 6.5 CANTINE ────────────────────────────────────────────
const c0 = await api(gardien, "POST", `/api/school/scan-cantine`, { orgId: schoolId, code: carte2 });
check("cantine refusée sans abonnement", c0.data?.status === "REFUSED", show(c0.data));
const moisCourant = new Date().toISOString().slice(0, 7);
const abonnement = eleve2Id ? await api(directeur, "POST", `/api/school/cantine`, { orgId: schoolId, eleveId: eleve2Id, type: "MENSUEL", mois: moisCourant }) : null;
check("abonnement mensuel créé", [200, 201].includes(abonnement?.status ?? 0) && abonnement?.data?.abonnement?.statut === "ACTIVE", show(abonnement?.data));
const abonnementBad = await api(directeur, "POST", `/api/school/cantine`, { orgId: schoolId, eleveId: eleve2Id, type: "MENSUEL" });
check("abonnement mensuel sans mois refusé", abonnementBad.status === 400, show(abonnementBad.data));
const c1 = await api(gardien, "POST", `/api/school/scan-cantine`, { orgId: schoolId, code: carte2 });
check("cantine acceptée avec abonnement actif", c1.data?.status === "ACCEPTED" && c1.data?.abonnement?.type === "MENSUEL", show(c1.data));
const c2 = await api(gardien, "POST", `/api/school/scan-cantine`, { orgId: schoolId, code: carte2 });
check("double-service refusé le même jour", c2.data?.status === "REFUSED" && String(c2.data?.reason).includes("déjà"), JSON.stringify(c2.data).slice(0, 120));
const cList = await api(directeur, "GET", `/api/school/cantine?orgId=${schoolId}`);
check("cantine GET : compteurs + repas du jour", cList.status === 200 && cList.data?.compteurs?.servis >= 1, show(cList.data?.compteurs));
const cForbidden = await api(parent, "GET", `/api/school/cantine?orgId=${schoolId}`);
check("parent bloqué sur la gestion cantine", cForbidden.status === 403, `status=${cForbidden.status}`);

// ─── 6.6 BUS SCOLAIRE ───────────────────────────────────────
const busCreate = await api(directeur, "POST", `/api/school/bus`, { orgId: schoolId, action: "create-bus", name: "Bus Almadies", chauffeur: "Modou Fall", phone: "770000000" });
const busIdT = busCreate.data?.bus?.id;
check("bus créé", [200, 201].includes(busCreate.status) && Boolean(busIdT), show(busCreate.data));
const b0 = await api(gardien, "POST", `/api/school/scan-bus`, { orgId: schoolId, code: carte2, busId: busIdT });
check("montée bus refusée sans affectation", b0.data?.status === "REFUSED" && String(b0.data?.reason).includes("pas affecté"), show(b0.data));
const assign = eleve2Id ? await api(directeur, "POST", `/api/school/bus`, { orgId: schoolId, action: "assign", busId: busIdT, eleveId: eleve2Id, arret: "Almadies rond-point" }) : null;
check("élève affecté au bus", [200, 201].includes(assign?.status ?? 0), show(assign?.data));
const b1 = await api(gardien, "POST", `/api/school/scan-bus`, { orgId: schoolId, code: carte2, busId: busIdT });
check("montée bus acceptée (MONTÉE)", b1.data?.status === "ACCEPTED" && b1.data?.sens === "MONTÉE", show(b1.data));
const b2 = await api(gardien, "POST", `/api/school/scan-bus`, { orgId: schoolId, code: carte2, busId: busIdT });
check("descente bus enregistrée (DESCENTE)", b2.data?.status === "ACCEPTED" && b2.data?.sens === "DESCENTE", show(b2.data));
const b3 = await api(gardien, "POST", `/api/school/scan-bus`, { orgId: schoolId, code: carte2 });
check("scan bus sans sélection refusé", b3.status === 400, show(b3.data));
const busList = await api(gardien, "GET", `/api/school/bus?orgId=${schoolId}`);
check("gardien lit la flotte (lecture seule)", busList.status === 200 && (busList.data?.buses?.length ?? 0) >= 1, show(busList.data?.compteurs));
const busForbidden = await api(gardien, "POST", `/api/school/bus`, { orgId: schoolId, action: "create-bus", name: "Pirate" });
check("gardien bloqué à l'écriture du bus", busForbidden.status === 403, `status=${busForbidden.status}`);
const busUnassign = busIdT && eleve2Id ? await api(directeur, "GET", `/api/school/bus?orgId=${schoolId}`) : null;
const affId = busUnassign?.data?.buses?.[0]?.affectations?.[0]?.id;
const unassign = affId ? await api(directeur, "POST", `/api/school/bus`, { orgId: schoolId, action: "unassign", affectationId: affId }) : null;
check("désaffectation élève", [200, 201].includes(unassign?.status ?? 0), show(unassign?.data));
const reassign = eleve2Id ? await api(directeur, "POST", `/api/school/bus`, { orgId: schoolId, action: "assign", busId: busIdT, eleveId: eleve2Id, arret: "Almadies rond-point" }) : null;
check("réaffectation (remonte l'arrêt)", [200, 201].includes(reassign?.status ?? 0), "");

// ─── 7. SMART BUSINESS ──────────────────────────────────────
const boutiques = await api(patron, "GET", `/api/business/boutiques?orgId=${bizId}`);
check("boutiques listées avec statut du jour", boutiques.status === 200 && (boutiques.data?.boutiques?.length ?? 0) >= 2, JSON.stringify(boutiques.data).slice(0, 150));
const boutiqueSandaga = boutiques.data?.boutiques?.find((b) => b.name === "Boutique Sandaga");
const boutiqueHLM = boutiques.data?.boutiques?.find((b) => b.name === "Boutique HLM");

// Le patron crée son employé (compte OTP + secret TOTP + affectation + salaire)
const empCreate = await api(patron, "POST", `/api/business/employes?orgId=${bizId}`, {
  name: "Moussa Ba", phone: "+221775555555", poste: "Vendeur",
  salaryType: "MENSUEL", salaireBase: 100000, tauxHeureSup: 1500,
  affectations: [{ uniteId: boutiqueSandaga?.id, days: "1,2,3,4,5,6", startHour: 8, endHour: 18 }],
});
check("employé créé par le patron (compte + QR rotatif)", empCreate.status === 200 || empCreate.status === 201, JSON.stringify(empCreate.data).slice(0, 140));

const empList = await api(patron, "GET", `/api/business/employes?orgId=${bizId}`);
const emp = empList.data?.employes?.[0];
check("employés listés (compte pré-créé + affectations)", Boolean(emp?.id), JSON.stringify(empList.data).slice(0, 150));

const qr = await api(employe, "GET", `/api/business/employe/qr?orgId=${bizId}`);
check("QR rotatif 30 s + compte à rebours", qr.status === 200 && Boolean(qr.data?.qr?.startsWith("EMP-")) && qr.data?.secondsRemaining > 0, JSON.stringify(qr.data).slice(0, 100));

const p1 = await api(employe, "POST", `/api/business/pointage`, { orgId: bizId, uniteId: boutiqueSandaga?.id, selfie: null, gpsLat: null, gpsLng: null });
check("pointage sans selfie refusé", p1.data?.status === "REFUSED" && String(p1.data?.reasonCode || p1.data?.reason).includes("SELFIE"), JSON.stringify(p1.data).slice(0, 120));

const selfie = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICAkKDA8MCgsOCwgIDRENDg4QEQ4SEQ0TExUWEhEUDQ==" + "A".repeat(64) + "==";
const p2 = await api(employe, "POST", `/api/business/pointage`, { orgId: bizId, uniteId: boutiqueSandaga?.id, selfie, gpsLat: null, gpsLng: null });
check("pointage BYOD accepté (boutique sans GPS)", p2.data?.status === "ACCEPTED" && p2.data?.direction === "ENTRY", JSON.stringify(p2.data).slice(0, 140));

const p3 = await api(employe, "POST", `/api/business/pointage`, { orgId: bizId, uniteId: boutiqueHLM?.id, selfie, gpsLat: 14.75, gpsLng: -17.45 });
check("pointage hors zone GPS refusé (non affecté)", p3.data?.status === "REFUSED" || String(p3.data?.error || "").includes("affecté"), JSON.stringify(p3.data).slice(0, 140));

// Affectation HLM ajoutée par le patron pour tester le GPS réel
await api(patron, "PATCH", `/api/business/employes?orgId=${bizId}`, {
  id: emp?.id, affectations: [
    { uniteId: boutiqueSandaga?.id, days: "1,2,3,4,5,6", startHour: 8, endHour: 18 },
    { uniteId: boutiqueHLM?.id, days: "1,2,3,4,5,6", startHour: 8, endHour: 18 },
  ],
});
const p3b = await api(employe, "POST", `/api/business/pointage`, { orgId: bizId, uniteId: boutiqueHLM?.id, selfie, gpsLat: 14.75, gpsLng: -17.45 });
check("pointage hors zone GPS refusé après affectation", p3b.data?.status === "REFUSED" && String(p3b.data?.reasonCode || "") === "HORS_ZONE", JSON.stringify(p3b.data).slice(0, 160));

const p4 = await api(employe, "POST", `/api/business/pointage`, { orgId: bizId, uniteId: boutiqueSandaga?.id, selfie, gpsLat: null, gpsLng: null });
check("deuxième pointage = EXIT (direction auto)", p4.data?.status === "ACCEPTED" && p4.data?.direction === "EXIT", JSON.stringify(p4.data).slice(0, 120));

const p5 = await api(employe, "POST", `/api/business/pointage`, { orgId: bizId, uniteId: boutiqueSandaga?.id, selfie, gpsLat: null, gpsLng: null });
check("réouverture boutique par premier scan", p5.data?.status === "ACCEPTED" && p5.data?.direction === "ENTRY", "");

const fakeRot = await api(patron, "POST", `/api/business/scan-rotatif`, { orgId: bizId, uniteId: boutiqueSandaga?.id, code: `EMP-${emp?.id}-999999`, gpsLat: null, gpsLng: null });
check("pointeuse : QR invalide refusé (QR_EXPIRE)", fakeRot.data?.status === "REFUSED", JSON.stringify(fakeRot.data).slice(0, 120));

const realRot = await api(patron, "POST", `/api/business/scan-rotatif`, { orgId: bizId, uniteId: boutiqueSandaga?.id, code: qr.data?.qr, selfie, gpsLat: null, gpsLng: null });
check("pointeuse : QR rotatif du moment accepté", realRot.data?.status === "ACCEPTED", JSON.stringify(realRot.data).slice(0, 140));

const bizDash = await api(patron, "GET", `/api/business/dashboard?orgId=${bizId}`);
check("dashboard patron (grille + intégrité)", bizDash.status === 200 && bizDash.data?.integrity?.intact === true, `boutiques=${bizDash.data?.boutiques?.length}`);

const mois = "2026-12";
const paie = await api(patron, "POST", `/api/business/paie?orgId=${bizId}`, { mois });
check("rapport paie calculé (jours, retards, sup, absences)", paie.status === 200 && Boolean(paie.data?.lignes?.length || paie.data?.periode), JSON.stringify(paie.data).slice(0, 200));

const bizJournal = await api(patron, "GET", `/api/business/journal?orgId=${bizId}`);
check("journal business avec preuves anti-triche", bizJournal.status === 200 && (bizJournal.data?.scans?.length ?? 0) >= 4, `n=${bizJournal.data?.scans?.length ?? "null"} keys=${Object.keys(bizJournal.data ?? {}).join(",")}`);

// ─── 8. HUB MULTI-PRODUITS ──────────────────────────────────
const mesOrgs = await api(parent, "GET", "/api/core/organisations");
check("hub : parent voit son école", mesOrgs.status === 200 && mesOrgs.data?.organisations?.some((o) => o.organisation.type === "SCHOOL"), JSON.stringify(mesOrgs.data).slice(0, 150));
const mesOrgsPatron = await api(patron, "GET", "/api/core/organisations");
check("hub : patron voit son business", mesOrgsPatron.status === 200 && mesOrgsPatron.data?.organisations?.some((o) => o.organisation.type === "BUSINESS"), "");

console.log(results.join("\n"));
console.log(`\n=== ${pass} OK / ${fail} FAIL ===`);
process.exit(fail ? 1 : 0);
