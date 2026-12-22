import { currentUser } from "@/lib/db";
import { webAuthed, denied } from "@/lib/auth";
import { accountFail } from "@/lib/accounts";
import { importMoneyLover } from "@/lib/moneylover";
export const runtime = "nodejs";
export const maxDuration = 60;
const MAX = 4_000_000;

// El cuerpo es el archivo tal como lo exporta Money Lover. Sin ?save=1 solo muestra qué haría.
export async function POST(req: Request) {
  if (!webAuthed(req)) return denied();
  try {
    const body = new Uint8Array(await req.arrayBuffer());
    if (!body.length || body.length > MAX) return Response.json({ error: "El archivo está vacío o supera 4 MB." }, { status: 400 });
    const u = await currentUser();
    if (u.demo) return Response.json({ error: "Primero empezá con tus datos, desde Sistema." }, { status: 409 });
    const save = new URL(req.url).searchParams.get("save") === "1";
    return Response.json({ ok: true, saved: save, wallets: await importMoneyLover(u.id, body, save) });
  } catch (e) { return accountFail(e); }
}
