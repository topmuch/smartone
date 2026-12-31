import { redirect } from "next/navigation";
import { CalendarDays, Megaphone, Pin } from "lucide-react";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/utils";
import { guardResidentModulePage } from "@/core/modules";

export default async function AnnouncementsPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app");
  const moduleBlocked = await guardResidentModulePage(user.id, "annonces", "Annonces du syndic");
  if (moduleBlocked) return moduleBlocked;

  const memberships = await db.logementMember.findMany({
    where: { userId: user.id },
    include: { logement: { include: { residence: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  const main = memberships[0];
  if (!main) redirect("/onboarding");
  const residence = main.logement.residence;

  const announcements = await db.announcement.findMany({
    where: { residenceId: residence.id },
    orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
    take: 60,
  });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight">
          <Megaphone className="h-5 w-5 text-emerald-700" aria-hidden="true" />
          Annonces du syndic
        </h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Informations officielles de {residence.name} ({residence.neighborhood})
        </p>
      </div>

      {announcements.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-border bg-card p-8 text-center">
          <Megaphone className="h-8 w-8 text-stone-400" aria-hidden="true" />
          <p className="text-sm font-semibold">Aucune annonce pour le moment</p>
          <p className="text-xs text-muted-foreground">
            Les communications du syndic de {residence.name} s&apos;afficheront ici.
          </p>
        </div>
      ) : (
        announcements.map((a) => (
          <Card key={a.id} className={a.pinned ? "border-amber-300" : undefined}>
            <CardContent className="flex flex-col gap-2 p-4">
              <div className="flex items-start justify-between gap-2">
                <h2 className="text-sm font-bold leading-snug">{a.title}</h2>
                {a.pinned && (
                  <Badge className="shrink-0 gap-1 border-amber-300 bg-accent text-accent-foreground">
                    <Pin className="h-3 w-3" aria-hidden="true" /> Épinglée
                  </Badge>
                )}
              </div>
              <p className="whitespace-pre-line text-sm text-foreground/90">{a.content}</p>
              <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <CalendarDays className="h-3 w-3" aria-hidden="true" />
                {formatDateTime(a.createdAt)}
              </p>
            </CardContent>
          </Card>
        ))
      )}
    </div>
  );
}
