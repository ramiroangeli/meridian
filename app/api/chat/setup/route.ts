import { chatToken, webAuthed, denied } from "@/lib/auth";
import { CHAT_PROMPT } from "@/lib/wake";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Lo que la persona copia para configurar la tarea de Claude. Solo con sesión iniciada: la dirección del conector lleva su clave.
export async function GET(req: Request) {
  if (!webAuthed(req)) return denied();
  const t = chatToken();
  if (!t) return Response.json({ error: "Falta MCP_TOKEN en Vercel." }, { status: 503 });
  return Response.json({ path: `/api/k/${t}/mcp`, prompt: CHAT_PROMPT }, { headers: { "cache-control": "no-store" } });
}
