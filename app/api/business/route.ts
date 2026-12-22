import { currentUser } from "@/lib/db";
import { webAuthed, denied } from "@/lib/auth";
import { parse, accountFail, AccountError } from "@/lib/accounts";
import { businessInput, recordBusiness } from "@/lib/business";
export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!webAuthed(req)) return denied();
  try {
    const b = await req.json().catch(() => ({})), u = await currentUser();
    if (u.demo) throw new AccountError("Primero empezá con tus datos, desde Sistema.", 409);
    await recordBusiness(u.id, "Vos", parse(businessInput, b));
    return Response.json({ ok: true });
  } catch (e) { return accountFail(e); }
}
