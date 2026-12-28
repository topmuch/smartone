"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";

type NotificationRow = {
  id: string;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
};

const ALERT_TYPES = new Set(["CHILD_HOME", "SECURITY", "SOS", "FACTURE"]);

/** Cloche d'entête : badge de non-lues rafraîchi toutes les 20 s + notifications navigateur réelles. */
export default function NotificationsBell() {
  const [unread, setUnread] = useState<number | null>(null);
  const knownIds = useRef<Set<string> | null>(null);

  useEffect(() => {
    let alive = true;

    async function poll() {
      try {
        const res = await fetch("/api/notifications", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { notifications: NotificationRow[]; unreadCount: number };
        if (!alive) return;

        setUnread(data.unreadCount);

        // Notifications navigateur réelles pour les alertes enfant / sécurité nouvelles uniquement.
        if (knownIds.current === null) {
          knownIds.current = new Set(data.notifications.map((n) => n.id));
        } else {
          const canNotify = typeof Notification !== "undefined" && Notification.permission === "granted";
          for (const n of data.notifications) {
            if (!knownIds.current.has(n.id) && !n.read && ALERT_TYPES.has(n.type) && canNotify) {
              new Notification(n.title, { body: n.body });
            }
            knownIds.current.add(n.id);
          }
        }
      } catch {
        // réseau momentanément indisponible : on retente au prochain cycle
      }
    }

    poll();
    const timer = setInterval(poll, 20000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <Link
      href="/app/notifications"
      aria-label="Notifications"
      className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-emerald-50 transition-colors hover:bg-white/10"
    >
      <Bell className="h-5 w-5" aria-hidden="true" />
      {unread !== null && unread > 0 && (
        <span className="absolute right-0.5 top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-400 px-1 text-[11px] font-bold text-emerald-950">
          {unread > 9 ? "9+" : unread}
        </span>
      )}
    </Link>
  );
}
