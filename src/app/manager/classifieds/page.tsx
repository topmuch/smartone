import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { ClassifiedsModClient } from "./classifieds-mod-client";

export const metadata = { title: "Modération annonces — Syndic" };

export default async function ManagerClassifiedsPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user) redirect("/login?next=/manager/classifieds");
  if (!user.residenceId) redirect("/manager");

  const items = await db.classified.findMany({
    where: { residenceId: user.residenceId },
    include: { author: { select: { name: true } }, logement: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 100,
  });

  return (
    <ClassifiedsModClient
      items={items.map((c) => ({
        id: c.id,
        categorie: c.categorie,
        titre: c.titre,
        description: c.description,
        prix: c.prix,
        photos: JSON.parse(c.photos) as string[],
        statut: c.statut,
        createdAt: c.createdAt.toISOString(),
        expiresAt: c.expiresAt.toISOString(),
        authorName: c.author.name,
        logementName: c.logement.name,
        reports: (JSON.parse(c.reportedBy || "[]") as string[]).length,
      }))}
    />
  );
}
