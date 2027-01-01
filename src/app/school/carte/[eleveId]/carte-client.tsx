"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { QrImage } from "@/components/smartone/QrImage";
import { initials } from "@/lib/utils";
import { relationLabelClient } from "./labels";

type CarteData = {
  eleve: {
    id: string;
    firstName: string;
    lastName: string;
    matricule: string | null;
    birthDate: string | null;
    photoUrl: string | null;
    carteCode: string;
    statut: string;
  } | null;
  classe: { id: string; name: string };
  anneeScolaire: string | null;
  orgId?: string;
  orgName: string;
  orgLogo: string | null;
  carteCode: string;
  qrUrl: string;
  tuteurs?: { id: string; name: string; relation: string; qrCode: string }[];
};

export default function CarteClient({ eleveId }: { eleveId: string }) {
  const [data, setData] = useState<CarteData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    setOrigin(window.location.origin);
    (async () => {
      try {
        const res = await fetch(`/api/school/carte?eleveId=${eleveId}`);
        const json = (await res.json().catch(() => null)) as CarteData | { error?: string } | null;
        if (!res.ok) {
          setError((json as { error?: string })?.error ?? "Chargement impossible");
          return;
        }
        setData(json as CarteData);
      } catch {
        setError("Erreur réseau");
      }
    })();
  }, [eleveId]);

  if (error) {
    return (
      <div className="mx-auto max-w-xl space-y-4 p-6 text-center">
        <p className="text-sm text-[#DC2626]">{error}</p>
        <Button asChild variant="outline">
          <Link href="/school/eleves">Retour aux élèves</Link>
        </Button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex justify-center p-10">
        <Loader2 className="size-6 animate-spin text-[#78716C]" aria-hidden="true" />
      </div>
    );
  }

  const eleve = data.eleve;
  if (!eleve) {
    toast.error("Données de carte incomplètes");
    return null;
  }

  const fullName = `${eleve.firstName} ${eleve.lastName}`;

  return (
    <div className="theme-ecole mx-auto max-w-3xl space-y-4 p-4 sm:p-6">
      <style>{`
        @media print {
          body { background: #ffffff; }
          .no-print { display: none !important; }
          .print-zone { position: absolute; inset: 0; margin: 0; padding: 24px; width: 100%; }
        }
      `}</style>

      <div className="no-print flex items-center justify-between gap-2">
        <Button asChild variant="outline">
          <Link href="/school/eleves">
            <ArrowLeft className="size-4" aria-hidden="true" />
            Retour aux élèves
          </Link>
        </Button>
        <Button onClick={() => window.print()} className="bg-[#14532D] text-white hover:bg-[#0F3D22]">
          <Printer className="size-4" aria-hidden="true" />
          Imprimer
        </Button>
      </div>

      <div className="print-zone space-y-6">
        {/* Carte élève — même palette, police et arrondis que l'application :
            photo en grand, prénom et nom en 800, classe en badge vert clair,
            QR bien contrasté sur fond blanc. */}
        <div className="mx-auto max-w-md overflow-hidden rounded-2xl border-2 shadow-[0_1px_3px_rgba(0,0,0,0.06)]" style={{ borderColor: "#14532D" }}>
          <div className="flex items-center gap-3 bg-[#14532D] px-4 py-3 text-white">
            {data.orgLogo ? (
              <img src={data.orgLogo} alt={`Logo ${data.orgName}`} className="size-10 rounded-lg object-cover" />
            ) : (
              <span className="flex size-10 items-center justify-center rounded-lg bg-white/15 text-xs font-bold">
                {initials(data.orgName)}
              </span>
            )}
            <div className="min-w-0">
              <p className="truncate text-sm font-bold">{data.orgName}</p>
              <p className="text-xs text-white/80">Carte élève — scannez en cas de besoin</p>
            </div>
          </div>
          <div className="flex gap-4 bg-white p-4">
            {eleve.photoUrl ? (
              <img src={eleve.photoUrl} alt={`Photo de ${fullName}`} className="size-28 rounded-xl object-cover ring-1 ring-[#E7DFD3]" />
            ) : (
              <span className="flex size-28 items-center justify-center rounded-xl bg-[#F5F0E8] text-lg font-bold text-[#78716C]">
                {initials(fullName)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xl font-extrabold leading-tight text-[#1C1917]">{fullName}</p>
              <p className="mt-1 inline-flex rounded-full bg-[#DCFCE7] px-3 py-0.5 text-sm font-semibold text-[#14532D]">
                {data.classe.name}
              </p>
              <p className="mt-1 text-sm text-[#78716C]">{data.anneeScolaire ?? "Année en cours"}</p>
              <p className="mt-1 font-mono text-xs text-[#78716C]">{eleve.carteCode}</p>
              {eleve.matricule ? <p className="text-xs text-[#78716C]">Matricule : {eleve.matricule}</p> : null}
            </div>
          </div>
          <div className="flex flex-col items-center border-t border-dashed border-[#E7DFD3] bg-white p-4">
            <QrImage value={origin ? `${origin}/e/${eleve.carteCode}` : `/e/${eleve.carteCode}`} size={150} />
            <p className="mt-2 text-center text-xs text-[#78716C]">
              QR caméléon : fiche école pendant les cours, contacts de secours hors école
            </p>
          </div>
        </div>

        {/* QR tuteurs imprimables */}
        {data.tuteurs && data.tuteurs.length > 0 ? (
          <div className="mx-auto max-w-md rounded-2xl border p-4">
            <p className="text-sm font-bold">QR de récupération — tuteurs autorisés</p>
            <p className="mt-0.5 text-xs text-[#78716C]">
              À découper : le vigile scanne ce QR pour finaliser la sortie de {eleve.firstName}.
            </p>
            <ul className="mt-3 grid grid-cols-2 gap-3">
              {data.tuteurs.map((t) => (
                <li key={t.id} className="flex flex-col items-center rounded-xl border border-dashed p-3 text-center">
                  <QrImage value={t.qrCode} size={110} />
                  <p className="mt-2 text-xs font-semibold">{t.name}</p>
                  <p className="text-xs text-[#78716C]">{relationLabelClient(t.relation)}</p>
                  <p className="font-mono text-[10px] text-[#78716C]">{t.qrCode}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </div>
  );
}
