import { db } from "@/lib/db";

export type DayStat = {
  key: string;
  label: string;
  entries: number;
  exits: number;
};

export type TypeStat = {
  type: string;
  label: string;
  count: number;
};

export type ManagerStats = {
  days: DayStat[];
  totalEntries: number;
  totalExits: number;
  totalAuthorized: number;
  averagePerDay: number;
  topLogement: { name: string; count: number } | null;
  byType: TypeStat[];
  generatedAt: string;
};

const TYPE_LABELS: Record<string, string> = {
  MEMBER: "Membres",
  GUEST: "Invités",
  DELIVERY: "Livreurs",
  ARTISAN: "Artisans",
};

function dayKey(d: Date) {
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(d: Date) {
  return d
    .toLocaleDateString("fr-FR", { weekday: "short", day: "numeric" })
    .replace(".", "");
}

/** Agrégats des 7 derniers jours pour une résidence (entrées / sorties autorisées, top logement, répartition par type). */
export async function computeManagerStats(residenceId: string): Promise<ManagerStats> {
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekStart = new Date(todayStart.getTime() - 6 * 24 * 60 * 60 * 1000);

  const scans = await db.scan.findMany({
    where: {
      logement: { residenceId },
      result: "AUTHORIZED",
      createdAt: { gte: weekStart },
    },
    select: {
      direction: true,
      personType: true,
      createdAt: true,
      logement: { select: { name: true } },
    },
  });

  const days: DayStat[] = [];
  for (let i = 0; i < 7; i++) {
    const day = new Date(weekStart.getTime() + i * 24 * 60 * 60 * 1000);
    days.push({ key: dayKey(day), label: dayLabel(day), entries: 0, exits: 0 });
  }
  const dayIndex = new Map(days.map((d, index) => [d.key, index]));

  const typeCounts = new Map<string, number>();
  const entriesByLogement = new Map<string, number>();

  for (const scan of scans) {
    const index = dayIndex.get(dayKey(new Date(scan.createdAt)));
    if (index !== undefined) {
      const day = days[index];
      if (day) {
        if (scan.direction === "ENTRY") day.entries += 1;
        else if (scan.direction === "EXIT") day.exits += 1;
      }
    }
    typeCounts.set(scan.personType, (typeCounts.get(scan.personType) ?? 0) + 1);
    if (scan.direction === "ENTRY") {
      entriesByLogement.set(
        scan.logement.name,
        (entriesByLogement.get(scan.logement.name) ?? 0) + 1
      );
    }
  }

  const totalEntries = days.reduce((sum, d) => sum + d.entries, 0);
  const totalExits = days.reduce((sum, d) => sum + d.exits, 0);

  let topLogement: ManagerStats["topLogement"] = null;
  for (const [name, count] of entriesByLogement) {
    if (!topLogement || count > topLogement.count) topLogement = { name, count };
  }

  const knownTypes = Object.keys(TYPE_LABELS);
  const byType: TypeStat[] = knownTypes
    .map((type) => ({ type, label: TYPE_LABELS[type] ?? type, count: typeCounts.get(type) ?? 0 }))
    .concat(
      [...typeCounts.entries()]
        .filter(([type]) => !knownTypes.includes(type))
        .map(([type, count]) => ({ type, label: type, count }))
    )
    .filter((t) => t.count > 0);

  return {
    days,
    totalEntries,
    totalExits,
    totalAuthorized: totalEntries + totalExits,
    averagePerDay: Math.round((totalEntries / 7) * 10) / 10,
    topLogement,
    byType,
    generatedAt: now.toISOString(),
  };
}
