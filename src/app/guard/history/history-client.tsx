"use client";

import { useMemo, useState } from "react";
import { History, LogIn, LogOut } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusBadge } from "@/components/smartone/StatusBadge";
import { cn, formatDateTime } from "@/lib/utils";
import type { GuardScanDto } from "@/app/guard/types";

type TabValue = "all" | "entry" | "exit" | "today";

type Row =
  | { type: "separator"; key: string; label: string }
  | { type: "scan"; key: string; scan: GuardScanDto };

/** Clé numérique d'un jour (AAAA MM JJ) pour regrouper les scans par date. */
function dayKey(date: Date) {
  return date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
}

function dayLabel(date: Date, todayKey: number, yesterdayKey: number) {
  const key = dayKey(date);
  if (key === todayKey) return "Aujourd’hui";
  if (key === yesterdayKey) return "Hier";
  return date.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long" });
}

/** Historique filtrable : Tous / Entrées / Sorties / Aujourd'hui, avec séparateurs de date. */
export default function HistoryClient({ scans }: { scans: GuardScanDto[] }) {
  const [tab, setTab] = useState<TabValue>("all");

  const startOfToday = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return start;
  }, []);

  const counts = useMemo(
    () => ({
      all: scans.length,
      entry: scans.filter((scan) => scan.direction === "ENTRY").length,
      exit: scans.filter((scan) => scan.direction === "EXIT").length,
      today: scans.filter((scan) => new Date(scan.createdAt) >= startOfToday).length,
    }),
    [scans, startOfToday]
  );

  const filtered = useMemo(() => {
    switch (tab) {
      case "entry":
        return scans.filter((scan) => scan.direction === "ENTRY");
      case "exit":
        return scans.filter((scan) => scan.direction === "EXIT");
      case "today":
        return scans.filter((scan) => new Date(scan.createdAt) >= startOfToday);
      default:
        return scans;
    }
  }, [tab, scans, startOfToday]);

  const rows = useMemo<Row[]>(() => {
    const todayKey = dayKey(new Date());
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayKey = dayKey(yesterday);

    const result: Row[] = [];
    let currentDay = "";
    for (const scan of filtered) {
      const date = new Date(scan.createdAt);
      const key = String(dayKey(date));
      if (key !== currentDay) {
        currentDay = key;
        result.push({
          type: "separator",
          key: `sep-${key}`,
          label: dayLabel(date, todayKey, yesterdayKey),
        });
      }
      result.push({ type: "scan", key: scan.id, scan });
    }
    return result;
  }, [filtered]);

  return (
    <>
      <style>{`
        .guard-scroll::-webkit-scrollbar { width: 6px; }
        .guard-scroll::-webkit-scrollbar-track { background: transparent; }
        .guard-scroll::-webkit-scrollbar-thumb { background: #d6d3d1; border-radius: 999px; }
        .guard-scroll { scrollbar-width: thin; scrollbar-color: #d6d3d1 transparent; }
      `}</style>

      <Tabs value={tab} onValueChange={(value) => setTab(value as TabValue)}>
        <TabsList className="grid h-12 w-full grid-cols-4">
          <TabsTrigger value="all" className="text-xs sm:text-sm">
            Tous ({counts.all})
          </TabsTrigger>
          <TabsTrigger value="entry" className="text-xs sm:text-sm">
            Entrées ({counts.entry})
          </TabsTrigger>
          <TabsTrigger value="exit" className="text-xs sm:text-sm">
            Sorties ({counts.exit})
          </TabsTrigger>
          <TabsTrigger value="today" className="text-xs sm:text-sm">
            Aujourd’hui
          </TabsTrigger>
        </TabsList>
      </Tabs>

      <Card className="py-4">
        <CardContent className="px-2 sm:px-4">
          {rows.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-4 py-10 text-center">
              <History className="size-8 text-stone-300" aria-hidden="true" />
              <p className="text-sm font-medium text-stone-700">Aucun scan pour ce filtre</p>
              <p className="text-xs text-muted-foreground">
                Les passages apparaîtront ici dès le premier QR scanné à la guérite.
              </p>
            </div>
          ) : (
            <ul className="guard-scroll max-h-[480px] overflow-y-auto pr-1">
              {rows.map((row) =>
                row.type === "separator" ? (
                  <li
                    key={row.key}
                    className="sticky top-0 z-10 bg-background/95 px-2 py-1.5 text-[11px] font-bold uppercase tracking-wider text-stone-500 backdrop-blur-sm"
                  >
                    {row.label}
                  </li>
                ) : (
                  <li key={row.key} className="flex items-start gap-3 px-2 py-3">
                    <span
                      className={cn(
                        "mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-full",
                        row.scan.direction === "ENTRY"
                          ? "bg-emerald-100 text-emerald-700"
                          : "bg-stone-200 text-stone-600"
                      )}
                    >
                      {row.scan.direction === "ENTRY" ? (
                        <LogIn className="size-5" aria-hidden="true" />
                      ) : (
                        <LogOut className="size-5" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="text-sm font-semibold text-stone-900">{row.scan.personName}</p>
                        <StatusBadge status={row.scan.personType} className="hidden sm:inline-flex" />
                        <StatusBadge status={row.scan.result} />
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {row.scan.logementName} · {formatDateTime(row.scan.createdAt)}
                        {row.scan.scannedByName ? ` · par ${row.scan.scannedByName}` : ""}
                      </p>
                    </div>
                  </li>
                )
              )}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
