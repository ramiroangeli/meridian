import { currentUser } from "@/lib/db";
import { webAuthed, denied } from "@/lib/auth";
import { accountInput, balanceInput, parse, createAccount, recordBalance, toBase, balanceDate, accountFail } from "@/lib/accounts";
export const runtime = "nodejs";

// Alta de una cuenta desde el tablero, con o sin saldo inicial.
export async function POST(req: Request) {
  if (!webAuthed(req)) return denied();
  try {
    const b = await req.json().catch(() => ({}));
    const input = parse(accountInput, b.account ?? {}), bal = b.balance ? parse(balanceInput, b.balance) : null;
    const u = await currentUser();
    if (bal) { balanceDate(bal); await toBase(u.id, input.currency, bal); } // valida antes de crear, para no dejar una cuenta a medias
    const acc = await createAccount(u.id, "Vos", input);
    const saved = bal ? await recordBalance(u.id, "Vos", acc, bal) : null;
    return Response.json({ ok: true, id: acc.id, balance: saved });
  } catch (e) { return accountFail(e); }
}
