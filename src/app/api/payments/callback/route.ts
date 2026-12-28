import { NextResponse } from "next/server";
import { fulfillPayment } from "@/lib/payment-fulfillment";

/**
 * GET /api/payments/callback?ref=<paymentId>
 * URL success_url / return_url transmise aux opérateurs (Wave, Orange Money).
 * L'opérateur redirige le résident ici ; on vérifie ensuite le paiement serveur → serveur
 * et on redirige vers l'écran métier avec le résultat.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const ref = url.searchParams.get("ref");
  if (!ref) {
    return NextResponse.redirect(new URL("/app/invoices?payment=FAILED", url.origin));
  }

  try {
    const outcome = await fulfillPayment(ref);
    if (outcome.redirect) {
      return NextResponse.redirect(new URL(outcome.redirect, url.origin));
    }
  } catch (err) {
    console.error("[payments] callback:", err);
    return NextResponse.redirect(new URL(`/app/invoices?payment=FAILED&ref=${encodeURIComponent(ref)}`, url.origin));
  }

  // Le paiement est encore en attente chez l'opérateur → retour factures avec statut PENDING
  return NextResponse.redirect(new URL(`/app/invoices?payment=PENDING&ref=${encodeURIComponent(ref)}`, url.origin));
}
