# Task 6 — RESIDENT module work record

## Files created

Pages (`src/app/app/`):
- `layout.tsx` — server shell: auth `getAuthorizedUser(["RESIDENT"])`, membership check → `/onboarding`, sticky dark-emerald header (`#052a1f`) with SmartOneLogo + residence/logement names + NotificationsBell; `max-w-2xl` content; bottom tab nav (5 items).
- `bottom-nav.tsx` — client, usePathname active state (emerald text + amber dot), safe-bottom, grid-cols-5, min 56px targets.
- `notifications-bell.tsx` — client, polls `/api/notifications` every 20s, unread amber badge, fires real `new Notification()` for new unread CHILD_HOME/SECURITY when permission granted.
- `duty-pharmacy.ts` — shared helper: `currentDutyPeriod()` (8h–20h=DAY else NIGHT, server local time), `pickDutyPharmacy()` (matching period + isOnDuty → fallback any isOnDuty → null).
- `page.tsx` — ACCUEIL: greeting card, presence chips (X maison / Y absents → /app/house), Mode Absent amber alert, 4 quick actions, "Ma maison en direct" (presenceOfMembers rows), pharmacie de garde card (tel: + Maps), 2 annonces, mes 3 signalements. All server `db.*` queries.
- `house/page.tsx` + `house-client.tsx` — QR Maison (QrImage 200 + code MAISON-XXXX + QrDownloadButton), présence list, 15 derniers scans (LogIn/LogOut + StatusBadge result), primary-only: Ajouter membre Dialog (POST /api/app/members), supprimer membre AlertDialog (DELETE), Mode Absent Switch + datetime-local start/end (POST /api/app/absence).
- `invite/page.tsx` + `invite-client.tsx` — Tabs Inviter / Mes invitations (count) / Événement. Type select GUEST/DELIVERY/ARTISAN; DELIVERY hides fields + 15-min info alert + "Générer QR livreur"; date + heure début/fin (18:00/22:00). Événement: préfixe + count 2–50 + window → batch QR. List cards: type + status badges (effective EXPIRED when endAt < now), usage x/max, note, Dialog "Voir le QR" (invitationQrPayload, 140), real wa.me share with residence/logement/code/validity, Révoquer (PATCH) if ACTIVE, Supprimer (AlertDialog) if unused. Multi-logement select when user has several memberships.
- `services/page.tsx` + `services-client.tsx` — Tabs Artisans/Adresses/Santé/Pharmacies with counts; rating amber star, BadgeCheck "Vérifié", zone + km; artisan availability badge + priceRange + Réserver Dialog (date+heure) → POST book → toast "QR d'accès généré pour l'artisan"; doctor houseCall badge; address line; pharmacies: top "Pharmacie de garde — jour/nuit" card (or empty message) + all pharmacies with Jour/Nuit badge. Appeler (tel:) + Itinéraire (googleMapsUrl) everywhere.
- `shopping/page.tsx` + `shopping-client.tsx` — add (name + qty), toggle done (PATCH), delete (DELETE), remaining counter, "Envoyer à la supérette" (wa.me deep link listing undone items `name xqty`, disabled at 0, toast on click).
- `announcements/page.tsx` — pinned first, Pin badge, formatDateTime, whitespace-pre-line, empty state.
- `reports/page.tsx` + `reports-client.tsx` — list with photo thumbnails (base64 from DB), StatusBadge status, timeAgo; Dialog Signaler: file input accept image/* capture=environment → canvas compression (max 480px, JPEG 0.7) → data URL; POST /api/app/reports.
- `profile/page.tsx` + `profile-client.tsx` — profile card (avatar, formatPhone, badges), QR personnel (memberQrPayload, 220 + download + caption), rattachements (type label + "Principal" badge), real `Notification.requestPermission()` button with confirmation notification, logout → POST /api/auth/logout → replace /login.
- `notifications/page.tsx` — client, polls 15s, unread highlighted bg-accent/40, type icon mapping (Baby/ShieldAlert/Megaphone/Camera/QrCode/Info), click → mark one read, "Tout marquer comme lu".

API routes (`src/app/api/app/`):
- `access.ts` — membership resolvers (primary-first ordering).
- `absence/route.ts` POST — primary-only (403 else), date validation, notifies staff+primary (SECURITY) on real activation.
- `members/route.ts` POST/DELETE — primary-only; normalizePhone; existing user → duplicate check 409 else create membership; new user → User{RESIDENT, isVerified:false} + membership; notify INVITATION. DELETE scoped to same logement, never deletes user row, refuses removing primary.
- `invitations/route.ts` GET/POST — GET across all membership logements; POST DELIVERY (now +15min, maxUses 1), GUEST/ARTISAN (date+time window validation), batch (2–50 clamp, `{prefix} {i}`), qrCode generateInvitationCode, status ACTIVE.
- `invitations/[invitationId]/route.ts` PATCH (revoke, ownership + ACTIVE check) / DELETE (only usedCount===0).
- `services/route.ts` GET — grouped by category + duty pharmacy + period.
- `services/[serviceId]/book/route.ts` POST — ARTISAN only, window validation (endAt = +3h default), creates Invitation ARTISAN note "Réservation via SmartOne Services", notifies primary users "Artisan réservé".
- `announcements/route.ts` GET — residence announcements pinned first.
- `reports/route.ts` GET/POST — photo validation (data:image/, < 500 000 chars), notifies residence staff (REPORT).
- `shopping/route.ts` GET/POST/PATCH/DELETE — scoped to membership logement, qty clamp 1–99.
- `summary/route.ts` GET — presence + unreadCount + dutyPharmacy + 2 latest announcements.

## Decisions
- Shared client-side helpers (`callApi`) duplicated per *-client.tsx instead of a global helper (keeps each interactive module self-contained; both are tiny).
- `NotificationsBell`/`BottomNav` live under `src/app/app/` (not src/components) to respect the file-scope hard rule.
- Effective status: stored status ACTIVE + endAt < now displays as EXPIRED badge (guard app flips status on scan; display stays truthful between scans).
- eslint-disable comments for `@next/next/no-img-element` NOT used: rule is disabled project-wide in eslint.config.mjs, and ESLint 9 flags unused directives as warnings (verified by lint run). Plain `<img>` used for base64 photos (real user content).
- Multi-membership users: invite page offers a logement selector (form posts logementId; API validates membership). Other pages use primary-first logement.
- Accueil date/invite default date computed server-side and passed as prop (avoids SSR/client timezone hydration mismatch).
- DELIVERY QR: guestName defaults to "Livreur" server-side if absent.
- Test artifacts (test report, batch invitations, test member user, test notifications) cleaned from DB after verification; absence state reset.

## Verification done
- `bun run lint`: 0 problems in resident module (remaining 4 errors/2 warnings pre-exist in out-of-scope files: scripts/make-icons.cjs, src/app/onboarding/onboarding-client.tsx, src/components/smartone/*).
- `bunx tsc --noEmit`: clean for resident module (remaining errors pre-exist in out-of-scope files).
- E2E with seeded resident (Awa Ndiaye, Villa 12, +221776000000) via OTP demo flow: all 9 pages 200; artisan booking, GUEST/DELIVERY/batch invitations, revoke/delete, members add+delete, absence on/off (+ real SECURITY notification), shopping CRUD, report creation + 500Ko photo rejection, non-primary (Omar) correctly 403 on absence/members but allowed on invitations/shopping; notifications mark-all/one read.
- dev.log: no compile/runtime errors for the module.
