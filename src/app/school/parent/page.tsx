import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import ParentClient from "./parent-client";

export const metadata = {
  title: "Smart School — Espace parent",
};

/** Espace parent PWA : session vérifiée côté serveur, rôle PARENT côté API. */
export default async function SchoolParentPage() {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/school/parent");
  return <ParentClient userName={user.name} />;
}
