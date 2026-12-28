"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Megaphone, Pin, PinOff, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { formatDateTime } from "@/lib/utils";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

export type AnnouncementRow = {
  id: string;
  title: string;
  content: string;
  pinned: boolean;
  createdAt: string;
};

async function callApi(
  url: string,
  method: "POST" | "PATCH" | "DELETE",
  body?: unknown
): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) return { ok: false, error: json.error ?? "Une erreur est survenue" };
  return { ok: true };
}

export function AnnouncementsClient({ announcements }: { announcements: AnnouncementRow[] }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [pinned, setPinned] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function publish() {
    const t = title.trim();
    const c = content.trim();
    if (!t || !c) {
      toast.error("Veuillez saisir un titre et un contenu pour l'annonce.");
      return;
    }
    setPublishing(true);
    const res = await callApi("/api/manager/announcements", "POST", { title: t, content: c, pinned });
    setPublishing(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Annonce publiée et notification envoyée à tous les résidents.");
    setTitle("");
    setContent("");
    setPinned(false);
    router.refresh();
  }

  async function togglePin(a: AnnouncementRow) {
    setBusyId(a.id);
    const res = await callApi("/api/manager/announcements", "PATCH", { id: a.id, pinned: !a.pinned });
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success(a.pinned ? "Annonce désépinglée." : "Annonce épinglée en tête de liste.");
    router.refresh();
  }

  async function remove(id: string) {
    setBusyId(id);
    const res = await callApi(`/api/manager/announcements?id=${encodeURIComponent(id)}`, "DELETE");
    setBusyId(null);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    toast.success("Annonce supprimée.");
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Annonces</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Communiquez avec tous les résidents : travaux, assemblées, consignes de sécurité…
        </p>
      </div>

      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="flex items-center gap-2 text-base">
            <Megaphone className="h-4.5 w-4.5 text-emerald-700" />
            Nouvelle annonce
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="announcement-title">Titre</Label>
            <Input
              id="announcement-title"
              placeholder="Ex : Coupure d'eau mardi matin"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="announcement-content">Contenu</Label>
            <Textarea
              id="announcement-content"
              placeholder="Détaillez l'annonce pour les résidents…"
              className="min-h-32"
              value={content}
              onChange={(e) => setContent(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <Switch id="announcement-pinned" checked={pinned} onCheckedChange={setPinned} />
              <Label htmlFor="announcement-pinned" className="cursor-pointer text-sm font-normal">
                Épingler l&apos;annonce en tête du fil
              </Label>
            </div>
            <Button
              onClick={publish}
              disabled={publishing}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              <Send className="mr-1.5 h-4 w-4" />
              {publishing ? "Publication…" : "Publier l'annonce"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <section aria-label="Annonces publiées" className="space-y-3">
        {announcements.length === 0 ? (
          <Card className="p-10 text-center">
            <Megaphone className="mx-auto h-10 w-10 text-muted-foreground/50" />
            <h2 className="mt-3 font-semibold">Aucune annonce publiée</h2>
            <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">
              Vos annonces apparaîtront ici et dans l&apos;application de tous les résidents.
            </p>
          </Card>
        ) : (
          announcements.map((a) => (
            <Card key={a.id} className="p-6">
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="flex items-center gap-2 font-bold">
                      <span className="truncate">{a.title}</span>
                      {a.pinned && (
                        <Badge className="shrink-0 border-amber-200 bg-amber-100 text-amber-800">
                          <Pin className="mr-1 h-3 w-3" />
                          Épinglée
                        </Badge>
                      )}
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Publiée le {formatDateTime(a.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyId === a.id}
                      onClick={() => togglePin(a)}
                      className={a.pinned ? "text-stone-600 hover:bg-stone-100" : "text-amber-700 hover:bg-amber-50"}
                    >
                      {a.pinned ? <PinOff className="mr-1.5 h-4 w-4" /> : <Pin className="mr-1.5 h-4 w-4" />}
                      {a.pinned ? "Désépingler" : "Épingler"}
                    </Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyId === a.id}
                          className="text-red-600 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="mr-1.5 h-4 w-4" />
                          Supprimer
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Supprimer cette annonce ?</AlertDialogTitle>
                          <AlertDialogDescription>
                            « {a.title} » sera retirée du fil d&apos;actualité des résidents.
                            Cette action est irréversible.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Annuler</AlertDialogCancel>
                          <AlertDialogAction
                            className="bg-red-600 text-white hover:bg-red-700"
                            onClick={() => remove(a.id)}
                          >
                            Supprimer
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
                <p className="whitespace-pre-wrap text-sm leading-relaxed text-stone-700">{a.content}</p>
              </div>
            </Card>
          ))
        )}
      </section>
    </div>
  );
}
