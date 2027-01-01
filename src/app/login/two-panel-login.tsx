"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  BellRing,
  BookOpen,
  Building2,
  ClipboardList,
  DoorOpen,
  GraduationCap,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
  Mic,
  QrCode,
  ReceiptText,
  ScanLine,
  ShieldCheck,
  Store,
  UserCog,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SmartOneLogo } from "@/components/smartone/Logo";
import { cn } from "@/lib/utils";

export type LoginVariant = "general" | "resident" | "ecole" | "commerce" | "admin";

type Feature = { icon: LucideIcon; title: string; desc: string };
type Stat = { value: string; label: string };

type VariantConf = {
  chip: string;
  icon: LucideIcon;
  headline: string;
  sub: string;
  features: Feature[];
  stats: Stat[];
  formTitle: string;
  formSub: string;
  fallbackNext: string;
  help: React.ReactNode;
};

const VARIANTS: Record<LoginVariant, VariantConf> = {
  general: {
    chip: "Plateforme SmartOne",
    icon: Building2,
    headline: "Une plateforme. Trois mondes connectés.",
    sub: "Résidences, écoles et commerces : un seul compte, connexion avec votre email ou votre numéro de téléphone et votre mot de passe — l'application vous dirige automatiquement vers votre espace.",
    features: [
      {
        icon: Building2,
        title: "Smart Cité — Résidences",
        desc: "QR d'accès, alertes enfant rentré, invités et livreurs, vie de la résidence.",
      },
      {
        icon: GraduationCap,
        title: "Smart School — Écoles",
        desc: "Présences par scan QR, journal horodaté serveur, messagerie vocale avec les parents.",
      },
      {
        icon: Store,
        title: "Smart Business — Commerces",
        desc: "Ouverture des boutiques en direct, pointage GPS + selfie, paie du mois automatique.",
      },
    ],
    stats: [
      { value: "3", label: "produits, un seul compte" },
      { value: "< 2 s", label: "pour un scan validé" },
      { value: "24/7", label: "suivi en temps réel" },
    ],
    formTitle: "Connexion",
    formSub: "Entrez vos identifiants : votre espace s'ouvre automatiquement.",
    fallbackNext: "/app",
    help: (
      <>
        <p className="font-bold">Comptes de démonstration :</p>
        <p>resident@smartone.pro / Resident2026!</p>
        <p>syndic.almadies@smartone.pro / Syndic2026!</p>
        <p>gardien.almadies@smartone.pro / Gardien2026! · admin@smartone.pro / Admin2026!</p>
      </>
    ),
  },
  resident: {
    chip: "Smart Cité",
    icon: Building2,
    headline: "Savoir qui entre. Qui est à la maison.",
    sub: "SmartOne remplace le cahier du gardien par un système QR en temps réel, pensé pour les résidences sécurisées de Dakar.",
    features: [
      {
        icon: ScanLine,
        title: "QR personnel à l'entrée",
        desc: "Chaque membre du logement a son QR. Le gardien scanne : autorisé ou refusé.",
      },
      {
        icon: BellRing,
        title: "Alerte enfant rentré",
        desc: "Votre enfant scanne à la guérite, vous recevez la notification instantanément.",
      },
      {
        icon: QrCode,
        title: "Invités & livreurs",
        desc: "QR invité temporaire par WhatsApp, QR livreur 15 minutes à usage unique.",
      },
      {
        icon: MapPin,
        title: "Vie de la résidence",
        desc: "Annonces du syndic, artisans vérifiés, pharmacie de garde, signalement en 1 photo.",
      },
    ],
    stats: [
      { value: "< 2 s", label: "pour un scan validé" },
      { value: "15 min", label: "QR livreur auto-expiré" },
      { value: "0", label: "cahier papier à la guérite" },
    ],
    formTitle: "Connexion résident",
    formSub: "Vos identifiants vous sont transmis par votre syndic (WhatsApp ou email).",
    fallbackNext: "/app",
    help: (
      <>
        <p className="font-bold">Compte de démonstration :</p>
        <p>resident@smartone.pro / Resident2026!</p>
      </>
    ),
  },
  ecole: {
    chip: "Smart School",
    icon: GraduationCap,
    headline: "Le carnet de présence réinventé.",
    sub: "Entrées et sorties scannées à la guérite de l'école, journal infalsifiable et messagerie vocale avec les parents.",
    features: [
      {
        icon: ScanLine,
        title: "Scan QR à l'entrée",
        desc: "Le vigile scanne chaque élève : présent, sorti, absent — en temps réel par classe.",
      },
      {
        icon: BookOpen,
        title: "Journal infalsifiable",
        desc: "Chaque scan est horodaté serveur et scellé par une chaîne de preuves cryptographiques.",
      },
      {
        icon: Mic,
        title: "Messagerie vocale",
        desc: "Diffusez un message vocal à toute l'école, une classe ou un parent — réponse vocale incluse.",
      },
      {
        icon: BellRing,
        title: "Alerte enfant non arrivé",
        desc: "L'école est prévenue automatiquement si un élève n'est pas arrivé à l'heure.",
      },
    ],
    stats: [
      { value: "10 s", label: "actualisation du tableau" },
      { value: "100 %", label: "scans horodatés serveur" },
      { value: "3 min", label: "max par message vocal" },
    ],
    formTitle: "Connexion école",
    formSub: "Directeurs, enseignants et parents : un identifiant par personne.",
    fallbackNext: "/school",
    help: (
      <>
        <p className="font-bold">Pas encore d'identifiants ?</p>
        <p>
          Les comptes école sont créés par l'administrateur SmartOne, puis le directeur invite
          enseignants et parents (identifiant + mot de passe envoyés par WhatsApp ou email).
        </p>
      </>
    ),
  },
  admin: {
    chip: "Back-office SmartOne",
    icon: ShieldCheck,
    headline: "La plateforme sous contrôle.",
    sub: "Résidences, écoles et commerces : supervisez les organisations, les abonnements, les utilisateurs et tous les scans depuis une seule console.",
    features: [
      {
        icon: Building2,
        title: "Organisations & abonnements",
        desc: "Activez, suspendez ou bloquez une résidence, une école ou une boutique — facturation et relances incluses.",
      },
      {
        icon: ScanLine,
        title: "Scans & sécurité",
        desc: "Journal temps réel des 3 produits, historique infalsifiable, traitement des litiges et des comptes.",
      },
      {
        icon: UserCog,
        title: "Utilisateurs & administrateurs",
        desc: "Créez des comptes pour chaque espace — y compris de nouveaux administrateurs — avec identifiants générés.",
      },
    ],
    stats: [
      { value: "3", label: "produits supervisés" },
      { value: "24/7", label: "surveillance des scans" },
      { value: "1", label: "console d'administration" },
    ],
    formTitle: "Connexion administrateur",
    formSub: "Espace réservé aux administrateurs de la plateforme SmartOne.",
    fallbackNext: "/superadmin",
    help: (
      <>
        <p className="font-bold">Accès réservé</p>
        <p>Les comptes administrateurs sont créés depuis le back-office, menu Utilisateurs → « Créer un admin ».</p>
      </>
    ),
  },
  commerce: {
    chip: "Smart Business",
    icon: Store,
    headline: "Vos boutiques sous contrôle.",
    sub: "Ouverture en direct, pointages QR avec GPS et selfie anti-triche, journal infalsifiable et paie calculée automatiquement.",
    features: [
      {
        icon: DoorOpen,
        title: "Boutiques en direct",
        desc: "Qui a ouvert ? Qui est présent ? Alerte immédiate si une boutique n'ouvre pas à l'heure.",
      },
      {
        icon: ScanLine,
        title: "Pointage QR fiable",
        desc: "QR rotatif par employé, zone GPS vérifiée, selfie anti-triche, refus documentés.",
      },
      {
        icon: ClipboardList,
        title: "Journal infalsifiable",
        desc: "Entrées, sorties et refus horodatés serveur — preuve opposable en cas de litige.",
      },
      {
        icon: ReceiptText,
        title: "Paie du mois",
        desc: "Heures, retards et absences consolidés : la paie se calcule et s'exporte en un clic.",
      },
    ],
    stats: [
      { value: "10 s", label: "actualisation du tableau" },
      { value: "GPS", label: "zone de pointage vérifiée" },
      { value: "1 clic", label: "pour la paie du mois" },
    ],
    formTitle: "Connexion commerce",
    formSub: "Patrons et managers : retrouvez vos boutiques et vos équipes.",
    fallbackNext: "/business",
    help: (
      <>
        <p className="font-bold">Pas encore d&apos;identifiants ?</p>
        <p>
          Les comptes commerce sont créés par le patron de l&apos;organisation (identifiant + mot de
          passe envoyés par WhatsApp ou email aux employés).
        </p>
        <p className="mt-2">
          Vous êtes patron et n&apos;avez pas encore de boutique ?{" "}
          <a href="/business/inscription" className="font-bold text-emerald-700 underline">
            Créez votre boutique en 2 minutes →
          </a>
        </p>
      </>
    ),
  },
};

