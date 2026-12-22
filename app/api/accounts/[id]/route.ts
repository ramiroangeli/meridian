import { currentUser } from "@/lib/db";
import { webAuthed, denied } from "@/lib/auth";
import { balanceInput, parse, manualAccount, recordBalance, deleteAccount, accountFail } from "@/lib/accounts";
export const runtime = "nodejs";
type Ctx = { params: Promise<{ id: string }> };

// Registra un saldo nuevo de una cuenta cargada a mano.
export async function POST(req: Request, ctx: Ctx) {
  if (!webAuthed(req)) return denied();
  try {
    const bal = parse(balanceInput, await req.json().catch(() => ({})));
    const u = await currentUser(), acc = await manualAccount(u.id, (await ctx.params).id);
    return Response.json({ ok: true, balance: await recordBalance(u.id, "Vos", acc, bal) });
  } catch (e) { return accountFail(e); }
}

export async function DELETE(req: Request, ctx: Ctx) {
  if (!webAuthed(req)) return denied();
  try {
    const u = await currentUser();
    await deleteAccount(u.id, "Vos", (await ctx.params).id);
    return Response.json({ ok: true });
  } catch (e) { return accountFail(e); }
}
