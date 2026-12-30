// Test ciblé des nouveautés « Paramètres → Localisation de la boutique » :
// 1. GET /api/business/dashboard renvoie lat/lng/rayonM par boutique
// 2. PATCH avec lat/lng null explicites → désactive le contrôle GPS
// 3. PATCH avec nouvelles coordonnées → contrôle GPS réactivé
// Usage : node scripts/test-parametres-localisation.mjs [baseUrl]
const BASE = process.argv[2] || "http://localhost:3000";
let passed = 0, failed = 0;
function check(label, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✅ ${label}${extra ? ` — ${extra}` : ""}`); }
  else { failed++; console.log(`  ❌ ${label}${extra ? ` — ${extra}` : ""}`); }
}
function jar() {
  const store = new Map();
  return {
    capture(res) {
      for (const c of res.headers.getSetCookie?.() ?? []) {
        const [pair] = c.split(";");
        const idx = pair.indexOf("=");
        if (idx > 0) store.set(pair.slice(0, idx), pair.slice(idx + 1));
      }
    },
    header() { return [...store.entries()].map(([k, v]) => `${k}=${v}`).join("; "); },
  };
}
async function api(path, { method = "GET", body, jar: j } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "Content-Type": "application/json", ...(j && j.header() ? { Cookie: j.header() } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (j) j.capture(res);
  return res;
}

console.log(`\nTest paramètres localisation — base ${BASE}\n`);
const j = jar();
const login = await api("/api/auth/login", { method: "POST", body: { email: "patron@smartone.pro", password: "Patron2026!" } });
j.capture(login);
check("connexion patron démo", login.status === 200);

const orgs = await api("/api/core/organisations", { jar: j });
const orgsJson = await orgs.json().catch(() => null);
const org = orgsJson?.organisations?.find((o) => o.organisation.type === "BUSINESS");
check("organisation business trouvée", Boolean(org?.organisation?.id), org?.organisation?.name);
const orgId = org.organisation.id;

// 1. Dashboard expose lat/lng/rayonM
const dash = await api(`/api/business/dashboard?orgId=${orgId}`, { jar: j });
const dashJson = await dash.json().catch(() => null);
const b1 = dashJson?.boutiques?.[0];
check("dashboard renvoie lat/lng/rayonM", b1 && "lat" in b1 && "lng" in b1 && "rayonM" in b1,
  b1 ? `lat=${b1.lat} lng=${b1.lng} rayon=${b1.rayonM}m` : "");

// 2. PATCH null → désactive le contrôle
const clear = await api(`/api/business/boutiques?orgId=${orgId}`, { method: "PATCH", jar: j, body: { id: b1.id, lat: null, lng: null } });
const dash2 = await api(`/api/business/dashboard?orgId=${orgId}`, { jar: j });
const dash2Json = await dash2.json().catch(() => null);
const b2 = dash2Json?.boutiques?.find((x) => x.id === b1.id);
check("PATCH lat/lng null → contrôle GPS désactivé", clear.status === 200 && b2?.lat === null && b2?.lng === null);

// 3. PATCH nouvelles coordonnées → réactivé
const set = await api(`/api/business/boutiques?orgId=${orgId}`, { method: "PATCH", jar: j, body: { id: b1.id, lat: 14.74125, lng: -17.51257, rayonM: 150 } });
const dash3 = await api(`/api/business/dashboard?orgId=${orgId}`, { jar: j });
const dash3Json = await dash3.json().catch(() => null);
const b3 = dash3Json?.boutiques?.find((x) => x.id === b1.id);
check("PATCH coordonnées → contrôle GPS réactivé", set.status === 200 && b3?.lat === 14.74125 && b3?.lng === -17.51257 && b3?.rayonM === 150);

// 4. Rayon hors bornes ignoré (garde l'ancien)
const bad = await api(`/api/business/boutiques?orgId=${orgId}`, { method: "PATCH", jar: j, body: { id: b1.id, rayonM: 999999 } });
const dash4 = await api(`/api/business/dashboard?orgId=${orgId}`, { jar: j });
const b4 = (await dash4.json().catch(() => null))?.boutiques?.find((x) => x.id === b1.id);
check("rayon > 2000 borné à 2000 m serveur", bad.status === 200 && b4?.rayonM === 2000, `rayon=${b4?.rayonM}`);

// 5. Manager (employé) ne peut pas PATCH
const emp = jar();
const empLogin = await api("/api/auth/login", { method: "POST", body: { email: "employe@smartone.pro", password: "Employe2026!" } });
emp.capture(empLogin);
const empPatch = await api(`/api/business/boutiques?orgId=${orgId}`, { method: "PATCH", jar: emp, body: { id: b1.id, lat: 0, lng: 0 } });
check("employé refusé sur PATCH (403)", empPatch.status === 403);

console.log(`\nRésultat : ${passed} réussis, ${failed} échoués`);
process.exit(failed > 0 ? 1 : 0);
