import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { getOrgModuleStates } from "@/core/modules";
import { residenceOrgKey } from "@/core/modules-catalog";
import { currentDutyPeriod, pickDutyPharmacy } from "../duty-pharmacy";
import ServicesClient from "./services-client";

function localDateISO(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default async function ServicesPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app");

  // Résidence principale du résident → modules activés (l'onglet Services
  // n'affiche que les modules actifs de CETTE résidence).
  const firstMembership = await db.logementMember.findFirst({
    where: { userId: user.id },
    include: { logement: { select: { residenceId: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  const moduleStates = firstMembership
    ? await getOrgModuleStates(residenceOrgKey(firstMembership.logement.residenceId), "CITE")
    : {};

  const services = await db.service.findMany({
    orderBy: [{ rating: "desc" }, { name: "asc" }],
  });

  const period = currentDutyPeriod();
  const duty = pickDutyPharmacy(services.filter((s) => s.category === "PHARMACY"));

  return (
    <ServicesClient
      today={localDateISO(new Date())}
      period={period}
      services={services.map((s) => ({
        id: s.id,
        category: s.category,
        name: s.name,
        phone: s.phone,
        zone: s.zone,
        specialty: s.specialty,
        houseCall: s.houseCall,
        rating: s.rating,
        ratingCount: s.ratingCount,
        address: s.address,
        distanceKm: s.distanceKm,
        dutyPeriod: s.dutyPeriod,
        isOnDuty: s.isOnDuty,
        priceRange: s.priceRange,
        available: s.available,
        verified: s.verified,
      }))}
      dutyPharmacyId={duty?.id ?? null}
      moduleStates={moduleStates}
    />
  );
}
