import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import InviteClient from "./invite-client";
import { guardResidentModulePage } from "@/core/modules";

function localDateISO(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default async function InvitePage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app");
  const moduleBlocked = await guardResidentModulePage(user.id, "invitations", "Invitations & visiteurs");
  if (moduleBlocked) return moduleBlocked;

  const memberships = await db.logementMember.findMany({
    where: { userId: user.id },
    include: { logement: { include: { residence: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  if (memberships.length === 0) redirect("/onboarding");

  const logementIds = memberships.map((m) => m.logementId);
  const invitations = await db.invitation.findMany({
    where: { logementId: { in: logementIds } },
    include: { logement: { include: { residence: true } } },
    orderBy: { createdAt: "desc" },
    take: 150,
  });

  return (
    <InviteClient
      today={localDateISO(new Date())}
      logements={memberships.map((m) => ({
        id: m.logementId,
        name: m.logement.name,
        residenceName: m.logement.residence.name,
        isPrimary: m.isPrimary,
      }))}
      invitations={invitations.map((inv) => ({
        id: inv.id,
        guestName: inv.guestName,
        phone: inv.phone,
        qrCode: inv.qrCode,
        codeSecours: inv.codeSecours,
        type: inv.type,
        status: inv.status,
        startAt: inv.startAt.toISOString(),
        endAt: inv.endAt.toISOString(),
        maxUses: inv.maxUses,
        usedCount: inv.usedCount,
        plate: inv.plate,
        persons: inv.persons,
        vehicleAccess: inv.vehicleAccess,
        entryAt: inv.entryAt?.toISOString() ?? null,
        exitAt: inv.exitAt?.toISOString() ?? null,
        batchId: inv.batchId,
        batchLabel: inv.batchLabel,
        whatsappStatus: inv.whatsappStatus,
        whatsappSentAt: inv.whatsappSentAt?.toISOString() ?? null,
        note: inv.note,
        logementId: inv.logementId,
        logementName: inv.logement.name,
        residenceName: inv.logement.residence.name,
      }))}
    />
  );
}
