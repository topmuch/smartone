import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { presenceOfMembers } from "@/lib/scan";
import { houseQrPayload } from "@/lib/qr";
import HouseClient from "./house-client";

export default async function HousePage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app");

  const memberships = await db.logementMember.findMany({
    where: { userId: user.id },
    include: { logement: { include: { residence: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  const main = memberships.find((m) => m.isPrimary) ?? memberships[0];
  if (!main) redirect("/onboarding");
  const { logement } = main;

  const [presence, scans] = await Promise.all([
    presenceOfMembers(logement.id),
    db.scan.findMany({
      where: { logementId: logement.id },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
  ]);

  return (
    <HouseClient
      isPrimary={main.isPrimary}
      logementName={logement.name}
      residenceName={logement.residence.name}
      qrHouseCode={logement.qrHouseCode}
      houseQrValue={houseQrPayload(logement.qrHouseCode)}
      absence={{
        active: logement.absenceActive,
        start: logement.absenceStart ? logement.absenceStart.toISOString() : null,
        end: logement.absenceEnd ? logement.absenceEnd.toISOString() : null,
      }}
      members={presence.map((p) => ({
        memberId: p.memberId,
        userId: p.userId,
        name: p.name,
        type: p.type,
        isPrimary: p.isPrimary,
        photo: p.photo,
        status: p.status,
        lastScanAt: p.lastScanAt,
        lastDirection: p.lastDirection,
        dateNaissance: p.dateNaissance,
        sortieSeuleAutorisee: p.sortieSeuleAutorisee,
      }))}
      scans={scans.map((s) => ({
        id: s.id,
        personName: s.personName,
        personType: s.personType,
        direction: s.direction,
        result: s.result,
        scannedByName: s.scannedByName,
        createdAt: s.createdAt.toISOString(),
      }))}
    />
  );
}
