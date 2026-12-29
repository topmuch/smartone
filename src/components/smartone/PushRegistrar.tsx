"use client";

import { useEffect, useState } from "react";

/**
 * Active les notifications Web Push réelles :
 * demande la permission navigateur, enregistre l'abonnement VAPID
 * et le pousse vers /api/push/subscribe pour réception côté serveur.
 */
export default function PushRegistrar() {
  const [state, setState] = useState<"idle" | "unsupported" | "denied" | "prompt" | "subscribed">("idle");

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setState("unsupported");
      return;
    }
    if (typeof Notification !== "undefined" && Notification.permission === "denied") {
      setState("denied");
      return;
    }
    setState("prompt");

    let cancelled = false;

    async function subscribe() {
      try {
        const registration = await navigator.serviceWorker.register("/sw.js");
        await navigator.serviceWorker.ready;

        // Clé publique VAPID servie par l'API
        const keyRes = await fetch("/api/push/public-key", { cache: "no-store" });
        if (!keyRes.ok || cancelled) return;
        const { publicKey } = (await keyRes.json()) as { publicKey?: string };
        if (!publicKey || cancelled) return;

        const permission =
          typeof Notification !== "undefined" && Notification.permission === "granted"
            ? Notification.permission
            : await Notification.requestPermission();
        if (permission !== "granted" || cancelled) {
          if (permission === "denied") setState("denied");
          return;
        }

        const urlBase64ToUint8 = (base64: string) => {
          const padding = "=".repeat((4 - (base64.length % 4)) % 4);
          const normalized = (base64 + padding).replace(/-/g, "+").replace(/_/g, "/");
          const raw = atob(normalized);
          return Uint8Array.from(raw, (c) => c.charCodeAt(0));
        };

        const existing = await registration.pushManager.getSubscription();
        const sub =
          existing ??
          (await registration.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8(publicKey),
          }));
        if (!sub || cancelled) return;

        const json = sub.toJSON();
        await fetch("/api/push/subscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(json),
        });
        setState("subscribed");
      } catch {
        // push indisponible sur ce navigateur : silencieux, l'app reste utilisable
      }
    }

    void subscribe();
    return () => {
      cancelled = true;
    };
  }, []);

  // Ce composant n'a pas d'UI : il active les notifications système en arrière-plan.
  void state;
  return null;
}
