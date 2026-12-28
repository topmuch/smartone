# Task 7 — Module GUARD (guérite) — Work record

Statut : terminé. Toutes les pages répondent 200 avec une session GUARD, les API renvoient 401 sans session, lint du module OK.

## Fichiers créés (uniquement dans le périmètre autorisé)

### Écrans (`src/app/guard/`)
| Fichier | Type | Rôle |
|---|---|---|
| `layout.tsx` | server | Coquille GUARD : `getAuthorizedUser(["GUARD"])` → redirect `/login?next=/guard`. Barre sombre `bg-[#052a1f]` sticky (SmartOneLogo dark + badge résidence + nom du gardien) + `GuardNav`. Sans résidence → carte "Aucune résidence affectée — contactez le syndic" (children non rendus). |
| `guard-nav.tsx` | client | 3 liens (ScanLine/ClipboardList/History), `usePathname`, actif = bordure ambre + texte émeraude, cibles 48px. |
| `page.tsx` | server | Wrapper : passe `residenceName` au client ; `null` si pas de résidence (layout gère). |
| `scan-client.tsx` | client | Écran scan complet (détail ci-dessous). |
| `expected/page.tsx` | server | Attendus du jour : invitations dont la fenêtre intersecte aujourd'hui (startAt ≤ fin du jour && endAt ≥ début du jour), sections "En cours maintenant" (ACTIVE + now dans la fenêtre, bordure émeraude) / "Plus tard aujourd'hui", cartes grisées + StatusBadge si statut ≠ ACTIVE ou fenêtre passée, chips de compte, empty state. |
| `history/page.tsx` | server | 60 derniers scans de la résidence (join logement, desc) → DTO sérialisés. |
| `history/history-client.tsx` | client | Tabs Tous/Entrées/Sorties/Aujourd'hui avec compteurs, séparateurs de date sticky (Aujourd'hui / Hier / date FR), lignes icône direction + StatusBadge type/résultat + formatDateTime + "par {scannedByName}", scroll max-h-480px + scrollbar custom (balise `<style>` locale). |
| `types.ts` | — | DTOs partagés `GuardScanDto` / `GuardInvitationDto` (source unique typée écrans ⇄ API). |

### API (`src/app/api/guard/`)
- `scan/route.ts` POST : `requireApiUser(["GUARD"])`, valide `code` non vide + `direction ∈ {ENTRY, EXIT}` + `residenceId`, appelle `processScan(...)` → `jsonOk({ result })`. Erreurs : 400 corps/direction, 403 sans résidence, 500 traitement.
- `expected/route.ts` GET : mêmes critères "aujourd'hui" que la page → `jsonOk({ invitations: GuardInvitationDto[] })`.
- `history/route.ts` GET : params `limit` (défaut 60, clamp 1–200), `direction` (ENTRY|EXIT optionnel), `today=1` → `jsonOk({ scans: GuardScanDto[] })`.

## Écran scan (scan-client.tsx) — décisions techniques
1. **Sens du passage** : deux gros toggles 56px "Entrée" (émeraude actif) / "Sortie" (stone actif), défaut ENTRY.
2. **Caméra** : import dynamique `html5-qrcode` (déjà dans package.json — aucun install), instance sur `#guard-reader` toujours monté (overlay opaque au-dessus → pas de souci d'ordre de montage), config `{ fps: 10, qrbox: 220×220 }`, `facingMode: "environment"`. Toggle "Arrêter la caméra", cleanup au démontage (`stop().then(clear)`).
   - StrictMode (activé dans next.config) double-monte les effets → `unmountedRef` est **réinitialisé à false au montage** sinon la caméra devient inutilisable en dev.
   - Course critique gérée : si `stop`/démontage pendant `start()` en vol → libération caméra (`scannerRef.current !== scanner`).
   - Erreurs mappées en français (permission refusée / pas de caméra / caméra occupée / générique) + bouton Réessayer + rappel saisie manuelle.
3. **Throttle scans** : 2500 ms par ref, et skip si overlay résultat ouvert ou soumission en cours (empêche la re-consommation d'un QR maintenu devant la caméra — un usage invitation est unique).
4. **ResultScreen** : overlay plein écran (role=dialog), carte émeraude "ACCÈS AUTORISÉ" (ShieldCheck, memberTypeLabel badge ou StatusBadge personType, Destination + résidence/quartier, direction + heure, raison, alertes ambre AlertTriangle) / rouge "ACCÈS REFUSÉ" (ShieldX, raison proéminente) / ambre "QR EXPIRÉ" (Clock). Animation CSS pure via `@keyframes guardPop` injecté dans le composant (aucun framer-motion).
5. **Feedback haptique/sonore** : `navigator.vibrate([100,50,100])` + 2 bips Web Audio (autorisé), `vibrate(300)` + buzz grave (refusé), `vibrate(180)` + bip médian (expiré) — try/catch, ref anti double-déclenchement StrictMode.
6. **Saisie manuelle** : Input `INV-XXXXXX ou code QR collé` (h-12, focus auto après "Nouveau scan") + bouton Vérifier avec Loader2 ; enter = submit du form.
7. **Derniers scans** : GET `/api/guard/history?limit=5` au montage + après chaque scan, rafraîchissement manuel, skeletons au premier chargement, empty state.
8. Typage : `import type { ScanResult } from "@/lib/scan"` (type-only, rien du runtime serveur ne fuite côté client) ; erreurs réseau/HTTP → toast sonner ; aucun `any`, aucun console.log.

## Vérifications effectuées (données réelles, seed existant)
- Session gardien via OTP dev (`+221775550000` Cheikh Ndiaye, Résidence Les Almadies).
- Pages `/guard`, `/guard/expected`, `/guard/history` → 200 (307 vers login sans session).
- Scan `INV-68FE89` (Aïssatou Ba, GUEST) ENTRY → AUTHORIZED ; re-scan → DENIED "usage unique épuisé" ; code inconnu → DENIED ; direction invalide → 400.
- Scan membre enfant ENTRY → AUTHORIZED + alerte "Alerte enfant envoyée aux parents" ; membre EXIT → AUTHORIZED.
- API history (limit/today/direction) et expected : conformes (invitations consommées passent en USED).
- `bunx eslint src/app/guard src/app/api/guard` → 0 problème. `bun run lint` global : 4 erreurs préexistantes **hors périmètre** (scripts/make-icons.cjs, onboarding-client, avertissements img) — non touchées (règle : ne pas modifier d'autres modules).
- `dev.log` : contient uniquement un EADDRINUSE historique antérieur au développement (une instance antérieure tourne déjà sur :3000 et sert les routes correctement — toutes vérifiées 200/JSON). Aucune erreur de compilation du module guard.

## Notes pour les agents suivants
- Les types d'échange gardiens sont dans `src/app/guard/types.ts` — réutilisez-les si vous branchez d'autres vues sur `/api/guard/*`.
- `/api/guard/expected` renvoie `usedCount`/`maxUses` : affichable côté syndic si besoin.
- Le composant `ResultScreen` est local à `scan-client.tsx` (non exporté) pour rester dans le périmètre du task 7.
- Point d'attention global : `src/lib/scan.ts` comporte 2 erreurs tsc préexistantes (`scanId` en excès dans les littéraux retournés — propriété absente du type `ScanResult`). Non corrigé ici (fichier partagé hors périmètre) ; sans impact runtime sur le module guard.
