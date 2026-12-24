import { createHash } from "node:crypto";
import { passwordOk, sessionValue } from "@/lib/auth";
import { q } from "@/lib/db";
export const runtime = "nodejs";

// Por dirección, en 15 minutos; y entre todas, en una hora, por si prueban desde muchas a la vez.
const PER_SOURCE = 8, TOTAL = 300;

export async function POST(req: Request) {
  const { password } = await req.json().catch(() => ({ password: "" }));
  const source = createHash("sha256").update(req.headers.get("x-real-ip") || "local").digest("hex").slice(0, 32);
  // Se anota antes de comprobar, así muchos pedidos simultáneos no esquivan el límite.
  const [{ id }] = await q("insert into login_fails (source) values ($1) returning id", [source]);
  const [n] = await q(`select count(*) filter (where source = $1 and created_at > now() - interval '15 minutes')::int as mine, count(*)::int as total
    from login_fails where created_at > now() - interval '1 hour'`, [source]);
  if (n.mine > PER_SOURCE || n.total > TOTAL) {
    // Un pedido ya frenado no se cuenta: insistir no alarga la espera.
    await q("delete from login_fails where id = $1", [id]);
    return Response.json({ error: "Demasiados intentos. Probá de nuevo en un rato." }, { status: 429 });
  }
  if (typeof password !== "string" || !passwordOk(password)) return Response.json({ error: "Contraseña incorrecta" }, { status: 401 });
  await q("delete from login_fails where source = $1 or created_at < now() - interval '1 day'", [source]);
  const res = Response.json({ ok: true });
  res.headers.set("set-cookie", `mer_s=${sessionValue()}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000`);
  return res;
}
