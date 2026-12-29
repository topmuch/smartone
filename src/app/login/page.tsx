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
import { KeyRound, Loader2, Mail } from "lucide-react";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = searchParams.get("next");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);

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
              <CardTitle className="text-xl font-extrabold">Connexion</CardTitle>
              <CardDescription>
                Résidences, écoles et commerces : un seul accès par email et mot de passe.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="email">Adresse email (identifiant)</Label>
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
                Pas encore d&apos;identifiants ? Demandez-les à votre syndic, au directeur de votre
                école ou à votre patron : ils vous les envoient par WhatsApp ou email.
              </p>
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
