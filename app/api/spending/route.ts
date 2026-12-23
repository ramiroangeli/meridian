import { spendingMoves } from "@/lib/spending";
import { currentUser, dbHint } from "@/lib/db";
import { webAuthed, denied } from "@/lib/auth";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function GET(req: Request) {
  if (!webAuthed(req)) return denied();
  try {
    return Response.json(await spendingMoves((await currentUser()).id), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "No se pudieron leer los gastos.", ...dbHint(e) }, { status: 503, headers: { "cache-control": "no-store" } });
  }
}
