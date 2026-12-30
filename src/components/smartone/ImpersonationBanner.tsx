"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { DoorOpen, UserCog } from "lucide-react";

type Status = {
  active: boolean;
  adminName?: string;
  target?: { name: string; role: string } | null;
};

/** Bandeau flottant affiché tant que le superadmin navigue dans l'espace d'un
 *  client (impersonation). Permet de sortir et de retrouver sa session admin. */
export default function ImpersonationBanner() {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/superadmin/impersonate")
      .then((r) => (r.ok ? r.json() : null))
      .then((j: Status | null) => {
        if (alive) setStatus(j);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  if (!status?.active) return null;

  async function quit() {
    setBusy(true);
    try {
      await fetch("/api/superadmin/impersonate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "stop" }),
      });
      router.push("/superadmin");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-900 shadow-lg">
      <UserCog className="size-4 shrink-0" aria-hidden="true" />
      <span className="max-w-[240px] truncate sm:max-w-none">
        Vous naviguez en tant que <strong>{status.target?.name ?? "client"}</strong>
      </span>
      <button
        type="button"
        onClick={quit}
        disabled={busy}
        className="flex items-center gap-1 rounded-full bg-amber-600 px-2.5 py-1 text-[11px] font-bold text-white transition-colors hover:bg-amber-700 disabled:opacity-50"
      >
        <DoorOpen className="size-3.5" aria-hidden="true" />
        {busy ? "Sortie…" : "Quitter"}
      </button>
    </div>
  );
}
