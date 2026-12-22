import { currentUser } from "@/lib/db";
import { webAuthed, denied } from "@/lib/auth";
import { parse, accountFail, AccountError } from "@/lib/accounts";
import { planInput, positionsInput, roleInput, savingInput, savePlan, discardDraft, setRole, setPositions, setSaving } from "@/lib/plan";
export const runtime = "nodejs";

// Todo lo que el usuario edita en la pantalla Plan.
export async function POST(req: Request) {
  if (!webAuthed(req)) return denied();
  try {
    const b = await req.json().catch(() => ({})), u = await currentUser();
    if (b.action === "save") await savePlan(u.id, parse(planInput, b.plan));
    else if (b.action === "discard") await discardDraft(u.id);
    else if (b.action === "role") await setRole(u.id, "Vos", b.id, parse(roleInput, b.role));
    else if (b.action === "positions") await setPositions(u.id, "Vos", b.id, parse(positionsInput, b.rows));
    else if (b.action === "saving") await setSaving(u.id, parse(savingInput, b));
    else throw new AccountError("Acción desconocida.");
    return Response.json({ ok: true });
  } catch (e) { return accountFail(e); }
}
