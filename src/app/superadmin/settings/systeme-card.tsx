"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Loader2, MapPin, Save, Tags, Wallet, HandCoins } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { X } from "lucide-react";

type Cles = { waveApiKey: string; omApiKey: string; fraisPourcent: number; clesConfigured?: boolean };
type Formules = {
  CITE: { TRIAL: number; STANDARD: number; PREMIUM: number };
  SCHOOL: { TRIAL: number; STANDARD: number; PREMIUM: number };
  BUSINESS: { TRIAL: number; STANDARD: number; PREMIUM: number };
};

/** Carte « Paramètres système » : villes/zones, catégories partenaires,
 *  clés Wave / OM, formules de prix par produit. */
export function SystemeCard({
  villes: villesInit,
  categories: categoriesInit,
  cles: clesInit,
  formules: formulesInit,
}: {
  villes: string[];
  categories: string[];
  cles: Cles;
  formules: Formules;
}) {
  const [villes, setVilles] = useState(villesInit);
  const [nouvelleVille, setNouvelleVille] = useState("");
  const [categories, setCategories] = useState(categoriesInit);
  const [nouvelleCat, setNouvelleCat] = useState("");
  const [cles, setCles] = useState(clesInit);
  const [formules, setFormules] = useState(formulesInit);
  const [saving, setSaving] = useState(false);

  function ajouter(list: string[], setList: (v: string[]) => void, valeur: string, reset: () => void) {
    const v = valeur.trim();
    if (v && !list.includes(v)) setList([...list, v]);
    reset();
  }
  function retirer(list: string[], setList: (v: string[]) => void, valeur: string) {
    setList(list.filter((x) => x !== valeur));
  }

  async function enregistrer() {
    setSaving(true);
    try {
      const res = await fetch("/api/superadmin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section: "systeme",
          data: { villes, categories, cles, formules },
        }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok) toast.success("Paramètres système enregistrés");
      else toast.error(json?.error ?? "Enregistrement impossible");
    } finally {
      setSaving(false);
    }
  }

  const prixCell = (produit: keyof Formules, plan: "TRIAL" | "STANDARD" | "PREMIUM") => (
    <label key={`${produit}-${plan}`} className="text-xs font-medium text-muted-foreground">
      {plan}
      <Input
        type="number"
        min={0}
        className="mt-1 h-8"
        value={formules[produit][plan]}
        onChange={(e) =>
          setFormules({ ...formules, [produit]: { ...formules[produit], [plan]: Number(e.target.value) || 0 } })
        }
        aria-label={`Prix ${plan} ${produit}`}
      />
    </label>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MapPin className="h-4.5 w-4.5 text-emerald-700" aria-hidden="true" />
          Paramètres système
        </CardTitle>
        <CardDescription>Villes et zones, catégories de partenaires, clés de paiement et formules de prix.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Villes */}
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold"><MapPin className="size-4" aria-hidden="true" /> Villes et zones couvertes</p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {villes.map((v) => (
              <Badge key={v} variant="outline" className="gap-1 pr-1">
                {v}
                <button type="button" aria-label={`Retirer ${v}`} onClick={() => retirer(villes, setVilles, v)}>
                  <X className="size-3" aria-hidden="true" />
                </button>
              </Badge>
            ))}
          </div>
          <div className="flex gap-2">
            <Input
              value={nouvelleVille}
              onChange={(e) => setNouvelleVille(e.target.value)}
              placeholder="Ex. Ziguinchor"
              className="h-9 max-w-xs"
              onKeyDown={(e) => e.key === "Enter" && ajouter(villes, setVilles, nouvelleVille, () => setNouvelleVille(""))}
            />
            <Button variant="outline" className="h-9" onClick={() => ajouter(villes, setVilles, nouvelleVille, () => setNouvelleVille(""))}>
              Ajouter
            </Button>
          </div>
        </div>

        {/* Catégories */}
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold"><Tags className="size-4" aria-hidden="true" /> Catégories de partenaires</p>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {categories.map((c) => (
              <Badge key={c} variant="outline" className="gap-1 pr-1">
                {c}
                <button type="button" aria-label={`Retirer ${c}`} onClick={() => retirer(categories, setCategories, c)}>
                  <X className="size-3" aria-hidden="true" />
                </button>
              </Badge>
            ))}
          </div>
          <div className="flex gap-2">
            <Input
              value={nouvelleCat}
              onChange={(e) => setNouvelleCat(e.target.value)}
              placeholder="Ex. Coiffeurs"
              className="h-9 max-w-xs"
              onKeyDown={(e) => e.key === "Enter" && ajouter(categories, setCategories, nouvelleCat, () => setNouvelleCat(""))}
            />
            <Button variant="outline" className="h-9" onClick={() => ajouter(categories, setCategories, nouvelleCat, () => setNouvelleCat(""))}>
              Ajouter
            </Button>
          </div>
        </div>

        {/* Clés paiement */}
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
            <Wallet className="size-4" aria-hidden="true" /> Clés Wave / Orange Money {cles.clesConfigured ? "(configurées)" : "(non configurées)"}
          </p>
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="text-xs font-medium text-muted-foreground">
              Clé API Wave
              <Input
                type="password"
                className="mt-1 h-8"
                value={cles.waveApiKey}
                onChange={(e) => setCles({ ...cles, waveApiKey: e.target.value })}
                aria-label="Clé API Wave"
              />
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              Clé marchand Orange Money
              <Input
                type="password"
                className="mt-1 h-8"
                value={cles.omApiKey}
                onChange={(e) => setCles({ ...cles, omApiKey: e.target.value })}
                aria-label="Clé Orange Money"
              />
            </label>
            <label className="text-xs font-medium text-muted-foreground">
              Frais de transaction (%)
              <Input
                type="number"
                step="0.1"
                className="mt-1 h-8"
                value={cles.fraisPourcent}
                onChange={(e) => setCles({ ...cles, fraisPourcent: Number(e.target.value) || 0 })}
                aria-label="Frais de transaction"
              />
            </label>
          </div>
        </div>

        {/* Formules de prix */}
        <div>
          <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold">
            <HandCoins className="size-4" aria-hidden="true" /> Formules de prix (FCFA / unité / mois)
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border p-3">
              <p className="mb-2 text-sm font-bold">Smart Cité (/logement)</p>
              <div className="grid grid-cols-3 gap-2">{(["TRIAL", "STANDARD", "PREMIUM"] as const).map((p) => prixCell("CITE", p))}</div>
            </div>
            <div className="rounded-xl border p-3">
              <p className="mb-2 text-sm font-bold">Smart School (/élève)</p>
              <div className="grid grid-cols-3 gap-2">{(["TRIAL", "STANDARD", "PREMIUM"] as const).map((p) => prixCell("SCHOOL", p))}</div>
            </div>
            <div className="rounded-xl border p-3">
              <p className="mb-2 text-sm font-bold">Smart Business (/employé)</p>
              <div className="grid grid-cols-3 gap-2">{(["TRIAL", "STANDARD", "PREMIUM"] as const).map((p) => prixCell("BUSINESS", p))}</div>
            </div>
          </div>
        </div>

        <Button onClick={enregistrer} disabled={saving} className="gap-2 bg-emerald-600 text-white hover:bg-emerald-700">
          {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Save className="size-4" aria-hidden="true" />}
          Enregistrer les paramètres système
        </Button>
      </CardContent>
    </Card>
  );
}
