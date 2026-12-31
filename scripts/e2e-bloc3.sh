#!/bin/bash
# Tests E2E bloc 3 — Smart Cité : visiteurs sans QR + sécurité enfants + main courante.
set -e
BASE=http://localhost:3000
J=/tmp/e2e
mkdir -p $J

login() { # email password jar
  curl -s -c "$J/$3" -X POST "$BASE/api/auth/login" \
    -H "Content-Type: application/json" \
    -d "{\"email\":\"$1\",\"password\":\"$2\"}" | head -c 200
  echo ""
}

echo "=== 1. Connexions ==="
login gardien@test.smartone test1234 guard
login diallo@test.smartone test1234 papa
login syndic@test.smartone test1234 syndic

echo "=== 2. Gardien enregistre un visiteur SANS QR ==="
LOGEMENT_ID=$(node --experimental-sqlite -e "
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('db/custom.db', { readOnly: true });
console.log(db.prepare(\"SELECT id FROM Logement WHERE name='Villa 12'\").get().id);
" 2>/dev/null)
echo "logementId=$LOGEMENT_ID"
curl -s -b $J/guard -X POST "$BASE/api/guard/visiteurs" -H "Content-Type: application/json" \
  -d "{\"logementId\":\"$LOGEMENT_ID\",\"name\":\"Moussa Fall\",\"phone\":\"77 555 12 34\",\"type\":\"DELIVERY\",\"motif\":\"Livraison de colis\"}" > $J/created.json
cat $J/created.json
echo ""
DEMANDE_ID=$(node -e "console.log(JSON.parse(require('fs').readFileSync('/tmp/e2e/created.json','utf8')).demande.id)")

echo "=== 3. Le propriétaire voit la demande en attente ==="
curl -s -b $J/papa "$BASE/api/app/visiteurs" | head -c 400
echo ""

echo "=== 4. Le propriétaire AUTORISE ==="
curl -s -b $J/papa -X POST "$BASE/api/app/visiteurs/$DEMANDE_ID" \
  -H "Content-Type: application/json" -d '{"decision":"APPROVED"}'
echo ""

echo "=== 5. Le gardien voit APPROVED et enregistre l'entrée ==="
curl -s -b $J/guard -X POST "$BASE/api/guard/visiteurs/$DEMANDE_ID/entrer"
echo ""

echo "=== 6. Sécurité enfants — l'enfant tente de SORTIR SEUL (badge EXIT) ==="
ENFANT_QR="SMART1|M:cmyapgwik0009s3y2zzg196gh"
curl -s -b $J/guard -X POST "$BASE/api/guard/scan" -H "Content-Type: application/json" \
  -d "{\"code\":\"$ENFANT_QR\",\"direction\":\"EXIT\"}" > $J/exit.json
node -e "const r=JSON.parse(require('fs').readFileSync('/tmp/e2e/exit.json','utf8')).result; console.log('status:', r.status); console.log('reason:', r.reason); console.log('alerts:', JSON.stringify(r.alerts));"

echo "=== 7. L'enfant RENTRE (badge ENTRY) — alerte parent immédiate ==="
curl -s -b $J/guard -X POST "$BASE/api/guard/scan" -H "Content-Type: application/json" \
  -d "{\"code\":\"$ENFANT_QR\",\"direction\":\"ENTRY\"}" > $J/entry.json
node -e "const r=JSON.parse(require('fs').readFileSync('/tmp/e2e/entry.json','utf8')).result; console.log('status:', r.status); console.log('alerts:', JSON.stringify(r.alerts));"

echo "=== 8. Notifications du parent (enfant rentré + sortie bloquée + visiteur) ==="
curl -s -b $J/papa "$BASE/api/notifications" > $J/notifs.json
node -e "
const d=JSON.parse(require('fs').readFileSync('/tmp/e2e/notifs.json','utf8'));
(d.notifications||[]).slice(0,6).forEach(n=>console.log('- ['+n.type+']', n.title, '|', n.body.slice(0,90)));
"

echo "=== 9. Main courante syndic — journal d'audit ==="
curl -s -b $J/syndic "$BASE/api/manager/journal?limit=10" > $J/journal.json
node -e "
const d=JSON.parse(require('fs').readFileSync('/tmp/e2e/journal.json','utf8'));
console.log('stats:', JSON.stringify(d.stats));
d.entries.slice(0,8).forEach(e=>console.log('-', e.heure.slice(11,16), e.direction, e.personName, '@', e.logementName, 'gardien:', e.scannedByName, e.result));
"
echo "=== FIN — tous les tests exécutés ==="
