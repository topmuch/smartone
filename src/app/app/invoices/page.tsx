import { Suspense } from "react";
import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { InvoicesClient } from "./invoices-client";
import { guardResidentModulePage } from "@/core/modules";

export const metadata = { title: "Mes factures — SmartOne" };

export default async function InvoicesPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/invoices");
  const moduleBlocked = await guardResidentModulePage(user.id, "factures", "Factures & charges");
  if (moduleBlocked) return moduleBlocked;
  return (
    <Suspense>
      <InvoicesClient />
    </Suspense>
  );
}
