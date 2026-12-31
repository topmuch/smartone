import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  BadgeCheck,
  BellRing,
  Building2,
  CalendarDays,
  Camera,
  Clock,
  Crown,
  GraduationCap,
  Home,
  KeyRound,
  LogOut,
  MapPin,
  Megaphone,
  MoonStar,
  Phone,
  ReceiptText,
  ShieldAlert,
  ShieldCheck,
  ShoppingCart,
  QrCode,
  Sparkles,
  Store,
  Users,
  UserRoundCheck,
  Wrench,
} from "lucide-react";
import { getAuthorizedUser, getSessionUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getOrgModuleStates } from "@/core/modules";
import { residenceOrgKey } from "@/core/modules-catalog";
import { presenceOfMembers, presenceOfStaffForLogement } from "@/lib/scan";
import { runSweep } from "@/lib/sweep";
import { morningSummaryFor } from "@/lib/assistant";
import { hasOtherProductContexts } from "@/core/contexts";
import { pickDutyPharmacy } from "./duty-pharmacy";
import VisiteursEnAttente from "./visiteurs-en-attente";
import { SosButton } from "./sos-button";
import DemoButton from "./demo-button";
import { UserAvatar, colorForId } from "@/components/smartone/UserAvatar";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { MEMBER_TYPE_LABELS, REPORT_STATUS_LABELS, STAFF_TYPE_LABELS } from "@/lib/constants";
import { cn, formatDate, formatDateTime, formatTime, googleMapsUrl, timeAgo } from "@/lib/utils";

const QUICK_ACTIONS: { href: string; label: string; icon: typeof QrCode; moduleKey?: string }[] = [
  { href: "/app/invite", label: "Inviter", icon: QrCode, moduleKey: "invitations" },
  { href: "/app/reports", label: "Signaler", icon: Camera, moduleKey: "signalements" },
  { href: "/app/shopping", label: "Courses", icon: ShoppingCart, moduleKey: "courses" },
  { href: "/app/services", label: "Services", icon: Wrench },
];

// Modules pilotés par le SuperAdmin — chacun disparaît des menus et écrans
// de la résidence si le SuperAdmin le désactive (données conservées).
const MODULES: { href: string; label: string; desc: string; icon: typeof QrCode; moduleKey?: string }[] = [
  { href: "/app/invite", label: "Inviter", desc: "QR visiteur + WhatsApp", icon: QrCode, moduleKey: "invitations" },
  { href: "/app/staff", label: "Mon personnel", desc: "Cartes QR permanentes", icon: UserRoundCheck, moduleKey: "personnel" },
  { href: "/app/invoices", label: "Mes factures", desc: "Charges, eau, électricité", icon: ReceiptText, moduleKey: "factures" },
  { href: "/app/announcements", label: "Annonces", desc: "Informations du syndic", icon: Megaphone, moduleKey: "annonces" },
  { href: "/app/reports", label: "Signaler", desc: "Un problème ? Photo + suivi", icon: Camera, moduleKey: "signalements" },
  { href: "#sos", label: "SOS", desc: "Alerte immédiate guérite + secours", icon: ShieldAlert, moduleKey: "sos" },
];

// Modules de quartier & services — restaurés sur l'accueil (étaient relégués
// dans l'onglet Services), chacun activable/désactivable par organisation.
const MODULES_QUARTIER: { href: string; label: string; desc: string; icon: typeof Store; moduleKey?: string }[] = [
  { href: "/app/marketplace", label: "Marketplace", desc: "Boutiques, livraison villa, Wave/OM", icon: Store, moduleKey: "marketplace" },
  { href: "/app/rentals", label: "Locations", desc: "Airbnb, accès temporaires", icon: KeyRound, moduleKey: "locations" },
  { href: "/app/lessons", label: "Cours à domicile", desc: "Profs validés par le syndic", icon: GraduationCap, moduleKey: "cours" },
  { href: "/app/concierge", label: "Conciergerie", desc: "Service premium 24/7", icon: Crown, moduleKey: "conciergerie" },
  { href: "/app/community", label: "Communauté", desc: "Événements, groupes, sondages", icon: CalendarDays, moduleKey: "communaute" },
  { href: "/app/amenities", label: "Espaces communs", desc: "Piscine, tennis, salle de fête", icon: Building2, moduleKey: "espaces" },
  { href: "/app/maison", label: "Maison intelligente", desc: "Porte, alarme, clim, eau — QR Maison", icon: Home, moduleKey: "maison" },
  { href: "/app/classifieds", label: "Petites annonces", desc: "Entre voisins vérifiés", icon: Wrench, moduleKey: "classifieds" },
  { href: "/app/security", label: "Sécurité avancée", desc: "Plaques, événements de sécurité", icon: ShieldCheck, moduleKey: "securite" },
];

