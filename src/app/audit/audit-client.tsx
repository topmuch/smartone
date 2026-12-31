"use client";

// Client de la page publique /audit — interroge l'API de vérification
// avec l'empreinte passée dans l'URL (?v=...) et affiche le verdict.
import { useEffect, useState } from "react";
import Link from "next/link";
import { BadgeCheck, CircleAlert, Loader2, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type VerifyResponse = {
  verdict?: "AUTHENTIQUE" | "ECHEC";
  checkedAt?: string;
  document?: {
    ecole: string;
    eleve: string;
    classe: string;
    carteCode: string;
    periode: string;
    lignes: number;
    lignesDeclarees: number;
  };
  verifications?: {
    premiereLigne: boolean;
    derniereLigne: boolean;
    nombreDeLignes: boolean;
    chaineDeHachage: boolean;
  };
  message?: string;
  error?: string;
};

export function AuditClient() {
  const [state, setState] = useState<"loading" | "done" | "error">("loading");
  const [data, setData] = useState<VerifyResponse | null>(null);

  useEffect(() => {
    const v = new URLSearchParams(window.location.search).get("v") ?? "";
    if (!v) {
      setState("error");
      return;
    }
    fetch(`/api/school/journal/verify?v=${encodeURIComponent(v)}`)
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as VerifyResponse | null;
        if (!res.ok) {
          setData({ error: json?.error ?? "Vérification impossible" });
          setState("error");
        } else {
          setData(json);
          setState("done");
        }
      })
      .catch(() => {
        setData({ error: "Erreur réseau — réessayez" });
        setState("error");
      });
  }, []);

  return (
    <div className="flex min-h-screen items-center justify-center bg-stone-50 p-4">
      <div className="w-full max-w-md space-y-4">
        <div className="flex items-center justify-center gap-2 text-emerald-900">
          <ShieldCheck className="size-6" aria-hidden="true" />
          <p className="text-lg font-bold">SmartOne — Vérification d&apos;authenticité</p>
        </div>

        {state === "loading" ? (
          <Card>
            <CardContent className="flex items-center justify-center gap-3 py-10">
              <Loader2 className="size-6 animate-spin text-emerald-700" aria-hidden="true" />
              <p className="text-sm text-muted-foreground">Vérification du document…</p>
            </CardContent>
          </Card>
        ) : state === "error" ? (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg text-red-800">
                <CircleAlert className="size-6" aria-hidden="true" />
                Vérification impossible
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                {data?.error ?? "Aucune empreinte fournie. Scannez le QR imprimé sur le document PDF officiel."}
              </p>
              <Button asChild variant="outline" className="w-full">
                <Link href="/">Retour à SmartOne</Link>
              </Button>
            </CardContent>
          </Card>
        ) : data?.verdict === "AUTHENTIQUE" && data.document ? (
          <Card className="border-emerald-300">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg text-emerald-800">
                <BadgeCheck className="size-7 text-emerald-600" aria-hidden="true" />
                Document authentique
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-emerald-800">{data.message}</p>
              <dl className="rounded-lg bg-stone-50 p-3 text-sm">
                {[
                  ["École", data.document.ecole],
                  ["Élève", `${data.document.eleve} (${data.document.classe})`],
                  ["Carte", data.document.carteCode],
                  ["Période", data.document.periode],
                  ["Lignes de scan", `${data.document.lignes}`],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-baseline justify-between gap-3 py-0.5">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="text-right font-semibold">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs text-muted-foreground">
                Vérifié contre la chaîne de hachage scellée du journal — à {data.checkedAt ? new Date(data.checkedAt).toLocaleString("fr-FR") : "—"}.
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-red-300">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 text-lg text-red-800">
                <CircleAlert className="size-7 text-red-600" aria-hidden="true" />
                Vérification échouée
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-red-800">{data?.message ?? "Ce document ne correspond pas au journal de l'école (ou a été altéré)."}</p>
              {data?.document ? (
                <p className="text-xs text-muted-foreground">
                  Document déclaré : {data.document.ecole} — {data.document.eleve} — {data.document.periode} ({data.document.lignesDeclarees} lignes déclarées, {data.document.lignes} réelles).
                </p>
              ) : null}
              <Button asChild variant="outline" className="w-full">
                <Link href="/">Retour à SmartOne</Link>
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
