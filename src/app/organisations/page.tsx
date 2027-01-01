// HUB MULTI-PRODUITS — « Mes organisations »
// Sélecteur d'espace après connexion (contextes étanches) : Smart Cité (résident
// OU staff via residenceId), Smart School, Smart Business. Un même compte peut
// cumuler plusieurs espaces — il choisit ici lequel il ouvre.
import Link from "next/link";
import { redirect } from "next/navigation";
import { GraduationCap, Home, LogOut, Store, ArrowRight, type LucideIcon } from "lucide-react";
import { getAuthorizedUser, destroySession } from "@/lib/auth";
import { db } from "@/lib/db";
import { organisationsDuUser, ROLE_LABELS } from "@/core/org";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const PRODUCT: Record<string, { href: string; label: string; desc: string; icon: LucideIcon; classes: string }> = {
  CITE: {
    href: "/app",
    label: "Smart Cité",
    desc: "Résidence sécurisée : QR guérite, factures, services, SOS",
    icon: Home,
    classes: "border-emerald-300/60 bg-gradient-to-br from-emerald-600 to-emerald-900 text-white",
  },
  SCHOOL: {
    href: "/school",
    label: "Smart School",
    desc: "Présence de mon enfant, journal quotidien, messages vocaux",
    icon: GraduationCap,
    classes: "border-blue-300/60 bg-gradient-to-br from-blue-600 to-blue-800 text-white",
  },
  BUSINESS: {
    href: "/business",
    label: "Smart Business",
    desc: "Mes boutiques, pointage anti-triche, rapport de paie",
    icon: Store,
    classes: "border-amber-300/60 bg-gradient-to-br from-amber-500 to-orange-700 text-white",
  },
};

/** Écran d'accueil par rôle : chaque responsable arrive directement dans SON espace. */
function accueilParRole(role: string, type: string): string | null {
  if (type === "SCHOOL") {
    if (role === "PARENT") return "/school/parent";
    if (role === "GARDIEN") return "/school/vigile";
    if (role === "ENSEIGNANT") return "/school/enseignant";
    return "/school";
  }
  if (type === "BUSINESS") {
    if (role === "EMPLOYE") return "/business/employe";
    return "/business";
  }
  if (type === "CITE") {
    if (role === "SYNDIC") return "/manager";
    if (role === "GARDIEN") return "/guard";
    return "/app";
  }
  return null;
}

export default async function OrganisationsPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/organisations");

  // Smart Cité : l'utilisateur résident voit sa résidence via les memberships existants.
  const memberships = await db.logementMember.findMany({
    where: { userId: user.id },
    include: { logement: { include: { residence: true } } },
    take: 3,
  });

  // Organisations multi-produits (rôle via membres_organisation) — écoles et
  // commerces uniquement : la cité vit sur Residence/LogementMember, jamais
  // sur une organisation CITE (plus de double vérité).
  const orgEntries = (await organisationsDuUser(user.id)).filter(
    (o) => o.organisation.type === "SCHOOL" || o.organisation.type === "BUSINESS"
  );

  const citéMemberships = memberships.map((m) => ({
    membreId: `home-${m.logement.id}`,
    role: "RESIDENT",
    roleLabel: "Résident",
    organisation: {
      id: m.logement.residenceId,
      name: m.logement.residence.name,
      type: "CITE" as const,
      logo: null as string | null,
      neighborhood: m.logement.residence.neighborhood as string | null,
    },
  }));

  // Staff cité (syndic / gardien) : carte via residenceId, même sans logement.
  let staffCard: (typeof citéMemberships)[number] | null = null;
  if ((user.role === "MANAGER" || user.role === "GUARD") && user.residenceId) {
    const residence = await db.residence.findUnique({ where: { id: user.residenceId } });
    if (residence) {
      staffCard = {
        membreId: `staff-${residence.id}`,
        role: user.role === "MANAGER" ? "SYNDIC" : "GARDIEN",
        roleLabel: user.role === "MANAGER" ? "Syndic" : "Gardien",
        organisation: {
          id: residence.id,
          name: residence.name,
          type: "CITE" as const,
          logo: null as string | null,
          neighborhood: residence.neighborhood as string | null,
        },
      };
    }
  }

  const cards = [...orgEntries, ...citéMemberships, ...(staffCard ? [staffCard] : [])];
  const isSuperadmin = user.role === "SUPERADMIN";

  async function logout() {
    "use server";
    await destroySession();
    redirect("/login");
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col gap-5 p-5">
      <header className="flex items-start justify-between gap-3 pt-2">
        <div>
          <p className="text-xs font-medium uppercase tracking-widest text-muted-foreground">Plateforme SmartOne</p>
          <h1 className="text-2xl font-bold tracking-tight">Mes organisations</h1>
          <p className="mt-1 text-sm text-muted-foreground">Bonjour {user.name} — choisissez votre espace</p>
        </div>
        <form action={logout}>
          <Button variant="ghost" size="icon" aria-label="Déconnexion">
            <LogOut className="h-5 w-5" />
          </Button>
        </form>
      </header>

      {cards.length === 0 && (
        <Card>
          <CardContent className="p-5 text-center text-sm text-muted-foreground">
            Vous n'êtes rattaché à aucune organisation pour le moment. Contactez votre syndic, votre école ou votre
            patron pour recevoir votre invitation.
          </CardContent>
        </Card>
      )}

      <div className="flex flex-col gap-3">
        {cards.map((c) => {
          const product = PRODUCT[c.organisation.type];
          if (!product) return null;
          const Icon = product.icon;
          const href = accueilParRole(c.role, c.organisation.type) ?? product.href;
          return (
            <Link key={c.membreId} href={href} className="block">
              <Card className={`transition-transform active:scale-[0.99] ${product.classes}`}>
                <CardContent className="flex items-center justify-between gap-3 p-5">
                  <div className="flex min-w-0 items-center gap-3">
                    {c.organisation.logo ? (
                       
                      <img src={c.organisation.logo} alt="" className="h-11 w-11 shrink-0 rounded-xl object-cover" />
                    ) : (
                      <Icon className="h-9 w-9 shrink-0" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-lg font-bold">{c.organisation.name}</p>
                      <p className="truncate text-xs opacity-90">{product.desc}</p>
                    </div>
                  </div>
                  <ArrowRight className="h-5 w-5 shrink-0 opacity-80" aria-hidden="true" />
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>

      {isSuperadmin && (
        <Badge className="w-fit bg-purple-600 text-white">
          Compte plateforme : vous gérez toutes les organisations depuis le back-office
        </Badge>
      )}

      <p className="mt-auto pb-2 text-center text-xs text-muted-foreground">
        SmartOne — Smart Cité · Smart School · Smart Business
      </p>
    </div>
  );
}
