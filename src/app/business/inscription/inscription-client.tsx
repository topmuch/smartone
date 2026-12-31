"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Loader2,
  MapPin,
  QrCode,
  UserPlus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SmartOneLogo } from "@/components/smartone/Logo";

/**
 * Inscription publique du patron — « Pointage intelligent pour petites
 * boutiques ». Une boutique, un QR mural, des employés qui pointent avec
 * leur téléphone : scan du QR, selfie, vérification GPS, enregistrement.
 */
export default function InscriptionClient() {
  const router = useRouter();
  const [boutiqueName, setBoutiqueName] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [envoyee, setEnvoyee] = useState<{ boutique: string; code: string | null } | null>(null);

  async function submit() {
    if (!boutiqueName.trim() || !name.trim() || !phone.trim() || !email.trim() || !password) {
      toast.error("Renseignez tous les champs pour créer votre boutique");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/business/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          boutiqueName: boutiqueName.trim(),
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          password,
        }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; boutique?: { code?: string } } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Création impossible");
        return;
      }
      // L'inscription ne donne pas un espace actif immédiatement : la boutique
      // attend la validation du superadmin (statut PENDING côté plateforme).
      setEnvoyee({ boutique: boutiqueName.trim(), code: json?.boutique?.code ?? null });
    } catch {
      toast.error("Erreur réseau — vérifiez votre connexion");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-white">
      <header className="sticky top-0 z-30 border-b border-stone-100 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-lg items-center gap-2 px-4 py-3">
          <a
            href="/login/commerce"
            aria-label="Retour à la connexion commerce"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-stone-200 text-stone-600"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
          </a>
          <SmartOneLogo className="shrink-0 [&_svg]:size-7" />
          <div className="ml-auto min-w-0 border-l border-stone-200 pl-3">
            <p className="truncate text-sm font-extrabold leading-tight">Smart Business</p>
            <p className="truncate text-[11px] text-muted-foreground">Créer ma boutique</p>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-lg flex-1 space-y-4 px-4 pt-5 pb-10">
        {envoyee ? (
          <Card className="border-emerald-300 py-6">
            <CardContent className="flex flex-col items-center gap-3 px-6 text-center">
              <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-100">
                <Clock className="h-8 w-8 text-amber-600" aria-hidden="true" />
              </span>
              <p className="text-lg font-bold text-stone-900">Inscription envoyée — en attente de validation</p>
              <p className="text-sm text-muted-foreground">
                Votre boutique « {envoyee.boutique} »
                {envoyee.code ? (
                  <>
                    {" "}(code <span className="font-mono font-bold">{envoyee.code}</span>){" "}
                  </>
                ) : null}
                a bien été créée sur la plateforme SmartOne. Le superadmin doit maintenant la
                valider — généralement sous 24 h ouvrées. Vous recevrez une notification dès
                l&apos;activation, et vous pourrez vous connecter avec votre email et votre mot de passe.
              </p>
              <Button variant="outline" className="h-11 gap-2" onClick={() => router.push("/login/commerce")}>
                Aller à la page de connexion
              </Button>
            </CardContent>
          </Card>
        ) : (
          <>
        {/* Comment ça marche */}
        <Card className="border-emerald-200 bg-emerald-50/60 py-4">
          <CardContent className="space-y-2.5 px-4">
            <p className="text-sm font-bold text-emerald-900">La pointeuse de vos employés, sans matériel :</p>
            <ul className="space-y-2 text-xs text-emerald-900/90">
              <li className="flex items-start gap-2">
                <QrCode className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                Un QR code unique est généré : imprimez-le et placez-le près du comptoir.
              </li>
              <li className="flex items-start gap-2">
                <Camera className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                L&apos;employé le scanne, prend un selfie : son identité est confirmée.
              </li>
              <li className="flex items-start gap-2">
                <MapPin className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                Sa position GPS est vérifiée dans le périmètre de la boutique.
              </li>
              <li className="flex items-start gap-2">
                <Clock className="mt-0.5 size-4 shrink-0 text-emerald-700" aria-hidden="true" />
                Date, heure, selfie et GPS enregistrés — arrivée le matin, départ le soir.
              </li>
            </ul>
          </CardContent>
        </Card>

        {/* Formulaire */}
        <Card className="py-4">
          <CardContent className="space-y-3 px-4">
            <div className="space-y-1.5">
              <Label htmlFor="ins-boutique">Nom de votre boutique</Label>
              <Input id="ins-boutique" value={boutiqueName} onChange={(e) => setBoutiqueName(e.target.value)} placeholder="Supérette Almadies" autoComplete="organization" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ins-nom">Votre nom complet (patron)</Label>
              <Input id="ins-nom" value={name} onChange={(e) => setName(e.target.value)} placeholder="Fatou Diop" autoComplete="name" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ins-phone">Téléphone (WhatsApp)</Label>
              <Input id="ins-phone" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="77 123 45 67" autoComplete="tel" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ins-email">Votre email — identifiant de connexion</Label>
              <Input id="ins-email" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="patron@gmail.com" autoComplete="email" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ins-password">Mot de passe (8 caractères min., lettres + chiffres)</Label>
              <Input id="ins-password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" autoComplete="new-password" />
            </div>
            <Button onClick={() => void submit()} disabled={loading} className="h-13 w-full gap-2 text-base font-extrabold uppercase tracking-wide">
              {loading ? <Loader2 className="size-5 animate-spin" aria-hidden="true" /> : <UserPlus className="size-5" aria-hidden="true" />}
              Créer ma boutique
            </Button>
            <p className="text-center text-[11px] text-muted-foreground">
              Vous avez déjà un compte commerce ?{" "}
              <a href="/login/commerce" className="font-semibold text-emerald-700 underline">
                Connectez-vous ici
              </a>
            </p>
          </CardContent>
        </Card>

        <p className="flex items-center justify-center gap-1.5 text-center text-[11px] text-muted-foreground">
          <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
          Après inscription : ajoutez vos employés, configurez le GPS, imprimez le QR — et le pointage démarre.
        </p>
          </>
        )}
      </main>

      <footer className="border-t border-white/10 bg-[#031a13] text-emerald-100/70">
        <div className="mx-auto flex max-w-lg flex-col items-center justify-between gap-3 px-4 py-6 sm:flex-row">
          <SmartOneLogo dark className="[&_svg]:size-7" />
          <p className="text-center text-[11px]">SAS SmartOne · Dakar, Sénégal · Résidences connectées</p>
          <div className="flex gap-4 text-xs">
            <a href="/login" className="transition-colors hover:text-amber-300">Connexion</a>
            <a href="/" className="transition-colors hover:text-amber-300">Produit</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
