import Link from "next/link";
import { SmartOneLogo } from "@/components/smartone/Logo";
import {
  QrCode,
  Home,
  UserCheck,
  Users,
  Building2,
  ShieldCheck,
  BellRing,
  MapPin,
  Phone,
  Smartphone,
  ScanLine,
  BadgeCheck,
  Wrench,
  Pill,
  Megaphone,
  Camera,
  ArrowRight,
  ChevronRight,
  GraduationCap,
  Store,
} from "lucide-react";

const features = [
  {
    icon: ScanLine,
    title: "QR personnel à l'entrée",
    desc: "Chaque membre du logement a son propre QR. Le gardien scanne : autorisé ou refusé, entrées et sorties horodatées.",
  },
  {
    icon: Home,
    title: "QR Maison sur la porte",
    desc: "Un QR unique par logement. En le scannant, votre famille voit en temps réel qui est à la maison, qui est sorti.",
  },
  {
    icon: BellRing,
    title: "Alerte enfant rentré",
    desc: "Quand votre enfant scanne à la guérite, vous recevez une notification instantanée : il est rentré.",
  },
  {
    icon: QrCode,
    title: "Invités & livreurs",
    desc: "QR invité temporaire envoyé par WhatsApp, QR livreur 15 minutes à usage unique, QR en masse pour vos événements.",
  },
  {
    icon: ShieldCheck,
    title: "Mode Absent / Vacances",
    desc: "Vous partez ? Activez le mode : toute entrée sur votre logement déclenche une alerte sécurité + résident.",
  },
  {
    icon: MapPin,
    title: "Vie de la résidence",
    desc: "Bonnes adresses, artisans vérifiés, pharmacie de garde du jour et de la nuit, annonces syndic, signalement en 1 photo.",
  },
];

const roles = [
  {
    icon: Building2,
    name: "Résident",
    desc: "Propriétaire ou locataire principal d'une villa ou d'un appartement.",
  },
  {
    icon: Users,
    name: "Membre Maison",
    desc: "Conjoint, enfants, personnel de maison rattachés à votre logement.",
  },
  {
    icon: ScanLine,
    name: "Gardien / Sécurité",
    desc: "Scanne à l'entrée, voit les autorisations du jour, historique complet.",
  },
  {
    icon: BadgeCheck,
    name: "Syndic / Gestionnaire",
    desc: "Gère la résidence, les annonces, les charges, les signalements, les validations.",
  },
  {
    icon: Phone,
    name: "Prestataire",
    desc: "Artisan, livreur, invité, médecin : accès temporaire par QR.",
  },
];

const steps = [
  {
    title: "Identifiants transmis par votre syndic",
    desc: "Email + mot de passe reçus par WhatsApp. Rattachement à votre résidence et votre logement validé par le syndic.",
  },
  {
    title: "Invitez et laissez entrer",
    desc: "QR personnel pour votre famille, QR temporaires pour vos invités et livreurs.",
  },
  {
    title: "Suivez votre maison en direct",
    desc: "Qui est à la maison, alertes enfants, mode absent, vie de la résidence : tout dans le téléphone.",
  },
];

