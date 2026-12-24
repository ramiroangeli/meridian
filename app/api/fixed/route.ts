import { currentUser } from "@/lib/db";
import { webAuthed, denied } from "@/lib/auth";
import { parse, accountFail, AccountError } from "@/lib/accounts";
import { addFixed, fixedInput, hideFixed } from "@/lib/fixed";
export const runtime = "nodejs";

// Gastos fijos cargados a mano y detectados que la persona descartó.
export async function POST(req: Request) {
  if (!webAuthed(req)) return denied();
  try {
    const b = await req.json().catch(() => ({})), u = await currentUser();
    if (b.action === "add") await addFixed(u.id, parse(fixedInput, b.item));
    else if (b.action === "hide" || b.action === "show") await hideFixed(u.id, b.key, b.action === "hide");
    else throw new AccountError("Acción desconocida.");
    return Response.json({ ok: true });
  } catch (e) { return accountFail(e); }
}
