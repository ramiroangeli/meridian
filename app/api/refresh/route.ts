import { refreshPrices } from "@/lib/watch";
import { webAuthed, denied } from "@/lib/auth";
export const runtime = "nodejs";
export const maxDuration = 60;

// Lo llama el tablero al abrirse. El servidor decide si hace falta: como máximo una lectura cada 30 minutos.
export async function POST(req: Request) {
  if (!webAuthed(req)) return denied();
  try {
    return Response.json(await refreshPrices());
  } catch (e) {
    console.error(e);
    return Response.json({ refreshed: false, error: "No se pudo actualizar." }, { status: 503 });
  }
}
