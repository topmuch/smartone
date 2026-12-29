import { Suspense } from "react";
import { getAuthorizedUser } from "@/lib/auth";
import { redirect } from "next/navigation";
import { InvoicesClient } from "./invoices-client";

export const metadata = { title: "Mes factures — SmartOne" };

export default async function InvoicesPage() {
  const user = await getAuthorizedUser(["RESIDENT"]);
  if (!user) redirect("/login?next=/app/invoices");
  return (
    <Suspense>
      <InvoicesClient />
    </Suspense>
  );
}
