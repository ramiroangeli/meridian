import { createMcpHandler } from "mcp-handler";
import { registerTools, registerTaskTools, registerWatchTools, registerPlanTools, registerTradingTools, registerChatTools, onlyChatTools } from "@/lib/mcp-tools";
import { mcpScope } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Un pedido MCP normal tarda segundos; este tope evita conexiones colgadas de 5 minutos.
export const maxDuration = 60;

const all = (server: any) => { registerTools(server); registerTaskTools(server); registerWatchTools(server); registerPlanTools(server); registerTradingTools(server); };
const full = createMcpHandler(all);
// La tarea que contesta el chat entra por acá: solo existen las herramientas de CHAT_TOOLS, aunque se sumen otras al sistema.
const chat = createMcpHandler((server) => { all(onlyChatTools(server)); registerChatTools(server); });

async function guarded(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const scope = mcpScope((await ctx.params).token);
  if (!scope) return new Response("No autorizado", { status: 401 });
  return (scope === "chat" ? chat : full)(req);
}
export { guarded as GET, guarded as POST, guarded as DELETE };
