"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SmartOneLogo } from "@/components/smartone/Logo";
import { ArrowLeft, KeyRound, Loader2, Mail, MessageSquareCode, Phone } from "lucide-react";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = searchParams.get("next");

  const [mode, setMode] = useState<"phone" | "email">("email");
  const [step, setStep] = useState<"phone" | "code">("phone");
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [devCode, setDevCode] = useState<string | null>(null);
  const [needsName, setNeedsName] = useState(false);
  const [loading, setLoading] = useState(false);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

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
      router.replace(nextUrl && nextUrl.startsWith("/") ? nextUrl : data.next ?? "/app");
    } finally {
      setLoading(false);
    }
  }

  async function requestOtp() {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Erreur d'envoi du code");
        return;
      }
      setDevCode(data.devCode ?? null);
      setStep("code");
      toast.success("Code envoyé par SMS");
    } finally {
      setLoading(false);
    }
  }

  async function verifyOtp() {
    setLoading(true);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, code, name }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Code invalide");
        return;
      }
      if (data.needsName) {
        setNeedsName(true);
        toast.info("Nouveau numéro — indiquez votre nom pour créer le compte");
        return;
      }
      toast.success("Connexion réussie");
      router.replace(nextUrl && nextUrl.startsWith("/") ? nextUrl : data.next ?? "/app");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#052a1f]">
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md">
          <div className="mb-8 flex justify-center">
            <Link href="/">
              <SmartOneLogo dark />
            </Link>
          </div>

          <Card className="border-none shadow-2xl">
            <CardHeader>
              <CardTitle className="text-xl font-extrabold">
                {mode === "email" ? "Connexion par email" : step === "phone" ? "Connexion par téléphone" : "Entrez votre code"}
              </CardTitle>
              <CardDescription>
                {mode === "email"
                  ? "Résidents, gardiens et syndic utilisent le même accès."
                  : step === "phone"
                    ? "Résidents, gardiens et syndic utilisent le même accès."
                    : `Code envoyé au ${phone}. Valable 10 minutes.`}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Choix du mode de connexion */}
              <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Mode de connexion">
                <Button
                  type="button"
                  variant={mode === "email" ? "default" : "outline"}
                  className="h-11 gap-2"
                  onClick={() => setMode("email")}
                >
                  <Mail className="h-4 w-4" aria-hidden="true" /> Email
                </Button>
                <Button
                  type="button"
                  variant={mode === "phone" ? "default" : "outline"}
                  className="h-11 gap-2"
                  onClick={() => setMode("phone")}
                >
                  <Phone className="h-4 w-4" aria-hidden="true" /> SMS
                </Button>
              </div>

              {mode === "email" && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="email">Adresse email</Label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="email"
                        type="email"
                        autoComplete="email"
                        placeholder="vous@exemple.com"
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
                    className="h-12 w-full text-base font-bold"
                    disabled={loading || !email || !password}
                    onClick={loginWithPassword}
                  >
                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Se connecter"}
                  </Button>
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <p className="font-bold">Comptes de démonstration :</p>
                    <p>resident@smartone.pro / Resident2026!</p>
                    <p>syndic.almadies@smartone.pro / Syndic2026!</p>
                    <p>gardien.almadies@smartone.pro / Gardien2026! · admin@smartone.pro / Admin2026!</p>
                  </div>
                  <p className="text-center text-xs text-muted-foreground">
                    Pas encore de mot de passe ? Connectez-vous par SMS puis définissez votre email et mot de passe dans votre profil.
                  </p>
                </>
              )}

              {mode === "phone" && step === "phone" && (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="phone">Numéro de téléphone</Label>
                    <div className="relative">
                      <Phone className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        id="phone"
                        type="tel"
                        inputMode="tel"
                        placeholder="+221 77 123 45 67"
                        className="h-12 pl-9 text-base"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        onKeyDown={(e) => e.key === "Enter" && phone.trim().length >= 8 && requestOtp()}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Format international : +221… (ou 77…, on ajoute automatiquement l&apos;indicatif).
                    </p>
                  </div>
                  <Button
                    className="h-12 w-full text-base font-bold"
                    disabled={loading || phone.trim().length < 8}
                    onClick={requestOtp}
                  >
                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Recevoir mon code SMS"}
                  </Button>
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    <p className="font-bold">Comptes de démonstration :</p>
                    <p>Résidente Villa 12 : +221776000000 · Gardien : +221775550000</p>
                    <p>Syndic : +221771234567 · Superadmin : +221770000000</p>
                  </div>
                </>
              )}

              {mode === "phone" && step === "code" && (
                <>
                  {needsName && (
                    <div className="space-y-2">
                      <Label htmlFor="name">Votre nom complet (nouveau compte)</Label>
                      <Input
                        id="name"
                        className="h-12"
                        placeholder="Ex : Awa Ndiaye"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                      />
                    </div>
                  )}
                  {devCode && (
                    <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                      <MessageSquareCode className="h-5 w-5 shrink-0" />
                      <span>
                        Mode test (aucune passerelle SMS configurée) — votre code de connexion :{" "}
                        <strong className="tracking-widest">{devCode}</strong>
                      </span>
                    </div>
                  )}
                  <div className="space-y-2">
                    <Label htmlFor="code">Code SMS à 6 chiffres</Label>
                    <Input
                      id="code"
                      inputMode="numeric"
                      maxLength={6}
                      placeholder="••••••"
                      className="h-14 text-center text-2xl font-bold tracking-[0.5em]"
                      value={code}
                      onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
                      onKeyDown={(e) => e.key === "Enter" && code.length === 6 && verifyOtp()}
                    />
                  </div>
                  <Button
                    className="h-12 w-full text-base font-bold"
                    disabled={loading || code.length !== 6}
                    onClick={verifyOtp}
                  >
                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Se connecter"}
                  </Button>
                  <Button variant="ghost" className="w-full" onClick={() => setStep("phone")}>
                    <ArrowLeft className="mr-1 h-4 w-4" /> Changer de numéro
                  </Button>
                </>
              )}
            </CardContent>
          </Card>

          <p className="mt-6 text-center text-xs text-emerald-100/60">
            <Link href="/" className="underline-offset-2 hover:underline">
              ← Retour à l&apos;accueil SmartOne
            </Link>
          </p>
        </div>
      </main>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
