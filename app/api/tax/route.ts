import { currentUser } from "@/lib/db";
import { webAuthed, denied } from "@/lib/auth";
import { parse, accountFail, AccountError } from "@/lib/accounts";
import { addTax, billedInput, correctBilled, deleteTax, taxInput } from "@/lib/tax";
export const runtime = "nodejs";

// Lo que la persona separó para impuestos y sus correcciones a lo facturado.
export async function POST(req: Request) {
  if (!webAuthed(req)) return denied();
  try {
    const b = await req.json().catch(() => ({})), u = await currentUser();
    if (b.action === "add") await addTax(u.id, "Vos", parse(taxInput, b.entry));
    else if (b.action === "correct") await correctBilled(u.id, "Vos", parse(billedInput, b));
    else if (b.action === "delete") await deleteTax(u.id, b.id);
    else throw new AccountError("Acción desconocida.");
    return Response.json({ ok: true });
  } catch (e) { return accountFail(e); }
}
