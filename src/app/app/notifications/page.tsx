"use client";

import { useCallback, useEffect, useState } from "react";
import { Baby, Bell, BellOff, Camera, CheckCheck, Info, Megaphone, QrCode, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { timeAgo } from "@/lib/utils";
import { cn } from "@/lib/utils";
import VisiteursEnAttente from "../visiteurs-en-attente";

type NotificationRow = {
  id: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
};

const TYPE_ICONS: Record<string, { icon: React.ElementType; className: string; label: string }> = {
  CHILD_HOME: { icon: Baby, className: "bg-emerald-50 text-emerald-700", label: "Enfant" },
  SECURITY: { icon: ShieldAlert, className: "bg-red-50 text-red-700", label: "Sécurité" },
  ANNOUNCEMENT: { icon: Megaphone, className: "bg-accent text-accent-foreground", label: "Annonce" },
  REPORT: { icon: Camera, className: "bg-stone-100 text-stone-600", label: "Signalement" },
  INVITATION: { icon: QrCode, className: "bg-emerald-50 text-emerald-700", label: "Invitation" },
  INFO: { icon: Info, className: "bg-stone-100 text-stone-600", label: "Info" },
};

const FALLBACK_META: { icon: React.ElementType; className: string; label: string } = {
  icon: Info,
  className: "bg-stone-100 text-stone-600",
  label: "Info",
};

const SECURITY_TYPES = new Set(["SECURITY", "SOS"]);

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<NotificationRow[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [markingAll, setMarkingAll] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { notifications: NotificationRow[]; unreadCount: number };
      setNotifications(data.notifications);
      setUnreadCount(data.unreadCount);
    } catch {
      // réseau indisponible : on retente au prochain cycle
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(load, 15000);
    return () => clearInterval(timer);
  }, [load]);

  async function markAllRead() {
    setMarkingAll(true);
    try {
      const res = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ all: true }),
      });
      if (!res.ok) throw new Error();
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
      toast.success("Toutes les notifications sont marquées comme lues.");
    } catch {
      toast.error("Impossible de marquer comme lu. Réessayez.");
    } finally {
      setMarkingAll(false);
    }
  }

  async function markOneRead(id: string) {
    const target = notifications.find((n) => n.id === id);
    if (!target || target.read) return;
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    setUnreadCount((c) => Math.max(0, c - 1));
    try {
      const res = await fetch("/api/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [id] }),
      });
      if (!res.ok) throw new Error();
    } catch {
      // Restauration en cas d'échec réseau
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: false } : n)));
      setUnreadCount((c) => c + 1);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
            <Bell className="h-5 w-5 text-emerald-700" aria-hidden="true" />
            Notifications
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {unreadCount > 0 ? `${unreadCount} non lue${unreadCount > 1 ? "s" : ""}` : "Vous êtes à jour"}
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={markAllRead}
          disabled={markingAll || unreadCount === 0}
          className="gap-1.5"
        >
          {markingAll ? (
            <CheckCheck className="h-4 w-4 animate-pulse" aria-hidden="true" />
          ) : (
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
          )}
          Tout marquer comme lu
        </Button>
      </div>

      {/* Visiteurs sans QR — validation instantanée du propriétaire */}
      <VisiteursEnAttente />

      {loading ? (
        <div className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-24 animate-pulse rounded-2xl bg-muted" />
          ))}
        </div>
      ) : notifications.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <BellOff className="h-8 w-8 text-stone-400" aria-hidden="true" />
          <p className="text-sm font-semibold">Aucune notification</p>
          <p className="text-xs text-muted-foreground">
            Les alertes enfant, sécurité et annonces du syndic arriveront ici.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {/* Alertes sécurité TOUJOURS en premier, en rouge — puis le reste par date. */}
          {[...notifications]
            .sort((a, b) => {
              const secA = SECURITY_TYPES.has(a.type) ? 1 : 0;
              const secB = SECURITY_TYPES.has(b.type) ? 1 : 0;
              if (secA !== secB) return secB - secA;
              return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
            })
            .map((n) => {
            const meta = TYPE_ICONS[n.type] ?? FALLBACK_META;
            const Icon = meta.icon;
            const estSecurite = SECURITY_TYPES.has(n.type);
            return (
              <Card
                key={n.id}
                role="button"
                tabIndex={0}
                onClick={() => markOneRead(n.id)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    markOneRead(n.id);
                  }
                }}
                aria-label={`Notification : ${n.title}. ${n.read ? "Lue" : "Non lue"}`}
                className={cn(
                  "cursor-pointer py-0 transition-colors hover:bg-muted/60",
                  estSecurite
                    ? n.read
                      ? "border-red-200 bg-red-50/40"
                      : "border-red-300 bg-red-50"
                    : n.read
                      ? "bg-card"
                      : "border-emerald-200 bg-accent/40"
                )}
              >
                <CardContent className="flex gap-3 p-4">
                  <span
                    className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
                      estSecurite ? "bg-red-100 text-red-700" : meta.className,
                    )}
                    aria-hidden="true"
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className={cn("text-sm font-bold leading-snug", estSecurite && "text-red-900")}>
                        {n.title}
                        {!n.read && (
                          <span
                            className={cn("ml-2 inline-block h-2 w-2 rounded-full", estSecurite ? "bg-red-600" : "bg-amber-500")}
                            aria-label="Non lue"
                          />
                        )}
                      </p>
                      <span className="shrink-0 text-[11px] text-muted-foreground">{timeAgo(n.createdAt)}</span>
                    </div>
                    <p className="mt-1 text-sm text-foreground/85">{n.body}</p>
                    <p
                      className={cn(
                        "mt-1 text-[11px] font-medium uppercase tracking-wide",
                        estSecurite ? "text-red-600" : "text-muted-foreground",
                      )}
                    >
                      {estSecurite ? "⚠️ Alerte sécurité" : meta.label}
                    </p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
