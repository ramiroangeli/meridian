import { q } from "./db";

// Precios de cierre de ETF y acciones, de Alpha Vantage. Es opcional: sin clave, vale el monto cargado a mano.
// El plan gratuito permite 25 consultas por día, así que cada símbolo se lee pocas veces.
const base = () => process.env.ALPHAVANTAGE_API_BASE || "https://www.alphavantage.co";
export const marketConfigured = () => !!process.env.ALPHAVANTAGE_API_KEY;
const MAX_SYMBOLS = 20, PAUSE_MS = Number(process.env.ALPHAVANTAGE_PAUSE_MS || 1300);

export async function fetchCloses(symbol: string): Promise<{ d: string; p: number }[]> {
  let j: any;
  try {
    const url = `${base()}/query?${new URLSearchParams({ function: "TIME_SERIES_DAILY", symbol, outputsize: "compact", apikey: process.env.ALPHAVANTAGE_API_KEY! })}`;
    j = await (await fetch(url, { signal: AbortSignal.timeout(8_000) })).json();
  } catch { throw new Error("no respondió"); } // sin detalle: la URL lleva la clave
  const s = j?.["Time Series (Daily)"];
  if (!s) throw new Error(j?.["Error Message"] ? "símbolo desconocido" : "límite de consultas o clave inválida");
  return Object.entries<any>(s).map(([d, v]) => ({ d, p: Number(v["4. close"]) })).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.d) && x.p > 0);
}

export async function symbolsOf(uid: string): Promise<string[]> {
  const r = await q("select distinct p->>'symbol' as s from accounts a, jsonb_array_elements(a.positions) p where a.user_id=$1 and p->>'symbol' is not null order by 1", [uid]);
  return r.map((x) => x.s as string);
}

// Guarda los cierres de cada símbolo. Devuelve null si no tocaba leer.
export async function refreshCloses(uid: string): Promise<{ ok: boolean; message: string } | null> {
  if (!marketConfigured()) return null;
  const symbols = (await symbolsOf(uid)).slice(0, MAX_SYMBOLS);
  if (!symbols.length) return null;
  const hours = Math.max(8, symbols.length + 1);
  // La marca se toma antes de leer, para no gastar consultas dos veces.
  const got = await q(`insert into source_status (user_id, source, ok, message, synced_at) values ($1,'market',true,'Leyendo precios de cierre',now())
    on conflict (user_id, source) do update set synced_at=now() where source_status.synced_at < now() - make_interval(hours => $2::int) returning 1`, [uid, hours]);
  if (!got.length) return null;
  const bad: string[] = [], until = Date.now() + 30_000; // la función tiene un minuto en total
  for (let i = 0; i < symbols.length; i++) {
    if (Date.now() > until) { bad.push(`${symbols[i]}: sin tiempo`); continue; }
    if (i) await new Promise((r) => setTimeout(r, PAUSE_MS)); // el plan gratuito pide espaciar las consultas
    try {
      const rows = await fetchCloses(symbols[i]);
      await q(`insert into security_closes (symbol, day, price) select $1, (e->>'d')::date, (e->>'p')::numeric from jsonb_array_elements($2::jsonb) e
               on conflict (symbol, day) do update set price=excluded.price`, [symbols[i], JSON.stringify(rows)]);
    } catch (e: any) { bad.push(`${symbols[i]}: ${e?.message || "error"}`); }
  }
  const ok = !bad.length, message = ok ? `${symbols.length} precios de cierre leídos` : `Sin precio nuevo de ${bad.join(", ")}`;
  await q("update source_status set ok=$2, message=$3 where user_id=$1 and source='market'", [uid, ok, message]);
  return { ok, message };
}
