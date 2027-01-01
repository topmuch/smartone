"use client";

// ─────────────────────────────────────────────────────────────
// LOGO DE L'ORGANISATION — carte réutilisée dans les paramètres de CHAQUE
// produit (Smart School : école ; Smart Cité : résidence ; Smart Business :
// commerce). Le logo apparaît ensuite sur le scanner gardien, les dashboards
// école / parent / syndic / commerce et la carte publique QR.
// ─────────────────────────────────────────────────────────────
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

async function compressLogo(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 256 / Math.max(img.width, img.height));
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("canvas"));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.onerror = reject;
      img.src = reader.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export function OrgLogoCard({
  orgId,
  initialLogo,
  label = "Logo de l'organisation",
  hint = "Affiché sur le scanner gardien, les dashboards et la carte QR publique.",
}: {
  orgId: string;
  initialLogo: string | null;
  label?: string;
  hint?: string;
}) {
  const [logo, setLogo] = useState<string | null>(initialLogo);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  async function save(dataUrl: string | null) {
    setBusy(true);
    try {
      const res = await fetch("/api/core/organisation-logo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, logo: dataUrl }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; logo?: string | null } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Enregistrement impossible");
        return;
      }
      setLogo(json?.logo ?? null);
      toast.success(dataUrl ? "Logo enregistré — visible sur le scanner, les dashboards et la carte QR." : "Logo retiré");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardContent className="flex items-center gap-4 p-4">
        {logo ? (
          <img src={logo} alt={label} className="size-20 rounded-xl border object-cover ring-1 ring-stone-200" />
        ) : (
          <span className="flex size-20 items-center justify-center rounded-xl border border-dashed bg-stone-50 text-stone-400">
            <Camera className="size-6" aria-hidden="true" />
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-2">
          <p className="text-sm font-semibold">{label}</p>
          <p className="text-xs text-muted-foreground">{hint}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" className="h-9" disabled={busy} onClick={() => inputRef.current?.click()}>
              {busy ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Camera className="size-4" aria-hidden="true" />}
              {logo ? "Changer le logo" : "Ajouter un logo"}
            </Button>
            {logo ? (
              <Button type="button" variant="outline" size="sm" className={cn("h-9 text-red-700 hover:bg-red-50")} disabled={busy} onClick={() => void save(null)}>
                <Trash2 className="size-4" aria-hidden="true" />
                Retirer
              </Button>
            ) : null}
          </div>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          className="hidden"
          aria-label={label}
          onChange={async (event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (!file) return;
            try {
              const dataUrl = await compressLogo(file);
              await save(dataUrl);
            } catch {
              toast.error("Impossible de lire cette image.");
            }
          }}
        />
      </CardContent>
    </Card>
  );
}
