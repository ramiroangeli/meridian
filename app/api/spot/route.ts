import { currentUser } from "@/lib/db";
import { webAuthed, denied } from "@/lib/auth";
import { cancelSpot, stepSpot } from "@/lib/spot";
export const runtime = "nodejs";
export const maxDuration = 60;

// Botones de la compra aprobada: actualizar o cancelar lo que falta.
export async function POST(req: Request) {
  if (!webAuthed(req)) return denied();
  const { action } = await req.json().catch(() => ({}));
  const u = await currentUser();
  try {
    if (action === "cancel") return Response.json({ spot: await cancelSpot(u.id) });
    if (action === "step") return Response.json({ spot: await stepSpot(u.id) });
    return Response.json({ error: "Acción no válida" }, { status: 400 });
  } catch (e: any) { return Response.json({ error: e?.message || "No se pudo completar." }, { status: 400 }); }
}
