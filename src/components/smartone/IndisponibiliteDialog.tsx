"use client";

/**
 * Dialog partagé « Marquer Permission / Congé / Maladie / Jour férié ».
 * Utilisé par le tableau de bord (bouton par employé) et l'écran Employés & boutiques (fiche).
 * Effet : ce jour-là, aucune alerte d'absence et AUCUNE retenue sur la paie.
 * Une déclaration existante peut être modifiée (remplacée) ou annulée.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatNomPropre } from "@/lib/utils";

export const TYPES_INDISPO: { value: string; label: string }[] = [
  { value: "PERMISSION", label: "Permission" },
  { value: "CONGE", label: "Congé" },
  { value: "MALADIE", label: "Maladie" },
  { value: "FERIE", label: "Jour férié" },
];

export type IndispoExistante = {
  id: string;
  date: string;
  type: string;
  note: string | null;
};

type Props = {
  orgId: string;
  employe: { id: string; name: string } | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Déclaration déjà existante pour ce jour (ouvert en mode modification). */
  existante?: IndispoExistante | null;
  /** Date présélectionnée (défaut : aujourd'hui). */
  dateDefaut?: string;
  onSaved?: () => void;
};

function aujourdhuiIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function IndisponibiliteDialog({ orgId, employe, open, onOpenChange, existante, dateDefaut, onSaved }: Props) {
  const [date, setDate] = useState(dateDefaut ?? aujourdhuiIso());
  const [type, setType] = useState("PERMISSION");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Réinitialise à chaque ouverture (déclaration existante = mode modification).
  useEffect(() => {
    if (open) {
      setDate(existante?.date ?? dateDefaut ?? aujourdhuiIso());
      setType(existante?.type ?? "PERMISSION");
      setNote(existante?.note ?? "");
    }
  }, [open, existante, dateDefaut]);

  async function enregistrer() {
    if (!orgId || !employe) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/business/indisponibilites?orgId=${orgId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeId: employe.id, date, type, note: note.trim() || undefined }),
      });
      const json = (await res.json().catch(() => null)) as { error?: string; message?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Enregistrement impossible");
        return;
      }
      toast.success(json?.message ?? "Journée autorisée enregistrée");
      onOpenChange(false);
      onSaved?.();
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setSaving(false);
    }
  }

  async function annuler() {
    if (!orgId || !existante) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/business/indisponibilites?orgId=${orgId}&id=${existante.id}`, {
        method: "DELETE",
      });
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        toast.error(json?.error ?? "Annulation impossible");
        return;
      }
      toast.success("Déclaration annulée — le jour redevient un jour normal");
      onOpenChange(false);
      onSaved?.();
    } catch {
      toast.error("Erreur réseau");
    } finally {
      setDeleting(false);
    }
  }

  const labelType = TYPES_INDISPO.find((t) => t.value === type)?.label ?? "Permission";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Marquer {labelType.toLowerCase()}</DialogTitle>
          <DialogDescription>
            {employe ? formatNomPropre(employe.name) : ""} — ce jour-là : aucune alerte d&apos;absence et aucune retenue sur la paie.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="indispo-type">Type de journée</Label>
            <Select value={type} onValueChange={setType}>
              <SelectTrigger id="indispo-type" aria-label="Type de journée" className="h-10">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TYPES_INDISPO.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="indispo-date">Date</Label>
            <Input id="indispo-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} className="h-10" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="indispo-note">Note (optionnel)</Label>
            <Input
              id="indispo-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex. : mariage d'un proche, fiches de soins à fournir…"
              className="h-10"
            />
          </div>
          <p className="rounded-lg bg-violet-50 px-3 py-2 text-xs text-violet-900">
            La journée est exclue du calcul des absences : le salaire n&apos;est pas réduit (pas de retenue salaire ÷ 26 × absences).
          </p>
        </div>
        <DialogFooter className="gap-2">
          {existante ? (
            <Button
              variant="outline"
              className="gap-1.5 border-red-200 text-red-700 hover:bg-red-50"
              disabled={deleting || saving}
              onClick={() => void annuler()}
            >
              {deleting ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : <Trash2 className="size-4" aria-hidden="true" />}
              Annuler la déclaration
            </Button>
          ) : null}
          <Button onClick={() => void enregistrer()} disabled={saving} className="gap-1.5">
            {saving ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            {existante ? "Modifier" : "Enregistrer"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
