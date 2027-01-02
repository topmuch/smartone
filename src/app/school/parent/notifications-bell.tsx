"use client";

// ─────────────────────────────────────────────────────────────
// Cloche de notifications de l'espace parent : badge de non-lues
// rafraîchi toutes les 20 s, panneau déroulant des notifications
// reçues (sorties scolaires, annonces, alertes enfant…). Reçoit les
// mêmes notifications que le reste de la plateforme (API réelle).
// ─────────────────────────────────────────────────────────────
import { useCallback, useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import { cn } from "@/lib/utils";

type NotificationRow = {
  id: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
};

export default function NotificationsBellParent() {
  const [unread, setUnread] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loadedOnce, setLoadedOnce] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { notifications: NotificationRow[]; unreadCount: number };
      setUnread(data.unreadCount);
      setItems(data.notifications.slice(0, 30));
      setLoadedOnce(true);
    } catch {
      // best-effort
    }
  }, []);

  useEffect(() => {
    let alive = true;
    async function poll() {
      if (!alive) return;
      try {
        const res = await fetch("/api/notifications", { cache: "no-store" });
        if (!res.ok || !alive) return;
        const data = (await res.json()) as { notifications: NotificationRow[]; unreadCount: number };
        setUnread(data.unreadCount);
        setItems(data.notifications.slice(0, 30));
        setLoadedOnce(true);
      } catch {
        // best-effort
      }
    }
    void poll();
    const timer = setInterval(() => void poll(), 20_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  async function toutLire() {
    await fetch("/api/notifications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    }).catch(() => undefined);
    void load();
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifications${unread ? ` — ${unread} non lue${unread > 1 ? "s" : ""}` : ""}`}
        aria-expanded={open}
        className="relative flex size-11 items-center justify-center rounded-xl border border-[#E7DFD3] bg-white text-[#14532D] transition-colors hover:bg-[#DCFCE7]"
      >
        <Bell className="size-5" aria-hidden="true" />
        {unread ? (
          <span className="absolute -right-1 -top-1 flex min-w-5 items-center justify-center rounded-full bg-[#DC2626] px-1 text-[11px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />
      ) : null}
      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-[340px] max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-[#E7DFD3] bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-[#E7DFD3] px-4 py-3">
            <p className="text-sm font-bold text-[#1C1917]">Notifications</p>
            <div className="flex items-center gap-1">
              {unread ? (
                <button
                  type="button"
                  onClick={() => void toutLire()}
                  className="rounded-lg px-2 py-1 text-xs font-semibold text-[#14532D] hover:bg-[#DCFCE7]"
                >
                  Tout lire
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Fermer"
                className="rounded-lg p-1 text-[#78716C] hover:bg-[#F5F0E8]"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="max-h-[60vh] overflow-y-auto">
            {items.length === 0 ? (
              <p className="p-4 text-sm text-[#78716C]">
                {loadedOnce ? "Aucune notification pour le moment." : "Chargement…"}
              </p>
            ) : (
              items.map((n) => (
                <div
                  key={n.id}
                  className={cn("border-b border-[#F5F0E8] px-4 py-3 last:border-none", !n.read && "bg-[#DCFCE7]/40")}
                >
                  <p className="text-sm font-semibold text-[#1C1917]">{n.title}</p>
                  <p className="mt-0.5 text-sm leading-snug text-[#78716C]">{n.body}</p>
                  <p className="mt-1 text-[11px] text-[#78716C]/80">
                    {new Date(n.createdAt).toLocaleString("fr-FR", { timeZone: "Africa/Dakar", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
