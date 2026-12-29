import { randomBytes } from "crypto";

/**
 * Intégration paiements mobiles réelle — Wave Checkout API + Orange Money Web Payment.
 *
 * Wave   : https://docs.wave.com/checkout
 *          POST https://api.wave.com/v1/checkout/sessions  (Authorization: Bearer <WAVE_API_KEY>)
 *          GET  https://api.wave.com/v1/checkout/sessions/{id}  → payment_status: processing | cancelled | succeeded
 * Orange : https://developer.orange.com/apis/om-webpay
 *          POST https://api.orange.com/oauth/v3/token  (Basic <client_id:client_secret>)
 *          POST https://api.orange.com/orange-money-webpay/{country}/v1/webpayment
 *          POST https://api.orange.com/orange-money-webpay/{country}/v1/transactionstatus
 *
 * Les identifiants marchands sont lus depuis l'environnement. Sans identifiants,
 * createCheckout lève une erreur explicite (aucun paiement simulé).
 */

export type Moyen = "WAVE" | "OM" | "CASH";

export type CheckoutRequest = {
  montantXof: number;
  /** Référence interne unique (Payment.reference) envoyée à l'opérateur. */
  clientReference: string;
  /** URL de retour après paiement — le callback SmartOne vérifie ensuite le statut serveur → serveur. */
  successUrl: string;
  errorUrl: string;
  payerPhone?: string;
};

export type CheckoutResult = {
  provider: "WAVE_CHECKOUT" | "OM_WEBPAY";
  providerSessionId: string;
  checkoutUrl: string;
  payToken?: string;
};

export type VerificationResult = {
  paid: boolean;
  status: "PAID" | "PENDING" | "FAILED";
  raw?: unknown;
};

export const PAYMENT_MOYEN_LABELS: Record<string, string> = {
  WAVE: "Wave",
  OM: "Orange Money",
  CASH: "Espèces (guérite / syndic)",
};

/** Génère une référence interne unique pour tracer le paiement dans SmartOne. */
export function generatePaymentRef(moyen: Moyen) {
  const digits = randomBytes(6).toString("hex").toUpperCase();
  return `PAY-${moyen}-${digits}`;
}

// ─────────────────────────────────────────────────────────────
// Configuration marchande (variables d'environnement)
// ─────────────────────────────────────────────────────────────

export function isWaveConfigured(): boolean {
  return Boolean(process.env.WAVE_API_KEY);
}

export function isOmConfigured(): boolean {
  return Boolean(
    process.env.OM_CLIENT_ID &&
      process.env.OM_CLIENT_SECRET &&
      process.env.OM_MERCHANT_KEY
  );
}

export function isMobilePaymentConfigured(moyen: "WAVE" | "OM"): boolean {
  return moyen === "WAVE" ? isWaveConfigured() : isOmConfigured();
}

function omCountry(): string {
  // "sn_v1" = production Sénégal, "dev" = sandbox Orange. Configurable par env.
  return process.env.OM_WEBPAY_COUNTRY || "sn_v1";
}

function requireWaveKey(): string {
  const key = process.env.WAVE_API_KEY;
  if (!key) {
    throw new Error(
      "Wave n'est pas configuré : définissez WAVE_API_KEY (clé marchande Wave Business) dans l'environnement."
    );
  }
  return key;
}

function requireOmCredentials(): { clientId: string; clientSecret: string; merchantKey: string } {
  const clientId = process.env.OM_CLIENT_ID;
  const clientSecret = process.env.OM_CLIENT_SECRET;
  const merchantKey = process.env.OM_MERCHANT_KEY;
  if (!clientId || !clientSecret || !merchantKey) {
    throw new Error(
      "Orange Money n'est pas configuré : définissez OM_CLIENT_ID, OM_CLIENT_SECRET et OM_MERCHANT_KEY dans l'environnement."
    );
  }
  return { clientId, clientSecret, merchantKey };
}

// ─────────────────────────────────────────────────────────────
// Création d'une session de paiement opérateur
// ─────────────────────────────────────────────────────────────

/** Crée une session de paiement chez l'opérateur choisi et renvoie l'URL à ouvrir. */
export async function createCheckout(moyen: "WAVE" | "OM", req: CheckoutRequest): Promise<CheckoutResult> {
  const amount = Math.round(req.montantXof);
  if (!(amount > 0)) throw new Error("Montant de paiement invalide.");
  if (moyen === "WAVE") return createWaveCheckout(amount, req);
  return createOmWebPayment(amount, req);
}

