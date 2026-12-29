# Task B — MODULE SMART BUSINESS — Work record

Statut : terminé. 9 routes API + 4 écrans + planificateur d'alertes. `bunx tsc --noEmit` global : 0 erreur. ESLint module : 0 problème. Test E2E réel exécuté (35 vérifications) puis données de test supprimées.

## Fichiers créés / modifiés

### Core (nouveau)
- `src/core/business.ts` — cœur du module : helpers horaires Dakar (jourIso, jourSemaineIso 1=lundi, minutesDuJour, labelHeure, debutDuJour), normalizeHoraireParJour (validation "1".."7"), `presencesDuJour(orgId, {uniteId?, sujetId?})` (dernier scan ACCEPTED du jour = présent, entreeAt/sortieAt/retard depuis deviceMeta), `heureOuvertureMinutesDuJour` (affectation du jour sinon horaire boutique), **`processPointage()`** (logique anti-triche partagée BYOD/pointeuse : direction auto, selfie obligatoire, GPS haversine + rayon, retard, journal ACCEPTED/REFUSED, statut boutique OUVERTE/FERMEE + notifications PATRON/MANAGER type BUSINESS push), **`sweepBusinessAlerts(now)`** (par org BUSINESS active, SweepState `business-ouverture-<orgId>` throttlé 60 s : alerte « toujours fermée » à openHour+absenceMinute [config alertes.absenceMinute, défaut 15] flag alerteOuverture + alerte individuelle « <Prénom> n'a pas pointé à la boutique X » flag alerteAbsence).

### API (nouveau) — pattern `requireApiUser([])` + `requireMembre(orgId, userId, roles, user.role)`
- `api/business/boutiques/route.ts` — GET/POST (PATRON|MANAGER) + PATCH (PATRON). POST génère code `BQE-` + 4 chars alphanum sûrs. PATCH fusionne details JSON (lat/lng/rayonM/horaireParJour) et active.
- `api/business/employes/route.ts` — GET (état du jour PRESENT/SORTI/ABSENT/A_VENIR + retard) / POST (normalizePhone +221, User créé au besoin, garde « déjà membre avec un autre rôle », Employe + totpSecret newTotpSecret(), affectations validées : boutique BOUTIQUE de l'org, days 1-7, startHour<endHour) / PATCH (réécriture transactionnelle des affectations).
- `api/business/employe/qr/route.ts` — GET (EMPLOYE) : `buildRotatifQr` + `totpSecondsRemaining` + selfieRefUrl + profil + affectations actives + `attenduAujourdhui` + historique 7 jours (40 scans). Le secret ne quitte jamais le serveur.
- `api/business/employe/selfie/route.ts` — POST (EMPLOYE) : dataURL `data:image/` ≤ 700 000 chars → Employe.selfieRefUrl.
- `api/business/pointage/route.ts` — POST BYOD (EMPLOYE) : garde employé actif + **affecté à la boutique** (403 sinon, sans journal), selfie dataURL requis, GPS, puis `processPointage` method `QR_UNITE`. Refus anti-triche = HTTP 200 `{status:"REFUSED", reasonCode, reason}`.
- `api/business/scan-rotatif/route.ts` — POST (PATRON|MANAGER|GARDIEN) : parseRotatifQr → employé de l'org → verifyRotatifQr ±1 fenêtre ; code invalide/périmé/inconnu → appendScan REFUSED (QR_EXPIRE | EMPLOYE_INCONNU | EMPLOYE_INACTIF) + réponse REFUSED ; QR valide → `processPointage` method `QR_ROTATIF` (scanner = le patron). Réponse enrichie `{employe:{name, poste}}`.
- `api/business/dashboard/route.ts` — GET (PATRON|MANAGER) : grille boutiques (statut, openedAt/By, employésPresents, horaireDuJour, alerte calculée), employés du jour (PRESENCE/SORTI/ABSENT/A_VENIR), compteurs, `verifyScanChain` (integrité), 5 dernières notifications type BUSINESS du user.
- `api/business/journal/route.ts` — GET (PATRON|MANAGER) ?uniteId&employeId&sujetId&du&au (YYYY-MM-DD) &limit (1..300, défaut 100) : scans EMPLOYE ACCEPTED **et REFUSED** (preuves anti-triche), retardMinutes déduit de deviceMeta, `hasSelfie` booléen (pas de dataURL dans le payload).
- `api/business/paie/route.ts` — GET (PATRON) sans mois = périodes (total, nb employés), avec ?mois = période + lignes triées ; POST (PATRON) {mois "YYYY-MM"} : upsert PeriodePaie, par employé actif : joursTravailles (dates avec ≥1 ENTRY), retardMinutes (somme deviceMeta des ENTRY), heuresSupMinutes (EXIT au-delà de endHour de l'affectation de la boutique), absences (jours d'affectation du mois sans ENTRY, **jours futurs exclus si mois courant**), montantBase = salaireBase − round(salaireBase/26×absences) (plancher 0), montantSup = round(sup/60×taux), fiche PDF par employé via `buildPdf` (src/lib/pdf.ts) stockée en dataURL dans LignePaie.pdfUrl + PDF récap global renvoyé dans pdfUrl.

### Planificateur (modification minimale — seul fichier existant touché)
- `src/lib/sweep.ts` — import de `sweepBusinessAlerts` + ajout dans le tableau `Promise.allSettled` + une ligne de doc. Rien d'autre n'a été modifié.

### Écrans (nouveau, mobile-first FR)
- `src/app/business/page.tsx` — wrapper serveur : `getAuthorizedUser([])` → redirect `/login?next=/business`, déclenche `runSweep()` (throttlé) au chargement.
- `src/app/business/dashboard-client.tsx` — sélection d'org via GET /api/core/organisations (type BUSINESS, PATRON/MANAGER, mémorisée localStorage), **poll dashboard 10 s**, 4 compteurs, dernières alertes BUSINESS, Tabs Boutiques (vert ouverte / rouge fermée+alerte, horaire du jour, présents) / Employés du jour (badges + retards) / Journal (filtres boutique+employé+du/au, refus avec raison traduite, badge chaîne d'intégrité).
- `src/app/business/employes/page.tsx` + `employes-client.tsx` — liste employés (état du jour, salaire, affectations), dialog création/édition (poste, type salaire, base, taux sup, switch actif, éditeur d'affectations : boutique + jours Lun-Dim + startHour/endHour), section Boutiques avec dialog création (nom, horaires, jours, rayon, lat/lng optionnels) → QR mur BQE-XXXX.
- `src/app/business/employe/page.tsx` + `employe-client.tsx` — PWA EMPLOYÉ : gros QR rotatif (QrImage) + compte à rebours 30 s (tick local 1 s, refetch /qr toutes les 10 s + refetch immédiat à 0), carte « photo de référence manquante » (enrôlement selfie → POST employe/selfie), bouton JE POINTE → dialog caméra getUserMedia frontal + géolocalisation parallèle (messages d'erreur explicites) → capture canvas 320 px JPEG 0.6 (miroir) → POST pointage → écran résultat (Entrée/Sortie acceptée + heure + retard, ou REFUSED avec raison), historique 7 jours.
- `src/app/business/paie/page.tsx` + `paie-client.tsx` — input month + « Calculer le mois » (POST), périodes déjà calculées en chips, cartes par employé (jours, retards, sup, absences, base/sup/total) + lien fiche PDF (dataURL) + bandeau téléchargement récap PDF.
- `src/app/business/use-orgs.ts` — hook client partagé : charge /api/core/organisations, filtre type BUSINESS + rôles demandés, org mémorisée par rôle (`smartone-business-org-<roles>`), état `denied`.

## Vérifications effectuées (données réelles, test E2E exécuté puis nettoyé)
- Garde : API sans session → 401 ; paie avec session EMPLOYE → 403 ; 4 écrans sans session → 307 vers /login ; avec sessions PATRON/EMPLOYE → 200 (compilation OK).
- BYOD : sans selfie → REFUSED SELFIE_REQUIS ; GPS à ~1,1 km → REFUSED HORS_ZONE avec « distance 1112 m > rayon 150 m » ; sans GPS sur boutique géolocalisée → REFUSED GPS_REQUIS ; en zone → ACCEPTED ENTRY, retardMinutes>0 (openHour affectation), statutBoutiqueJour OUVERTE + notification patron « ouverte à HHhMM » ; re-pointage → EXIT auto + notification « fermée… (Fatou) ».
- Pointeuse : code `EMP-<id>-000000` → REFUSED QR_EXPIRE journalisé ; QR frais de /employe/qr → ACCEPTED ENTRY (direction auto), `{employe:{name:"Fatou Diop"}}`.
- Journal : les 4 motifs de refus présents ; chaîne d'intégrité intacte (≥7 scans) ; dashboard employé PRESENT.
- Paie : 2 lignes ; Fatou jours≥1 + retards cumulés ≥ retard du jour ; Moussa (JOURNALIER 7 000, affecté lun+mar, 9 jours attendus dans le mois sans pointage) → absences 9, montantBase = 7000 − round(7000/26×9) = 4 577 FCFA (formule exacte) ; fiches PDF individuelles + récap en data:application/pdf.
- Sweep : exécution directe de `sweepBusinessAlerts` → alerte « absence au pointage » (Moussa) envoyée une seule fois, flag alerteAbsence posé ; SweepState par org créé.
- `bunx tsc --noEmit` : **0 erreur** (global, y compris le module school de l'agent A une fois son fichier eleves-client.tsx posé). `bunx eslint` module business : 0 problème. dev.log : aucune erreur sur /business et /api/business.

## Incident plateforme (résolu)
Le serveur dev qui tournait depuis 14:06 détenait un client Prisma généré **avant** l'ajout des modèles multi-organisations → toute route utilisant `requireMembre`/`db.membreOrganisation` renvoyait 500 (`db.membreOrganisation is undefined`) — y compris pour le module school. `bunx prisma generate` ne suffit pas (singleton PrismaClient en globalThis + require cache du process). J'ai redémarré le serveur via la commande standard du projet (`bun run dev`, mêmes modalités que le script système) → toutes les routes multi-org fonctionnent. À noter pour les agents suivants : si vous ajoutez des modèles Prisma, un redémarrage du serveur est nécessaire après `prisma generate`.

## Simplifications volontaires (V1)
1. Réouverture d'une boutique le même jour (ENTRY après fermeture) met simplement à jour openedAt/openedBy sans nouvelle notification d'ouverture.
2. `montantBase` : formule unique salaireBase − salaireBase÷26×absences pour tous les salaryType (pas de proratisation journalier/horaire dédiée).
3. Heures sup : pas de plafond ; calcul par EXIT vs endHour de l'affectation de la boutique ; pas de gestion des sorties après minuit.
4. Absences : si plusieurs affectations se chevauchent un même jour, le jour est compté une seule fois (union des dates attendues).
5. GET /api/business/paie réservé PATRON (le manager voit la paie via rien — écran paie patron only), contrairement aux écrans lecture PATRON|MANAGER.
6. Le selfie de la pointeuse (scan-rotatif) est optionnel ; l'affectation de l'employé à la boutique n'est pas revérifiée en mode pointeuse (contrôlée en BYOD).
7. alerteAbsence est un flag unique par boutique/jour (pas par employé) — les absents sont listés dans une seule notification.
8. PDF stockés en dataURL (fiches ~5-8 Ko) plutôt que fichiers sur disque — même pattern de streaming inutile ici, aucune nouvelle dépendance.
9. Middleware non modifié (/business absent de la liste protégée) : la protection se fait dans chaque page serveur + chaque API (requireMembre).
10. Le journal du dashboard filtre `sujetType=EMPLOYE` uniquement (les autres sujets resteront visibles via les écrans des autres produits).
