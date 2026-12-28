import { db } from "@/lib/db";
import { jsonOk, requireApiUser } from "@/lib/api";
import { currentDutyPeriod, pickDutyPharmacy } from "@/app/app/duty-pharmacy";

/** GET /api/app/services — tous les services groupés par catégorie + pharmacie de garde courante. */
export async function GET() {
  const { error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;

  const services = await db.service.findMany({
    orderBy: [{ rating: "desc" }, { name: "asc" }],
  });

  const period = currentDutyPeriod();
  const duty = pickDutyPharmacy(
    services.filter((s) => s.category === "PHARMACY"),
    new Date()
  );

  return jsonOk({
    period,
    services: {
      ARTISAN: services.filter((s) => s.category === "ARTISAN"),
      ADDRESS: services.filter((s) => s.category === "ADDRESS"),
      DOCTOR: services.filter((s) => s.category === "DOCTOR"),
      PHARMACY: services.filter((s) => s.category === "PHARMACY"),
    },
    dutyPharmacyId: duty?.id ?? null,
  });
}
