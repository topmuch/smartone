import { db } from "@/lib/db";
import { jsonError, jsonOk, requireApiUser } from "@/lib/api";
import { handleAssistantMessage } from "@/lib/assistant";
import { isLlmConfigured, llmModel } from "@/lib/llm";
import { requireResidentModule } from "@/core/modules";

/** GET /api/app/assistant — historique de conversation + capacités disponibles. */
export async function GET() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "assistant");
  if (moduleError) return moduleError;

  const messages = await db.assistantMessage.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
    take: 40,
  });

  return jsonOk({
    llmConfigured: isLlmConfigured(),
    model: isLlmConfigured() ? llmModel() : null,
    messages: messages.reverse().map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      action: m.action,
      createdAt: m.createdAt.toISOString(),
    })),
  });
}

/** POST /api/app/assistant — envoyer un message (texte ou transcription vocale FR/Wolof). */
export async function POST(request: Request) {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "assistant");
  if (moduleError) return moduleError;

  let body: { message?: string };
  try {
    body = await request.json();
  } catch {
    return jsonError("Requête invalide.");
  }
  const message = body.message?.trim();
  if (!message || message.length > 2000) return jsonError("Message vide ou trop long.");

  await db.assistantMessage.create({
    data: { userId: user.id, role: "USER", content: message },
  });

  const reply = await handleAssistantMessage(user.id, message);

  await db.assistantMessage.create({
    data: { userId: user.id, role: "ASSISTANT", content: reply.reply, action: reply.action ?? null },
  });

  return jsonOk({ reply: reply.reply, action: reply.action ?? null });
}

/** DELETE /api/app/assistant — effacer la conversation. */
export async function DELETE() {
  const { user, error } = await requireApiUser(["RESIDENT"]);
  if (error) return error;
  const moduleError = await requireResidentModule(user.id, "assistant");
  if (moduleError) return moduleError;
  await db.assistantMessage.deleteMany({ where: { userId: user.id } });
  return jsonOk({ ok: true });
}
