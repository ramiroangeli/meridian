import { currentUser } from "@/lib/db";
import { webAuthed, denied } from "@/lib/auth";
import { wake } from "@/lib/wake";
export const runtime = "nodejs";
export const maxDuration = 60;

// "Reintentar" en el chat: avisa a Claude sin esperar.
export async function POST(req: Request) {
  if (!webAuthed(req)) return denied();
  const error = await wake((await currentUser()).id);
  return error ? Response.json({ error }, { status: 409 }) : Response.json({ ok: true });
}
