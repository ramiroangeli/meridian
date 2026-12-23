import { after } from "next/server";
import { addMessage, chatView, hasSecret, MAX_BODY, NO_SECRETS } from "@/lib/chat";
import { q, currentUser, dbHint } from "@/lib/db";
import { lastWake, wake, wakeSoon } from "@/lib/wake";
import { webAuthed, denied } from "@/lib/auth";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Después de responder, la función sigue viva unos segundos para juntar mensajes y avisar a Claude.
export const maxDuration = 60;

export async function GET(req: Request) {
  if (!webAuthed(req)) return denied();
  try {
    const u = await currentUser();
    const view = await chatView(u.id, await lastWake(u.id), u.paused);
    // Un mensaje que quedó sin avisar (faltaba configurar, estaba en pausa) sale solo, una vez. Si falla, sigue "Reintentar".
    if (view.items.some((m) => m.wait === "idle")) after(() => wake(u.id).catch((e) => console.error("Aviso a Claude", e?.message)));
    return Response.json(view, { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "No se pudieron leer las conversaciones.", ...dbHint(e) }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}

// El usuario le escribe a un agente. Queda guardado y se avisa a su Claude, que contesta por el conector.
// Solo se avisa desde acá y con sesión iniciada: el conector no puede.
export async function POST(req: Request) {
  if (!webAuthed(req)) return denied();
  const b = await req.json().catch(() => ({}));
  const to = String(b.to || "").toUpperCase(), body = String(b.body || "").trim();
  if (!body) return Response.json({ error: "Escribí un mensaje." }, { status: 400 });
  if (body.length > MAX_BODY) return Response.json({ error: `El mensaje admite hasta ${MAX_BODY} caracteres.` }, { status: 400 });
  if (hasSecret(body)) return Response.json({ error: NO_SECRETS }, { status: 400 });
  const u = await currentUser();
  if (!(await q("select 1 from agents where user_id=$1 and code=$2", [u.id, to])).length) return Response.json({ error: "Elegí un agente válido." }, { status: 400 });
  const id = await addMessage(u.id, { from: "user", to, body, source: "app" });
  if (!u.paused) after(() => wakeSoon(u.id, id).catch((e) => console.error("Aviso a Claude", e?.message)));
  return Response.json({ ok: true, id });
}
