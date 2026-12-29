/**
 * Client LLM réel, compatible avec tout endpoint OpenAI (Z.ai GLM, OpenAI, Ollama local,
 * Groq…) configuré par variables d'environnement :
 *   LLM_API_URL  — défaut https://api.z.ai/api/paas/v4/chat/completions
 *   LLM_API_KEY  — clé API du fournisseur
 *   LLM_MODEL    — défaut glm-4-flash
 * Sans LLM_API_KEY, l'assistant reste fonctionnel sur les intentions branchées en base
 * (réservations, factures, pharmacies de garde, artisans, résumé du matin…) et répond
 * explicitement que l'IA libre n'est pas configurée sur ce serveur (aucune réponse simulée).
 */

export type LlmMessage = { role: "system" | "user" | "assistant"; content: string };

export function isLlmConfigured(): boolean {
  return Boolean(process.env.LLM_API_KEY);
}

export function llmModel(): string {
  return process.env.LLM_MODEL || "glm-4-flash";
}

function llmApiUrl(): string {
  return process.env.LLM_API_URL || "https://api.z.ai/api/paas/v4/chat/completions";
}

export async function llmChat(
  messages: LlmMessage[],
  opts?: { temperature?: number; maxTokens?: number }
): Promise<{ ok: true; content: string } | { ok: false; error: string }> {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) return { ok: false, error: "LLM non configuré (LLM_API_KEY)." };

  try {
    const res = await fetch(llmApiUrl(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: llmModel(),
        messages,
        temperature: opts?.temperature ?? 0.4,
        max_tokens: opts?.maxTokens ?? 700,
        stream: false,
      }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, error: `LLM HTTP ${res.status} : ${text.slice(0, 200)}` };
    }
    const data = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    if (!content) return { ok: false, error: "Réponse LLM vide." };
    return { ok: true, content };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Erreur LLM inconnue" };
  }
}
