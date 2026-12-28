# Task 8 — MANAGER (Syndic) back-office + SUPERADMIN console

## Work record

### Files created (22)

Manager pages (`src/app/manager/`)
- `layout.tsx` — server guard `getAuthorizedUser(["MANAGER"])`, redirect `/login?next=/manager`, residence lookup, "Aucune résidence rattachée" state, delegates shell to client component
- `nav-client.tsx` — `ManagerShell`: fixed dark-emerald sidebar `w-60 bg-sidebar` (lg+), mobile sticky top bar + scrollable nav chips, residence badge, logout (POST `/api/auth/logout`), link to landing
- `page.tsx` — dashboard: 5 stat cards (Logements, Résidents distincts, Entrées du jour, Invitations actives, Signalements ouverts), amber "À valider" alert with count + CTA, last 10 scans table (direction icons + StatusBadge), last 5 reports with StatusBadge
- `housings/page.tsx` + `housings-client.tsx` — grid cards: type badge, absence indicator (StatusBadge AWAY), avatar stack (colorForId), real QR Maison (`QrImage` 120px, `houseQrPayload`), `QrDownloadButton`, régénérer (AlertDialog → warn "ancien QR invalide"), rename Dialog, add Dialog (name + VILLA/APPARTEMENT Select), delete only if 0 members (else hint)
- `residents/page.tsx` + `residents-client.tsx` — "À valider" section (unverified users w/ membership): Valider (emerald, notifies user) / Refuser (AlertDialog → removes memberships, deletes account if 0 memberships anywhere); "Résidents & membres": phone format, membership chips with MEMBER_TYPE_LABELS + "Principal", verify/unverify toggle, remove from logement per membership
- `guards/page.tsx` + `guards-client.tsx` — GUARD list (role GUARD + residenceId), add Dialog (name+phone), activate/deactivate via isVerified toggle; note "se connecte avec numéro + OTP"
- `announcements/page.tsx` + `announcements-client.tsx` — publish form (title, Textarea, pinned Switch), notifies allUserIdsOfResidence (ANNOUNCEMENT type), list pinned-first with "Épinglée" amber badge, toggle pin, delete
- `reports/page.tsx` + `reports-client.tsx` — filter tabs (Tous/Reçu/En cours/Résolu with counts), cards with location, description, author+logement, base64 photo `<img>`, RECEIVED→"Démarrer", IN_PROGRESS→"Marquer résolu" (notifies author, REPORT type)
- `stats-lib.ts` — shared `computeManagerStats(residenceId)`: 7 days (fr labels "lun 22"), entries/exits AUTHORIZED buckets, top logement, byType counts, totals/average
- `stats/page.tsx` — server page: stat cards (entrées 7j, moyenne/jour, top logement, total mouvements) + répartition Progress bars + chart card
- `stats/stats-chart.tsx` — recharts BarChart, Entrées `var(--chart-1)` (#059669) / Sorties `var(--chart-2)` (#d97706), YAxis allowDecimals=false, Tooltip, Legend, CartesianGrid dash

Manager APIs (`src/app/api/manager/`) — all `requireApiUser(["MANAGER"])` + cross-residence checks (403/404)
- `housings/route.ts` — POST (create + unique MAISON code), PATCH rename / `{action:"regenerate"}`, DELETE blocked if members>0 (also purges scans/invitations/shoppingItems)
- `residents/route.ts` — GET pending+all, PATCH validate/reject/verify/unverify (reject deletes orphan account incl. sessions/notifications/reports), DELETE `?userId=&logementId=`
- `guards/route.ts` — GET, POST (create or convert RESIDENT w/ 0 memberships; 409 "Téléphone déjà utilisé" otherwise), PATCH activate/deactivate
- `announcements/route.ts` — GET, POST (+notify all residence users, returns notified count), PATCH pin, DELETE
- `reports/route.ts` — GET, PATCH status (+notify author "Votre signalement est passé à « … »")
- `stats/route.ts` — GET aggregates (reuses stats-lib)

Superadmin (`src/app/superadmin/`)
- `layout.tsx` + `nav-client.tsx` — `SuperAdminShell` (Résidences Building2, Gestionnaires UserCog), same dark sidebar, logout
- `page.tsx` + `residences-client.tsx` — global stats (Résidences/Logements/Utilisateurs/Scans du jour), residence cards: joinCode copy-to-clipboard, counts (logements, résidents, scans 7j, syndics "À nommer"), create Dialog (server returns generated joinCode → long toast "Communiquez ce code aux résidents : …"), edit Dialog, delete AlertDialog, regenerate code
- `managers/page.tsx` + `managers-client.tsx` — managers grouped by residence, assign Dialog (phone+name+residence Select), unassign AlertDialog (role→RESIDENT, residenceId null, notification)

Superadmin APIs (`src/app/api/superadmin/`)
- `residences/route.ts` — GET w/ counts+managers, POST (joinCode = 3 alnum of sanitized name + "-XXXX", unique loop), PATCH edit/regenerate, DELETE (400 "Supprimez d'abord les logements…" / staff block; purges announcements+reports)
- `managers/route.ts` — GET, POST (promote existing phone unless SUPERADMIN → 409; notify "Vous êtes maintenant syndic de {residence}"), PATCH unassign

### Endpoints
- Manager: `POST/PATCH/DELETE /api/manager/housings`, `GET/PATCH/DELETE /api/manager/residents`, `GET/POST/PATCH /api/manager/guards`, `GET/POST/PATCH/DELETE /api/manager/announcements`, `GET/PATCH /api/manager/reports`, `GET /api/manager/stats`
- Superadmin: `GET/POST/PATCH/DELETE /api/superadmin/residences`, `GET/POST/PATCH /api/superadmin/managers`

### Decisions
- `stats-lib.ts` lives in `src/app/manager/` (non-route file, imported by page + API) to avoid duplicated aggregates logic.
- Reject/cleanup cascades use explicit deleteMany for required relations (Session, Notification, Report) before user.delete; optional relations (Scan.userId) rely on Prisma default SetNull.
- Housings DELETE purges Scan/Invitation/ShoppingItem rows (required relations) so the delete never hits FK restrict.
- Dates serialized to ISO strings for client props; formatting via shared `formatDateTime/timeAgo/formatPhone`.
- Pinned announcement badge uses shadcn Badge (amber) with Pin icon for palette consistency.
- No framer-motion; CSS-only. No blue/indigo. Strict types, zero `any`, no console.log.

### Verification
- `bunx tsc --noEmit` → 0 errors in task scope (`noUncheckedIndexedAccess` respected).
- `bunx eslint <task scope>` → 0 errors/warnings. Full-repo lint still reports PRE-EXISTING issues in files outside the allowed scope (must NOT be touched per rules): `scripts/make-icons.cjs` (require imports), `src/app/onboarding/onboarding-client.tsx` (undefined `ArrowLeft`), unused eslint-disable warnings in `src/components/smartone/QrImage.tsx` & `UserAvatar.tsx`.
- End-to-end against seeded SQLite: all 7 manager pages + 2 superadmin pages render HTTP 200 with sessions; smoke-tested housing create/rename/regenerate/delete, announcement publish (notified 10 users)+delete, residence create (joinCode `SMO-HMFT`)/regenerate/delete — all cleaned up afterwards.
- Note: during test-artifact cleanup all Session rows were deleted (seed app + temp sessions); users simply re-login via OTP — no data affected.

### Handoff notes for next agents
- `/api/manager/*` and `/api/superadmin/*` follow `requireApiUser(roles)` + `jsonError/jsonOk` conventions; reuse them.
- Guard app (`/guard`) can rely on GUARD users created by `/api/manager/guards` (isVerified=true, residenceId set).
- Residence joinCode format is now `XXX-XXXX` (name-based); resident join flow already matches (uppercase compare).
