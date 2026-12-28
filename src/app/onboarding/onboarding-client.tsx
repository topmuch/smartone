"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { SmartOneLogo } from "@/components/smartone/Logo";
import { Building2, CheckCircle2, Clock, Loader2, MapPin, ArrowLeft } from "lucide-react";

type ResidencePreview = {
  residence: { id: string; name: string; neighborhood: string };
  logements: { id: string; name: string; type: string }[];
};

export default function OnboardingClient({ userName }: { userName: string }) {
  const router = useRouter();
  const [joinCode, setJoinCode] = useState("");
  const [preview, setPreview] = useState<ResidencePreview | null>(null);
  const [logementId, setLogementId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function lookupResidence() {
    setLoading(true);
    try {
      const res = await fetch("/api/onboarding/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ joinCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Code invalide");
        return;
      }
      setPreview(data);
      setLogementId(null);
    } finally {
      setLoading(false);
    }
  }

  async function confirmJoin(byRequest: boolean) {
    if (!preview || !logementId) return;
    setLoading(true);
    try {
      const res = await fetch("/api/onboarding/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          residenceId: preview.residence.id,
          logementId,
          byRequest,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? "Erreur de rattachement");
        return;
      }
      if (data.pendingValidation) {
        toast.info("Demande envoyée — accès résident en attente de validation du syndic");
      } else {
        toast.success(`Bienvenue ${userName} ! Votre logement est rattaché.`);
      }
      router.replace("/app");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen flex-col bg-[#f4f1e8]">
      <main className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="w-full max-w-md space-y-6">
          <div className="flex flex-col items-center gap-3">
            <SmartOneLogo />
            <p className="text-center text-sm text-muted-foreground">
              Bienvenue {userName} ! Dernière étape : rattacher votre logement.
            </p>
          </div>

          <Card className="border-none shadow-lg">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg font-extrabold">
                <Building2 className="h-5 w-5 text-emerald-700" />
                Votre résidence
              </CardTitle>
              <CardDescription>
                Entrez le code résidence fourni par votre syndic (ex : ALMADIES01, NGOR02).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {!preview ? (
                <>
                  <div className="space-y-2">
                    <Label htmlFor="joinCode">Code résidence</Label>
                    <Input
                      id="joinCode"
                      className="h-12 text-center text-lg font-bold uppercase tracking-widest"
                      placeholder="ALMADIES01"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      onKeyDown={(e) => e.key === "Enter" && joinCode.length >= 4 && lookupResidence()}
                    />
                  </div>
                  <Button
                    className="h-12 w-full font-bold"
                    disabled={loading || joinCode.trim().length < 4}
                    onClick={lookupResidence}
                  >
                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Vérifier le code"}
                  </Button>
                </>
              ) : (
                <>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
                    <p className="font-bold text-emerald-900">{preview.residence.name}</p>
                    <p className="flex items-center gap-1 text-sm text-emerald-700">
                      <MapPin className="h-3.5 w-3.5" /> {preview.residence.neighborhood}, Dakar
                    </p>
                  </div>
                  <div className="space-y-2">
                    <Label>Choisissez votre logement</Label>
                    <div className="max-h-64 space-y-2 overflow-y-auto scroll-slim pr-1">
                      {preview.logements.map((l) => (
                        <button
                          key={l.id}
                          type="button"
                          onClick={() => setLogementId(l.id)}
                          className={`flex w-full items-center justify-between rounded-xl border p-3 text-left transition-all ${
                            logementId === l.id
                              ? "border-emerald-600 bg-emerald-50 ring-2 ring-emerald-600/30"
                              : "border-border bg-card hover:border-emerald-300"
                          }`}
                        >
                          <span className="font-semibold">{l.name}</span>
                          <span className="flex items-center gap-2">
                            <Badge variant="secondary">{l.type === "VILLA" ? "Villa" : "Appartement"}</Badge>
                            {logementId === l.id && <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <Button className="h-12 w-full font-bold" disabled={loading || !logementId} onClick={() => confirmJoin(false)}>
                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Rattacher mon logement"}
                  </Button>
                  <Button variant="ghost" className="w-full" onClick={() => setPreview(null)}>
                    <ArrowLeft className="mr-1 h-4 w-4" /> Autre code
                  </Button>
                </>
              )}
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Clock className="h-3.5 w-3.5" />
                Le rattachement est tracé et contrôlé par le syndic dans le back-office.
              </p>
            </CardContent>
          </Card>
        </div>
      </main>
    </div>
  );
}
