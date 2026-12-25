import { runWatch } from "@/lib/watch";
import { currentUser } from "@/lib/db";
import { stepSpot } from "@/lib/spot";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Lo llama el cron de Vercel una vez por día con Authorization: Bearer CRON_SECRET.
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("No autorizado", { status: 401 });
  // Respaldo diario de una compra ya aprobada: si falla, no frena la vigilancia.
  try { await stepSpot((await currentUser()).id); } catch (e: any) { console.error("Compra aprobada", e?.message); }
  return Response.json(await runWatch("cron"));
}
