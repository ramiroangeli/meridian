import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const onVercel = !!process.env.VERCEL;
const same = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };

// El código es público: si falta SESSION_SECRET se usa otro valor secreto del servidor, nunca uno escrito acá.
const signing = () => process.env.SESSION_SECRET || process.env.MCP_TOKEN || process.env.DATABASE_URL || process.env.POSTGRES_URL || "local";

export function sessionValue(): string | null {
  const pw = process.env.APP_PASSWORD;
  if (!pw) return null;
  return createHash("sha256").update(pw + "|" + signing()).digest("hex");
}

// Tablero: cookie de sesión. En local sin APP_PASSWORD queda abierto; desplegado, cerrado.
export function webAuthed(req: Request): boolean {
  const want = sessionValue();
  if (!want) return !onVercel;
  const m = /(?:^|;\s*)mer_s=([a-f0-9]+)/.exec(req.headers.get("cookie") || "");
  return !!m && same(m[1], want);
}

export function passwordOk(pw: string): boolean {
  const real = process.env.APP_PASSWORD;
  return !!real && same(pw, real);
}

// Conector MCP: token largo en la URL, porque los conectores personalizados no envían cabeceras propias.
const mcpToken = () => { const t = process.env.MCP_TOKEN || (onVercel ? "" : "dev-token"); return t.length >= 9 ? t : null; };

// Clave del conector del chat. Sale de MCP_TOKEN, pero no permite reconstruirlo: quien la tenga solo llega a CHAT_TOOLS.
export function chatToken(): string | null {
  const real = mcpToken();
  return real && createHmac("sha256", real).update("conector-del-chat").digest("hex");
}

export function mcpScope(token: string): "full" | "chat" | null {
  const real = mcpToken(), chat = chatToken();
  if (!real || !chat) return null;
  return same(token, real) ? "full" : same(token, chat) ? "chat" : null;
}

export const denied = () => Response.json({ error: "No autorizado" }, { status: 401 });
