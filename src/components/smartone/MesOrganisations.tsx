"use client";

// HUB MULTI-PRODUITS — section « Mes organisations » affichée sur l'accueil cité.
// Un même compte peut être résident, parent d'élève et patron à la fois.
import { useEffect, useState } from "react";
import Link from "next/link";
import { GraduationCap, Store, ArrowRight, type LucideIcon } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

type OrgEntry = {
  membreId: string;
  role: string;
  roleLabel: string;
  organisation: {
    id: string;
    name: string;
    type: string; // CITE | SCHOOL | BUSINESS
    logo: string | null;
    neighborhood: string | null;
  };
};

const PRODUCT_BY_TYPE: Record<string, { href: string; label: string; icon: LucideIcon; classes: string }> = {
  SCHOOL: {
    href: "/school",
    label: "Smart School",
    icon: GraduationCap,
    classes: "border-blue-300/60 bg-gradient-to-br from-blue-600 to-blue-800 text-white",
  },
  BUSINESS: {
    href: "/business",
    label: "Smart Business",
    icon: Store,
    classes: "border-amber-300/60 bg-gradient-to-br from-amber-500 to-orange-700 text-white",
  },
};

export function MesOrganisations() {
  const [orgs, setOrgs] = useState<OrgEntry[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fetch("/api/core/organisations")
      .then((r) => (r.ok ? r.json() : { organisations: [] }))
      .then((d) => {
        setOrgs((d.organisations ?? []).filter((o: OrgEntry) => o.organisation.type !== "CITE"));
        setLoaded(true);
      })
      .catch(() => setLoaded(true));
  }, []);

  if (!loaded || orgs.length === 0) return null;

  return (
    <section aria-labelledby="mes-organisations-title" className="flex flex-col gap-2">
      <h2 id="mes-organisations-title" className="text-sm font-bold uppercase tracking-widest text-muted-foreground">
        Mes organisations
      </h2>
      <div className="grid gap-2">
        {orgs.map((o) => {
          const product = PRODUCT_BY_TYPE[o.organisation.type];
          if (!product) return null;
          const Icon = product.icon;
          return (
            <Link key={o.membreId} href={product.href} className="block">
              <Card className={`transition-transform active:scale-[0.99] ${product.classes}`}>
                <CardContent className="flex items-center justify-between gap-3 p-4">
                  <div className="flex min-w-0 items-center gap-3">
                    {o.organisation.logo ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={o.organisation.logo} alt="" className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                    ) : (
                      <Icon className="h-8 w-8 shrink-0" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-bold">{o.organisation.name}</p>
                      <p className="text-xs opacity-90">
                        {product.label} · {o.roleLabel}
                        {o.organisation.neighborhood ? ` · ${o.organisation.neighborhood}` : ""}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="h-5 w-5 shrink-0 opacity-80" aria-hidden="true" />
                </CardContent>
              </Card>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
