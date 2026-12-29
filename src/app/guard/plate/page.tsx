import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { PlateClient } from "./plate-client";

export const metadata = { title: "Plaques — SmartOne" };

export default async function GuardPlatePage() {
  const user = await getAuthorizedUser(["GUARD"]);
  if (!user) redirect("/login?next=/guard/plate");

  const residence = user.residenceId
    ? await db.residence.findUnique({ where: { id: user.residenceId }, select: { name: true } })
    : null;
  if (!residence) return null;

  return <PlateClient residenceName={residence.name} />;
}
