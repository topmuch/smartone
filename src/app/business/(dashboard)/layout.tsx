import { redirect } from "next/navigation";
import { getAuthorizedUser } from "@/lib/auth";
import { ProShell } from "@/components/smartone/ProShell";

/** Coquille patron / manager commerce : sidebar type syndic. Le rôle reste vérifié
 *  côté client par chaque page via /api/core/organisations. */
export default async function BusinessDashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getAuthorizedUser([]);
  if (!user) redirect("/login?next=/business");

  return (
    <ProShell product="business" userName={user.name}>
      {children}
    </ProShell>
  );
}
