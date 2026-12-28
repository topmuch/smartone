import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { db } from "@/lib/db";
import { FacturesClient } from "./factures-client";

export const metadata = { title: "Factures — Syndic" };

export default async function ManagerFacturesPage() {
  const user = await getAuthorizedUser(["MANAGER"]);
  if (!user) redirect("/login?next=/manager/factures");
  if (!user.residenceId) redirect("/manager");

  const logements = await db.logement.findMany({
    where: { residenceId: user.residenceId },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
  });

  return <FacturesClient logements={logements} />;
}
