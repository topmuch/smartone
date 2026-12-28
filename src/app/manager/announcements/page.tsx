import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { AnnouncementsClient, type AnnouncementRow } from "./announcements-client";

export const metadata = { title: "Annonces — Espace syndic" };

export default async function ManagerAnnouncementsPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user?.residenceId) return null;
  const residenceId = user.residenceId;

  const announcements = await db.announcement.findMany({
    where: { residenceId },
    orderBy: [{ pinned: "desc" }, { createdAt: "desc" }],
    select: { id: true, title: true, content: true, pinned: true, createdAt: true },
  });

  const rows: AnnouncementRow[] = announcements.map((a) => ({
    id: a.id,
    title: a.title,
    content: a.content,
    pinned: a.pinned,
    createdAt: a.createdAt.toISOString(),
  }));

  return <AnnouncementsClient announcements={rows} />;
}
