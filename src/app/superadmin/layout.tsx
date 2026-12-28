import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { SuperAdminShell } from "./nav-client";

export const metadata = { title: "Console d'administration" };

export default async function SuperAdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthorizedUser(["SUPERADMIN"]);
  if (!user) redirect("/login?next=/superadmin");

  return <SuperAdminShell adminName={user.name}>{children}</SuperAdminShell>;
}