async function createWaveCheckout(amount: number, req: CheckoutRequest): Promise<CheckoutResult> {
  const apiKey = requireWaveKey();
  const res = await fetch("https://api.wave.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: String(amount),
      currency: "XOF",
      success_url: req.successUrl,
      error_url: req.errorUrl,
      client_reference: req.clientReference,
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const payload: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const detail =
      payload && typeof payload === "object" && "message" in payload
        ? String((payload as { message?: unknown }).message)
        : `HTTP ${res.status}`;
    throw new Error(`Wave a refusé la création du paiement : ${detail}`);
  }
  const session = payload as { id?: string; wave_launch_url?: string };
  if (!session.id || !session.wave_launch_url) {
    throw new Error("Réponse Wave inattendue : session de paiement incomplète.");
  }
  return {
    provider: "WAVE_CHECKOUT",
    providerSessionId: session.id,
    checkoutUrl: session.wave_launch_url,
  };
}

async function omAccessToken(clientId: string, clientSecret: string): Promise<string> {
  const basic = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const res = await fetch("https://api.orange.com/oauth/v3/token", {
    method: "POST",
    headers: {
      Authorization: `Basic ${basic}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ grant_type: "client_credentials" }).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const payload: unknown = await res.json().catch(() => null);
  if (!res.ok || !payload || typeof payload !== "object" || !("access_token" in payload)) {
    const detail =
      payload && typeof payload === "object" && "error_description" in payload
        ? String((payload as { error_description?: unknown }).error_description)
        : `HTTP ${res.status}`;
    throw new Error(`Authentification Orange Money impossible : ${detail}`);
  }
  return String((payload as { access_token: string }).access_token);
}

async function createOmWebPayment(amount: number, req: CheckoutRequest): Promise<CheckoutResult> {
  const { clientId, clientSecret, merchantKey } = requireOmCredentials();
  const token = await omAccessToken(clientId, clientSecret);
  const country = omCountry();
  const orderId = req.clientReference; // order_id unique côté marchand
  const res = await fetch(`https://api.orange.com/orange-money-webpay/${country}/v1/webpayment`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      merchant_key: merchantKey,
      currency: "OUV",
      order_id: orderId,
      amount,
      return_url: req.successUrl,
      cancel_url: req.errorUrl,
      notif_url: req.successUrl,
      lang: "fr",
      reference: "SmartOne",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const payload: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const detail =
      payload && typeof payload === "object" && "message" in payload
        ? String((payload as { message?: unknown }).message)
        : `HTTP ${res.status}`;
    throw new Error(`Orange Money a refusé la création du paiement : ${detail}`);
  }
  const session = payload as { payment_url?: string; pay_token?: string; order_id?: string };
  if (!session.payment_url) {
    throw new Error("Réponse Orange Money inattendue : URL de paiement absente.");
  }
  return {
    provider: "OM_WEBPAY",
    providerSessionId: session.order_id ?? orderId,
    checkoutUrl: session.payment_url,
    payToken: session.pay_token,
  };
}

// ─────────────────────────────────────────────────────────────
// Vérification serveur → serveur du statut d'un paiement
// ─────────────────────────────────────────────────────────────

/** Interroge l'opérateur pour confirmer l'état réel d'un paiement. */
export async function verifyCheckout(
  moyen: "WAVE" | "OM",
  providerSessionId: string,
  payToken?: string | null
): Promise<VerificationResult> {
  if (moyen === "WAVE") return verifyWaveSession(providerSessionId);
  return verifyOmTransaction(providerSessionId, payToken);
}

async function verifyWaveSession(sessionId: string): Promise<VerificationResult> {
  const apiKey = requireWaveKey();
  const res = await fetch(`https://api.wave.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(20_000),
  });
  const payload: unknown = await res.json().catch(() => null);
  if (!res.ok || !payload || typeof payload !== "object") {
    throw new Error(`Vérification Wave impossible (HTTP ${res.status}).`);
  }
  const session = payload as { payment_status?: string };
  switch (session.payment_status) {
    case "succeeded":
      return { paid: true, status: "PAID", raw: payload };
    case "cancelled":
      return { paid: false, status: "FAILED", raw: payload };
    default:
      return { paid: false, status: "PENDING", raw: payload };
  }
}

async function verifyOmTransaction(orderId: string, payToken?: string | null): Promise<VerificationResult> {
  const { clientId, clientSecret, merchantKey } = requireOmCredentials();
  const token = await omAccessToken(clientId, clientSecret);
  const country = omCountry();
  const res = await fetch(`https://api.orange.com/orange-money-webpay/${country}/v1/transactionstatus`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      merchant_key: merchantKey,
      order_id: orderId,
      ...(payToken ? { pay_token: payToken } : {}),
    }),
    signal: AbortSignal.timeout(20_000),
  });
  const payload: unknown = await res.json().catch(() => null);
  if (!res.ok || !payload || typeof payload !== "object") {
    throw new Error(`Vérification Orange Money impossible (HTTP ${res.status}).`);
  }
  const body = payload as { status?: string };
  switch (body.status) {
    case "SUCCESS":
      return { paid: true, status: "PAID", raw: payload };
    case "FAILED":
    case "EXPIRED":
      return { paid: false, status: "FAILED", raw: payload };
    default:
      return { paid: false, status: "PENDING", raw: payload };
  }
}