export default function LandingPage() {
  return (
    <div className="flex min-h-screen flex-col bg-background">
      {/* ── Header ── */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#052a1f]/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1600px] items-center justify-between px-4 sm:px-6">
          <SmartOneLogo dark />
          <nav className="hidden items-center gap-6 text-sm font-medium text-emerald-100/80 md:flex">
            <a href="#fonctionnalites" className="transition-colors hover:text-amber-300">Fonctionnalités</a>
            <a href="#roles" className="transition-colors hover:text-amber-300">Rôles</a>
            <a href="#comment" className="transition-colors hover:text-amber-300">Comment ça marche</a>
            <a href="#connexion" className="transition-colors hover:text-amber-300">Connexions</a>
            <a href="#quartiers" className="transition-colors hover:text-amber-300">Dakar</a>
          </nav>
          <Link
            href="/selection-espace"
            className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-[#3a2c0a] shadow-lg shadow-amber-500/20 transition-all hover:bg-amber-400"
          >
            Se connecter
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </header>

      <main className="flex-1">
        {/* ── Hero ── */}
        <section className="relative overflow-hidden bg-[#052a1f] text-white">
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                "radial-gradient(circle at 20% 30%, #fbbf24 0, transparent 30%), radial-gradient(circle at 80% 70%, #10b981 0, transparent 40%)",
            }}
          />
          <div className="relative mx-auto grid max-w-[1600px] gap-12 px-4 py-16 sm:px-6 lg:grid-cols-2 lg:items-center lg:py-24">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-200">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                Pour les résidences sécurisées de luxe à Dakar
              </span>
              <h1 className="mt-5 text-4xl font-extrabold leading-[1.1] sm:text-5xl lg:text-6xl">
                Savoir qui entre.
                <br />
                Qui est à la maison.
                <br />
                <span className="text-amber-400">Tout depuis le téléphone.</span>
              </h1>
              <p className="mt-6 max-w-xl text-lg leading-relaxed text-emerald-100/80">
                SmartOne remplace le cahier du gardien et les appels à la guérite par un système
                QR en temps réel. Almadies, Ngor, Mermoz, Fann : vivez votre résidence autrement.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/login/resident"
                  className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-6 py-3.5 font-bold text-[#3a2c0a] shadow-xl shadow-amber-500/25 transition-all hover:scale-[1.02] hover:bg-amber-400"
                >
                  <Smartphone className="h-5 w-5" />
                  Rejoindre la beta
                </Link>
                <a
                  href="#fonctionnalites"
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-400/30 px-6 py-3.5 font-semibold text-emerald-100 transition-colors hover:bg-emerald-400/10"
                >
                  Découvrir les fonctionnalités
                  <ChevronRight className="h-4 w-4" />
                </a>
              </div>
              <div className="mt-10 grid max-w-md grid-cols-3 gap-4 text-center">
                {[
                  { value: "< 2 s", label: "pour un scan validé" },
                  { value: "15 min", label: "QR livreur auto-expiré" },
                  { value: "0", label: "cahier papier à la guérite" },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-xl border border-white/10 bg-white/5 p-3">
                    <div className="text-xl font-extrabold text-amber-400">{stat.value}</div>
                    <div className="mt-1 text-[11px] leading-tight text-emerald-100/70">{stat.label}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Mockup téléphone : QR maison temps réel */}
            <div className="relative mx-auto w-full max-w-[340px]">
              <div className="rounded-[2.5rem] border-[6px] border-emerald-950 bg-emerald-950 p-2 shadow-2xl shadow-emerald-950/60 ring-1 ring-emerald-400/20">
                <div className="overflow-hidden rounded-[2rem] bg-[#faf9f6] text-[#1c2420]">
                  <div className="bg-[#065f46] px-4 pb-6 pt-5 text-white">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-emerald-200/80">Ma maison</p>
                    <p className="mt-0.5 text-xl font-bold">Villa 12 · Les Almadies</p>
                  </div>
                  <div className="-mt-4 mx-4 rounded-2xl border border-[#e5e2d9] bg-white p-4 shadow-lg">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wide text-[#78716c]">Présents</span>
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">2 sur 4</span>
                    </div>
                    <div className="mt-3 space-y-2.5">
                      {[
                        { n: "Omar Ndiaye", s: "Conjoint", h: "16:04", home: true },
                        { n: "Fatou Ndiaye", s: "Enfant", h: "17:32", home: true },
                        { n: "Awa Ndiaye", s: "Résidente", h: "07:45", home: false },
                      ].map((p) => (
                        <div key={p.n} className="flex items-center gap-2.5">
                          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${p.home ? "bg-emerald-500" : "bg-stone-300"}`} />
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-semibold">{p.n}</p>
                            <p className="text-[11px] text-[#78716c]">{p.s}</p>
                          </div>
                          <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${p.home ? "bg-emerald-100 text-emerald-800" : "bg-stone-100 text-stone-500"}`}>
                            {p.home ? `rentré ${p.h}` : `sorti ${p.h}`}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 p-2.5 text-[11px] font-medium text-amber-900">
                      <BellRing className="h-4 w-4 shrink-0" />
                      Fatou est rentrée — parents notifiés
                    </div>
                  </div>
                  <div className="px-4 pb-5 pt-3">
                    <div className="rounded-xl border border-dashed border-emerald-300 bg-emerald-50/60 p-3 text-center">
                      <QrCode className="mx-auto h-10 w-10 text-emerald-700" />
                      <p className="mt-1.5 text-xs font-bold text-emerald-900">QR Maison · MAISON-4X9K</p>
                      <p className="text-[10px] text-emerald-700/80">Collé à la porte du logement</p>
                    </div>
                  </div>
                </div>
              </div>
              <div className="absolute -left-6 top-24 hidden rotate-[-6deg] rounded-xl border border-white/10 bg-white/10 px-3 py-2 text-xs font-semibold text-emerald-100 backdrop-blur sm:block">
                Scan gardien : Autorisé
              </div>
              <div className="absolute -right-4 bottom-32 hidden rotate-[5deg] rounded-xl border border-amber-400/20 bg-amber-400/15 px-3 py-2 text-xs font-semibold text-amber-200 backdrop-blur sm:block">
                QR livreur · 15 min
              </div>
            </div>
          </div>

          {/* Bandeau quartiers */}
          <div id="quartiers" className="relative border-t border-white/10 bg-[#031a13]">
            <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-center gap-x-8 gap-y-2 px-4 py-4 text-sm font-semibold text-emerald-100/60">
              <span className="text-amber-400/80">Déployé à Dakar :</span>
              {["Almadies", "Ngor", "Mermoz", "Fann", "Yoff", "Ouakam", "Virage"].map((q) => (
                <span key={q}>{q}</span>
              ))}
            </div>
          </div>
        </section>

        {/* ── Connexions séparées : résident / école / commerce ── */}
        <section id="connexion" className="mx-auto max-w-[1600px] px-4 py-20 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-sm font-bold uppercase tracking-widest text-emerald-600">Trois produits, une plateforme</span>
            <h2 className="mt-3 text-3xl font-extrabold sm:text-4xl">Choisissez votre espace de connexion</h2>
            <p className="mt-4 text-lg text-muted-foreground">
              Résidents, écoles et commerces ont chacun leur page dédiée — un seul compte
              email et mot de passe suffit.
            </p>
          </div>
          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {[
              {
                icon: Building2,
                name: "Smart Cité",
                audience: "Résidents, familles & syndics",
                desc: "QR d'accès à la résidence, alerte enfant rentré, invités et livreurs, vie de la résidence.",
                href: "/login/resident",
                cta: "Connexion résident",
              },
              {
                icon: GraduationCap,
                name: "Smart School",
                audience: "Écoles, enseignants & parents",
                desc: "Présences par scan QR, journal infalsifiable, messagerie vocale entre l'école et les parents.",
                href: "/login/ecole",
                cta: "Connexion école",
              },
              {
                icon: Store,
                name: "Smart Business",
                audience: "Commerces & boutiques",
                desc: "Ouverture des boutiques en direct, pointage QR avec GPS et selfie, paie du mois automatique.",
                href: "/login/commerce",
                cta: "Connexion commerce",
              },
            ].map((p) => (
              <div
                key={p.name}
                className="flex flex-col rounded-2xl border border-border bg-card p-6 shadow-sm transition-all hover:-translate-y-1 hover:shadow-lg"
              >
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-800 text-amber-300">
                  <p.icon className="h-6 w-6" />
                </span>
                <h3 className="mt-4 text-lg font-bold">{p.name}</h3>
                <p className="mt-0.5 text-sm font-semibold text-emerald-700">{p.audience}</p>
                <p className="mt-2 flex-1 leading-relaxed text-muted-foreground">{p.desc}</p>
                <Link
                  href={p.href}
                  className="mt-5 inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-3 font-bold text-white shadow-lg shadow-emerald-700/20 transition-all hover:scale-[1.02] hover:bg-emerald-600"
                >
                  {p.cta}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* ── Fonctionnalités ── */}
        <section id="fonctionnalites" className="mx-auto max-w-[1600px] px-4 py-20 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-sm font-bold uppercase tracking-widest text-emerald-600">Fonctionnalités MVP</span>
            <h2 className="mt-3 text-3xl font-extrabold sm:text-4xl">
              La guérite devient intelligente
            </h2>
            <p className="mt-4 text-lg text-muted-foreground">
              Fini le cahier du gardien et les appels interminables : chaque entrée est un scan,
              chaque scan est une information en temps réel.
            </p>
          </div>
          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <div
                key={f.title}
                className="group rounded-2xl border border-border bg-card p-6 shadow-sm transition-all hover:-translate-y-1 hover:shadow-lg"
              >
                <span className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-800 text-amber-300">
                  <f.icon className="h-6 w-6" />
                </span>
                <h3 className="mt-4 text-lg font-bold">{f.title}</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">{f.desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* ── Rôles ── */}
        <section id="roles" className="bg-[#f4f1e8] py-20">
          <div className="mx-auto max-w-[1600px] px-4 sm:px-6">
            <div className="mx-auto max-w-2xl text-center">
              <span className="text-sm font-bold uppercase tracking-widest text-emerald-600">5 rôles</span>
              <h2 className="mt-3 text-3xl font-extrabold sm:text-4xl">
                Une application, toute la résidence
              </h2>
            </div>
            <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              {roles.map((r) => (
                <div key={r.name} className="rounded-2xl border border-border bg-card p-5 text-center shadow-sm">
                  <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-800">
                    <r.icon className="h-6 w-6" />
                  </span>
                  <h3 className="mt-3 font-bold">{r.name}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{r.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ── Comment ça marche ── */}
        <section id="comment" className="mx-auto max-w-[1600px] px-4 py-20 sm:px-6">
          <div className="mx-auto max-w-2xl text-center">
            <span className="text-sm font-bold uppercase tracking-widest text-emerald-600">Comment ça marche</span>
            <h2 className="mt-3 text-3xl font-extrabold sm:text-4xl">Trois minutes pour tout comprendre</h2>
          </div>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {steps.map((s, i) => (
              <div key={s.title} className="relative rounded-2xl border border-border bg-card p-6 pt-8 shadow-sm">
                <span className="absolute -top-5 left-6 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-800 text-lg font-extrabold text-amber-300 ring-4 ring-background">
                  {i + 1}
                </span>
                <h3 className="font-bold">{s.title}</h3>
                <p className="mt-2 leading-relaxed text-muted-foreground">{s.desc}</p>
              </div>
            ))}
          </div>

          {/* Vignettes services */}
          <div className="mt-14 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: Wrench, t: "Artisans vérifiés", d: "Électricien, plombier, clim, serrurier — notés par les résidents, réservation = QR d'accès auto." },
              { icon: Pill, t: "Pharmacie de garde", d: "Pharmacie de garde du jour et de la nuit selon votre zone, avec appel et itinéraire." },
              { icon: Megaphone, t: "Annonces syndic", d: "Coupure d'eau, travaux, fête des voisins : notification push à tous les résidents." },
              { icon: Camera, t: "Signalement 1 photo", d: "Une photo, un lieu : le syndic reçoit le ticket. Statut : Reçu / En cours / Résolu." },
            ].map((c) => (
              <div key={c.t} className="flex gap-3 rounded-xl border border-border bg-card p-4">
                <c.icon className="h-6 w-6 shrink-0 text-emerald-700" />
                <div>
                  <p className="font-bold">{c.t}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{c.d}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ── CTA final ── */}
        <section className="bg-[#052a1f] py-16 text-center text-white">
          <div className="mx-auto max-w-2xl px-4">
            <UserCheck className="mx-auto h-10 w-10 text-amber-400" />
            <h2 className="mt-4 text-3xl font-extrabold sm:text-4xl">
              Votre résidence mérite mieux qu&apos;un cahier
            </h2>
            <p className="mt-4 text-lg text-emerald-100/80">
              Connectez-vous avec vos identifiants. Code de résidence fourni par votre syndic.
            </p>
            <Link
              href="/selection-espace"
              className="mt-8 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-8 py-4 text-lg font-bold text-[#3a2c0a] shadow-xl shadow-amber-500/25 transition-all hover:scale-[1.02] hover:bg-amber-400"
            >
              Ouvrir SmartOne
              <ArrowRight className="h-5 w-5" />
            </Link>
          </div>
        </section>
      </main>

      {/* ── Footer collé en bas ── */}
      <footer className="mt-auto border-t border-white/10 bg-[#031a13] text-emerald-100/70">
        <div className="mx-auto flex max-w-[1600px] flex-col items-center justify-between gap-4 px-4 py-6 sm:flex-row sm:px-6">
          <SmartOneLogo dark />
          <p className="text-xs">SAS SmartOne · Dakar, Sénégal · Résidences connectées</p>
          <div className="flex gap-4 text-sm">
            <Link href="/selection-espace" className="transition-colors hover:text-amber-300">Connexion</Link>
            <a href="#fonctionnalites" className="transition-colors hover:text-amber-300">Produit</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