const VARIANT_LINKS: { href: string; label: string; variant: LoginVariant }[] = [
  { href: "/login/resident", label: "Résident", variant: "resident" },
  { href: "/login/ecole", label: "École", variant: "ecole" },
  { href: "/login/commerce", label: "Commerce", variant: "commerce" },
  { href: "/login/admin", label: "Admin", variant: "admin" },
];

/**
 * Page de connexion « pro » à deux volets : à gauche les informations produit
 * (fond émeraude), à droite le formulaire de connexion (email + mot de passe).
 */
export function TwoPanelLogin({ variant }: { variant: LoginVariant }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = searchParams.get("next");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const conf = VARIANTS[variant];
  const ProductIcon = conf.icon;

  async function loginWithPassword() {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Connexion impossible");
        return;
      }
      toast.success("Connexion réussie");
      if (data.mustChangePassword) {
        // Mot de passe temporaire : le changement est OBLIGATOIRE avant tout accès.
        router.replace(`/changer-mot-de-passe?next=${encodeURIComponent(data.next ?? conf.fallbackNext)}`);
        return;
      }
      router.replace(nextUrl && nextUrl.startsWith("/") ? nextUrl : data.next ?? conf.fallbackNext);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen">
      {/* ── Volet gauche : informations produit ── */}
      <aside className="relative hidden w-[44%] max-w-2xl flex-col justify-between overflow-hidden bg-[#052a1f] p-10 text-white lg:flex xl:p-14">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.08]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 20% 25%, #fbbf24 0, transparent 30%), radial-gradient(circle at 85% 75%, #10b981 0, transparent 40%)",
          }}
        />
        <div className="relative">
          <Link href="/" aria-label="SmartOne — accueil">
            <SmartOneLogo dark />
          </Link>
          <span className="mt-8 inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 text-xs font-semibold text-emerald-200">
            <ProductIcon className="h-3.5 w-3.5" aria-hidden="true" />
            {conf.chip}
          </span>
        </div>

        <div className="relative mt-10">
          <h2 className="text-3xl font-extrabold leading-[1.15] xl:text-4xl">{conf.headline}</h2>
          <p className="mt-4 max-w-md text-base leading-relaxed text-emerald-100/80">{conf.sub}</p>
          <ul className="mt-8 space-y-5">
            {conf.features.map((f) => (
              <li key={f.title} className="flex gap-3.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-amber-300">
                  <f.icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <p className="font-bold">{f.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-emerald-100/70">{f.desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative mt-10 grid grid-cols-3 gap-4 border-t border-white/10 pt-6">
          {conf.stats.map((s) => (
            <div key={s.label}>
              <p className="text-xl font-extrabold text-amber-400">{s.value}</p>
              <p className="mt-1 text-[11px] leading-tight text-emerald-100/70">{s.label}</p>
            </div>
          ))}
        </div>
      </aside>

      {/* ── Volet droit : formulaire de connexion ── */}
      <main className="flex flex-1 flex-col bg-background px-4 py-8 sm:px-8">
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center">
          {/* Marque compacte (mobile) */}
          <div className="mb-8 lg:hidden">
            <Link href="/" aria-label="SmartOne — accueil">
              <SmartOneLogo />
            </Link>
            <span className="mt-4 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">
              <ProductIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {conf.chip}
            </span>
          </div>

          <h1 className="text-2xl font-bold tracking-tight">{conf.formTitle}</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">{conf.formSub}</p>

          <div className="mt-7 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email ou téléphone (identifiant)</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="email"
                  type="text"
                  autoComplete="username"
                  placeholder="vous@exemple.com ou 77 123 45 67"
                  className="h-12 pl-9 text-base"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && email && password && loginWithPassword()}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Mot de passe</Label>
              <div className="relative">
                <KeyRound className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  placeholder="Votre mot de passe"
                  className="h-12 pl-9 text-base"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && email && password && loginWithPassword()}
                />
              </div>
            </div>
            <Button
              className="h-12 w-full bg-emerald-700 text-base font-bold text-white hover:bg-emerald-800"
              disabled={loading || !email || !password}
              onClick={loginWithPassword}
            >
              {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Se connecter"}
            </Button>
          </div>

          <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            {conf.help}
          </div>

          {/* Entrées séparées par profil */}
          <div className="mt-7 rounded-xl border p-4">
            <p className="text-center text-xs font-semibold uppercase tracking-widest text-muted-foreground">
              Connexions dédiées
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {VARIANT_LINKS.map((l) => (
                <Link
                  key={l.href}
                  href={l.href}
                  className={cn(
                    "rounded-lg border px-2 py-2.5 text-center text-xs font-bold transition-colors",
                    l.variant === variant
                      ? "border-emerald-700 bg-emerald-700 text-white"
                      : "border-border text-foreground hover:border-emerald-600 hover:text-emerald-700"
                  )}
                >
                  {l.label}
                </Link>
              ))}
            </div>
          </div>

          <p className="mt-6 text-center text-xs text-muted-foreground">
            <Link href="/" className="underline-offset-2 hover:underline">
              ← Retour à l&apos;accueil SmartOne
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}
