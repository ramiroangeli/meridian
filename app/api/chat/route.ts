import { addMessage, chatView, hasSecret, MAX_BODY, NO_SECRETS } from "@/lib/chat";
import { q, currentUser, dbHint } from "@/lib/db";
import { webAuthed, denied } from "@/lib/auth";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!webAuthed(req)) return denied();
  try {
    return Response.json(await chatView((await currentUser()).id), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "No se pudieron leer las conversaciones.", ...dbHint(e) }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}

// El usuario le escribe a un agente. Queda guardado hasta que ese agente trabaje: acá no se llama a ningún modelo.
export async function POST(req: Request) {
  if (!webAuthed(req)) return denied();
  const b = await req.json().catch(() => ({}));
  const to = String(b.to || "").toUpperCase(), body = String(b.body || "").trim();
  if (!body) return Response.json({ error: "Escribí un mensaje." }, { status: 400 });
  if (body.length > MAX_BODY) return Response.json({ error: `El mensaje admite hasta ${MAX_BODY} caracteres.` }, { status: 400 });
  if (hasSecret(body)) return Response.json({ error: NO_SECRETS }, { status: 400 });
  const u = await currentUser();
  if (!(await q("select 1 from agents where user_id=$1 and code=$2", [u.id, to])).length) return Response.json({ error: "Elegí un agente válido." }, { status: 400 });
  return Response.json({ ok: true, id: await addMessage(u.id, { from: "user", to, body, source: "app" }) });
}