export default async function AccueilPage() {
  // Contextes étanches : /app est l'espace RÉSIDENT (cité). Les autres rôles
  // sont redirigés vers LEUR espace, jamais vers la page de connexion.
  const sessionUser = await getSessionUser();
  if (!sessionUser) redirect("/login?next=/app");
  if (sessionUser.role === "MANAGER") redirect("/manager");
  if (sessionUser.role === "GUARD") redirect("/guard");
  if (sessionUser.role === "SUPERADMIN") redirect("/superadmin");
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/organisations");

  // Planificateur : rappels réservations, relances factures, expiration annonces, alertes personnel
  void runSweep().catch(() => undefined);

  const memberships = await db.logementMember.findMany({
    where: { userId: user.id },
    include: { logement: { include: { residence: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  const main = memberships.find((m) => m.isPrimary) ?? memberships[0];
  if (!main) {
    // Utilisateur multi-produits sans logement cité (parent, directeur, patron...) → hub organisations
    const orgsCount = await db.membreOrganisation.count({ where: { userId: user.id, status: "ACTIVE" } });
    redirect(orgsCount > 0 ? "/organisations" : "/onboarding");
  }
  const { logement } = main;
  const residence = logement.residence;

  // Modules activés pour CETTE résidence (pilotés par le SuperAdmin) —
  // menus filtrés serveur : un module activé apparaît à la prochaine ouverture
  // d'écran, sans réinstallation ni déconnexion.
  const moduleStates = await getOrgModuleStates(residenceOrgKey(residence.id), "CITE");
  const quickActions = QUICK_ACTIONS.filter((a) => {
    const k = a.moduleKey;
    return !k || moduleStates[k] !== false;
  });
  const visibleModules = MODULES.filter((m) => {
    const k = m.moduleKey;
    return !k || moduleStates[k] !== false;
  });
  const visibleQuartier = MODULES_QUARTIER.filter((m) => {
    const k = m.moduleKey;
    return !k || moduleStates[k] !== false;
  });

  // Lien de changement d'espace (école / commerce) si le compte est multi-produits.
  const hasOtherSpaces = await hasOtherProductContexts(user.id);

  const [presence, staffPresence, unreadCount, announcements, pharmacies, reports] = await Promise.all([
    presenceOfMembers(logement.id),
    presenceOfStaffForLogement(logement.id),
    db.notification.count({ where: { userId: user.id, read: false } }),
    db.announcement.findMany({
      where: { residenceId: residence.id },
      orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
      take: 2,
    }),
    db.service.findMany({ where: { category: "PHARMACY", available: true }, orderBy: [{ distanceKm: "asc" }] }),
    db.report.findMany({
      where: { authorId: user.id },
      orderBy: { createdAt: "desc" },
      take: 3,
    }),
  ]);

  // Alertes sécurité (SECURITY + SOS) séparées des messages ordinaires — badge dédié rouge.
  const securityUnread = await db.notification.count({
    where: { userId: user.id, read: false, type: { in: ["SECURITY", "SOS"] } },
  });
  const ordinaryUnread = Math.max(0, unreadCount - securityUnread);

  const dutyPharmacy = pickDutyPharmacy(pharmacies);
  // « Ma maison en direct » : chaque personne (membre OU personnel) a un statut
  // réel issu des scans de guérite. Les compteurs correspondent à la liste :
  // à la maison = 🟢 · absents = 🔵 sorti(e) + ⚪ pas encore rentré(e).
  type DirectRow = {
    key: string;
    name: string;
    label: string;
    photo: string | null;
    colorId: string;
    status: "HOME" | "AWAY" | "UNKNOWN";
    since: string | null; // heure du dernier mouvement pertinent
  };
  const directRows: DirectRow[] = [
    ...presence.map((p) => ({
      key: p.memberId,
      name: p.name,
      label: MEMBER_TYPE_LABELS[p.type] ?? "Membre",
      photo: p.photo,
      colorId: p.userId ?? p.memberId,
      status: p.status as "HOME" | "AWAY" | "UNKNOWN",
      since: p.lastScanAt,
    })),
    ...staffPresence.map((s) => ({
      key: `staff-${s.staffId}`,
      name: s.name,
      label: `${STAFF_TYPE_LABELS[s.type] ?? "Personnel"} · personnel de maison`,
      photo: s.photo,
      colorId: s.staffId,
      status: s.status,
      since: s.status === "HOME" ? (s.sinceAt ?? s.lastScanAt) : s.lastScanAt,
    })),
  ];
  const homeCount = directRows.filter((r) => r.status === "HOME").length;
  const absentCount = directRows.length - homeCount;
  const statutLigne = (row: DirectRow): { text: string; cls: string } => {
    const heure = row.since ? formatTime(row.since) : "";
    if (row.status === "HOME") return { text: `🟢 À la maison depuis ${heure}`, cls: "text-emerald-800" };
    if (row.status === "AWAY") return { text: `🔵 Sorti(e) à ${heure}`, cls: "text-blue-800" };
    return { text: "⚪ Pas encore rentré(e) aujourd'hui", cls: "text-stone-500" };
  };
  const firstName = user.name.split(" ")[0] ?? user.name;
  const now = new Date();
  const morningSummary = await morningSummaryFor(user.id).catch(() => null);

  return (
    <div className="flex flex-col gap-4">
      {/* Salutation */}
      <section className="rounded-2xl bg-[#052a1f] p-5 text-emerald-50 shadow-md" aria-labelledby="greeting-title">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-medium uppercase tracking-widest text-emerald-300/80">{formatDate(now)}</p>
            <h1 id="greeting-title" className="mt-1 truncate text-2xl font-bold tracking-tight">
              Bonjour {firstName}
            </h1>
            <p className="mt-1 text-sm text-emerald-100/85">
              {logement.name} · {residence.name} ({residence.neighborhood})
            </p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-2">
            {user.isVerified && (
              <Badge className="gap-1 bg-emerald-400/15 text-emerald-100 border-emerald-300/30">
                <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Résident vérifié
              </Badge>
            )}
            {/* Compteur « non lus » détaillé : alertes sécurité (rouge, toujours en premier)
                séparées des messages ordinaires. */}
            {securityUnread > 0 && (
              <Link
                href="/app/notifications"
                className="inline-flex animate-pulse items-center gap-1.5 rounded-full bg-red-600 px-3 py-1 text-xs font-bold text-white"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                {securityUnread} alerte{securityUnread > 1 ? "s" : ""} sécurité
              </Link>
            )}
            {ordinaryUnread > 0 && (
              <Link
                href="/app/notifications"
                className="inline-flex items-center gap-1.5 rounded-full bg-amber-400 px-3 py-1 text-xs font-bold text-emerald-950"
              >
                <BellRing className="h-3.5 w-3.5" aria-hidden="true" />
                {ordinaryUnread} message{ordinaryUnread > 1 ? "s" : ""} non lu{ordinaryUnread > 1 ? "s" : ""}
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* Visiteurs sans QR — validation instantanée (le gardien enregistre, le propriétaire tranche) */}
      <VisiteursEnAttente />

      {/* Multi-produits : discret changement d'espace si le compte a aussi une école / un commerce */}
      {hasOtherSpaces && (
        <Link
          href="/organisations"
          className="flex items-center justify-between rounded-2xl border border-blue-200 bg-blue-50/70 p-3.5 text-sm transition-colors hover:bg-blue-100/70"
        >
          <span className="flex min-w-0 items-center gap-2.5 font-medium text-blue-900">
            <ArrowRight className="h-4 w-4 shrink-0 rotate-180" aria-hidden="true" />
            Vous avez d&apos;autres espaces SmartOne (école, commerce)
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />
        </Link>
      )}

      {/* Actions rapides */}
      <section aria-label="Actions rapides" className={cn("grid gap-3", quickActions.length === 4 ? "grid-cols-4" : "grid-cols-3")}>
        {quickActions.map((action) => {
          const Icon = action.icon;
          return (
            <Link
              key={action.href}
              href={action.href}
              className="flex min-h-[84px] flex-col items-center justify-center gap-2 rounded-2xl border border-border bg-card p-3 text-center transition-colors hover:bg-muted"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <span className="text-xs font-semibold text-foreground">{action.label}</span>
            </Link>
          );
        })}
      </section>

      {/* Ma maison en direct — JUSTE SOUS les actions rapides (point 4), statuts
          réels issus des scans de guérite (membres + personnel de maison). */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
          <div className="min-w-0">
            <CardTitle className="text-base">Ma maison en direct</CardTitle>
            <CardDescription>Qui est à la maison en ce moment — vu par la guérite</CardDescription>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <DemoButton />
            <Button asChild variant="ghost" size="sm" className="text-emerald-700 hover:text-emerald-800">
              <Link href="/app/house">
                Tout voir <ArrowRight className="ml-1 h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col divide-y divide-border">
          {/* Compteurs alignés sur la liste affichée (aucun compteur fantôme) */}
          <div className="flex gap-2 pb-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800">
              🟢 {homeCount} à la maison
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-stone-100 px-2.5 py-1 text-xs font-bold text-stone-600">
              ⚪ {absentCount} absent{absentCount > 1 ? "s" : ""} ou pas encore rentré{absentCount > 1 ? "s" : ""}
            </span>
          </div>
          {directRows.length === 0 && (
            <p className="py-3 text-sm text-muted-foreground">
              Aucun membre rattaché à ce logement pour le moment.
            </p>
          )}
          {directRows.map((row) => {
            const ligne = statutLigne(row);
            return (
              <div key={row.key} className="flex items-center gap-3 py-2.5">
                <UserAvatar name={row.name} photo={row.photo} color={colorForId(row.colorId)} className="h-10 w-10" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold">{row.name}</p>
                  <p className="text-xs text-muted-foreground">{row.label}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <span className={cn("text-right text-xs font-bold", ligne.cls)}>{ligne.text}</span>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {/* SOS Santé — reste visible juste après Ma maison (point 4 : sans scroller) */}
      <section aria-label="Urgence santé" id="sos">
        <SosButton />
        <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
          Alerte immédiate : sécurité de la résidence, médecin de garde et membres principaux — avec position et présences.
        </p>
      </section>

      {/* Services & vie de résidence — tuiles filtrées par modules activés */}
      <section aria-label="Services de la résidence">
        <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-muted-foreground">Vie de résidence</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {visibleModules.map((m) => {
            const Icon = m.icon;
            const isAnchor = m.href.startsWith("#");
            const inner = (
              <>
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span className="text-sm font-semibold leading-tight">{m.label}</span>
                <span className="text-[11px] leading-tight text-muted-foreground">{m.desc}</span>
              </>
            );
            return isAnchor ? (
              <a
                key={m.href}
                href={m.href}
                className="flex flex-col gap-1.5 rounded-2xl border border-red-200 bg-red-50/40 p-3.5 transition-colors hover:bg-red-50"
              >
                {inner}
              </a>
            ) : (
              <Link
                key={m.href}
                href={m.href}
                className="flex flex-col gap-1.5 rounded-2xl border border-border bg-card p-3.5 transition-colors hover:bg-muted"
              >
                {inner}
              </Link>
            );
          })}
        </div>
      </section>

      {/* Modules de quartier — restaurés sur l'accueil, filtrés par modules activés */}
      {visibleQuartier.length > 0 && (
        <section aria-label="Services du quartier">
          <h2 className="mb-2 text-sm font-bold uppercase tracking-wide text-muted-foreground">Services du quartier</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {visibleQuartier.map((m) => {
              const Icon = m.icon;
              return (
                <Link
                  key={m.href}
                  href={m.href}
                  className="flex flex-col gap-1.5 rounded-2xl border border-border bg-card p-3.5 transition-colors hover:bg-muted"
                >
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-semibold leading-tight">{m.label}</span>
                  <span className="text-[11px] leading-tight text-muted-foreground">{m.desc}</span>
                </Link>
              );
            })}
          </div>
          <p className="mt-2 text-center text-[11px] text-muted-foreground">
            Artisans, médecins et pharmacies de garde dans l&apos;onglet{" "}
            <Link href="/app/services" className="font-semibold text-emerald-700 underline underline-offset-2">
              Services
            </Link>
            .
          </p>
        </section>
      )}

      {/* Résumé du matin — Assistant IA (module « assistant ») */}
      {morningSummary && moduleStates.assistant !== false && (
        <section className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4" aria-label="Résumé du matin">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
              <h2 className="text-sm font-bold text-emerald-900">Résumé du matin — Assistant IA</h2>
            </div>
            <Link href="/app/assistant" className="shrink-0 text-xs font-semibold text-emerald-700 underline underline-offset-2">
              Discuter
            </Link>
          </div>
          <p className="mt-2 text-sm text-stone-700">{morningSummary}</p>
        </section>
      )}

      {/* Mode Absent actif */}
      {logement.absenceActive && (
        <section className="rounded-2xl border border-amber-300 bg-accent p-4 text-accent-foreground">
          <div className="flex items-center gap-2">
            <MoonStar className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h2 className="text-sm font-bold">Mode Absent actif</h2>
          </div>
          <p className="mt-1.5 text-sm">
            Votre logement est signalé en vacances à la guérite
            {logement.absenceStart
              ? ` du ${formatDateTime(logement.absenceStart)}`
              : ""}
            {logement.absenceEnd ? ` au ${formatDateTime(logement.absenceEnd)}` : ""}. Toute entrée déclenche une
            alerte sécurité.
          </p>
          <Button asChild variant="outline" size="sm" className="mt-3 border-amber-400/60 hover:bg-amber-100">
            <Link href="/app/house">Gérer le Mode Absent</Link>
          </Button>
        </section>
      )}

      {/* Pharmacie de garde */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Pharmacie de garde</CardTitle>
          <CardDescription>La plus proche ouverte maintenant</CardDescription>
        </CardHeader>
        <CardContent>
          {dutyPharmacy ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold">{dutyPharmacy.name}</p>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                    <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                    {dutyPharmacy.zone} · {dutyPharmacy.distanceKm.toFixed(1)} km
                  </p>
                </div>
                <Badge className="shrink-0 bg-emerald-100 text-emerald-800 border-emerald-200">De garde</Badge>
              </div>
              <div className="flex gap-2">
                <Button asChild size="sm" className="flex-1 gap-1.5">
                  <a href={`tel:${dutyPharmacy.phone}`}>
                    <Phone className="h-4 w-4" aria-hidden="true" /> Appeler
                  </a>
                </Button>
                <Button asChild size="sm" variant="outline" className="flex-1 gap-1.5">
                  <a href={googleMapsUrl(`${dutyPharmacy.name} ${dutyPharmacy.zone}`)} target="_blank" rel="noopener noreferrer">
                    <MapPin className="h-4 w-4" aria-hidden="true" /> Itinéraire
                  </a>
                </Button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">
              Aucune pharmacie de garde dans votre zone pour le moment.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Annonces (module « annonces ») */}
      {moduleStates.annonces !== false && (
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
          <div>
            <CardTitle className="text-base">Annonces du syndic</CardTitle>
            <CardDescription>{residence.name}</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm" className="text-emerald-700 hover:text-emerald-800">
            <Link href="/app/announcements">
              Tout voir <ArrowRight className="ml-1 h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {announcements.length === 0 && (
            <p className="text-sm text-muted-foreground">Aucune annonce pour le moment.</p>
          )}
          {announcements.map((a) => (
            <Link key={a.id} href="/app/announcements" className="block rounded-xl border border-border p-3 transition-colors hover:bg-muted">
              <p className="text-sm font-semibold">{a.title}</p>
              <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{a.content}</p>
              <p className="mt-1.5 text-[11px] text-muted-foreground">{formatDateTime(a.createdAt)}</p>
            </Link>
          ))}
        </CardContent>
      </Card>
      )}

      {/* Mes signalements (module « signalements ») */}
      {moduleStates.signalements !== false && (
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
          <div>
            <CardTitle className="text-base">Mes signalements</CardTitle>
            <CardDescription>Suivi de vos demandes</CardDescription>
          </div>
          <Button asChild variant="ghost" size="sm" className="text-emerald-700 hover:text-emerald-800">
            <Link href="/app/reports">
              Tout voir <ArrowRight className="ml-1 h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-2.5">
          {reports.length === 0 && (
            <p className="text-sm text-muted-foreground">
              Aucun signalement. Utilisez « Signaler » en cas de problème dans la résidence.
            </p>
          )}
          {reports.map((r) => (
            <div key={r.id} className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{r.location}</p>
                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">{r.description}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">{timeAgo(r.createdAt)}</p>
              </div>
              <StatusBadge status={r.status} label={REPORT_STATUS_LABELS[r.status]} className="shrink-0" />
            </div>
          ))}
        </CardContent>
      </Card>
      )}
    </div>
  );
}
