import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { db } from "@/lib/db";
import ShoppingClient from "./shopping-client";
import { guardResidentModulePage } from "@/core/modules";

export default async function ShoppingPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app");
  const moduleBlocked = await guardResidentModulePage(user.id, "courses", "Liste de courses");
  if (moduleBlocked) return moduleBlocked;

  const memberships = await db.logementMember.findMany({
    where: { userId: user.id },
    include: { logement: { include: { residence: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  const main = memberships[0];
  if (!main) redirect("/onboarding");

  const items = await db.shoppingItem.findMany({
    where: { logementId: main.logementId },
    orderBy: [{ done: "asc" }, { createdAt: "asc" }],
  });

  return (
    <ShoppingClient
      logementName={main.logement.name}
      residenceName={main.logement.residence.name}
      items={items.map((i) => ({
        id: i.id,
        name: i.name,
        quantity: i.quantity,
        done: i.done,
      }))}
    />
  );
}
