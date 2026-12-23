import { createHash } from "node:crypto";

// Lee la exportación de Money Lover (CSV). Código puro, sin base de datos: se prueba en scripts/moneylover-test.mjs.
export type Kind = "income" | "expense" | "transfer";
export type Move = { external_id: string; posted_on: string; amount: number; currency: string; description: string; category: string; kind: Kind; essential: boolean; reason: string };
export class ParseError extends Error {}

const ESSENTIAL = /^(alquiler|supermercado|verduler[ií]a|gasolina|transporte|peaje|farmacia|m[eé]dico|multas|seguro|mantenimiento|servicios del hogar|factura (de|del) )/i;
const LONG_NUMBER = /\d(?:[\s.-]?\d){7,}/g;
// En AUD: para otra moneda se compara el monto convertido.
const VEHICLE_MIN = 400, PURCHASE_MIN = 1000;

function decode(b: Uint8Array): string {
  const enc = b[0] === 0xff && b[1] === 0xfe ? "utf-16le" : b[0] === 0xfe && b[1] === 0xff ? "utf-16be" : "utf-8";
  return new TextDecoder(enc).decode(b).replace(/^\uFEFF/, "");
}

// Separa filas respetando comillas, con el separador que use el encabezado.
function rows(text: string): string[][] {
  const head = text.slice(0, text.search(/\r?\n|$/)), sep = ["\t", ";", ","].sort((a, b) => head.split(b).length - head.split(a).length)[0];
  const out: string[][] = []; let row: string[] = [], f = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') f += c; else if (text[i + 1] === '"') { f += '"'; i++; } else quoted = false; }
    else if (c === '"' && f === "") quoted = true;
    else if (c === sep) { row.push(f); f = ""; }
    else if (c === "\n") { row.push(f.replace(/\r$/, "")); out.push(row); row = []; f = ""; }
    else f += c;
  }
  if (f || row.length) { row.push(f); out.push(row); }
  return out.filter((r) => r.some((x) => x.trim()));
}

// Lo que no es ingreso ni gasto del mes va como traspaso: mover dinero propio y comprar o vender un vehículo.
export function classify(category: string, note: string, amount: number, aud = amount): { kind: Kind; reason: string } {
  if (/\btransferencia\b|\btraspaso\b/i.test(category + " " + note)) return { kind: "transfer", reason: "Traspaso propio" };
  if (aud <= -PURCHASE_MIN && /^transporte$/i.test(category)) return { kind: "transfer", reason: "Compra de vehículo" };
  if (aud >= VEHICLE_MIN && /^venta\b/i.test(note)) return { kind: "transfer", reason: "Venta de un bien" };
  if (amount > 0 && /tax free|reembolso|devoluci[oó]n/i.test(note)) return { kind: "expense", reason: "Descuenta un gasto" };
  return { kind: amount > 0 ? "income" : "expense", reason: "" };
}

// A qué país fue un traspaso, según la nota, y en qué moneda se gasta allá. El traspaso no es gasto: el gasto es el detalle en esa moneda.
export const DESTINATIONS = [
  { to: "Argentina", cur: "ARS", re: /\b(arg|argentina)\b/i },
  { to: "Paraguay", cur: "PYG", re: /\b(py|paraguay)\b/i },
];
export const destination = (note: string) => DESTINATIONS.find((d) => d.re.test(note))?.to ?? null;

// rates: cuántos AUD vale una unidad de cada moneda.
export function parseMoneyLover(bytes: Uint8Array, rates: Record<string, number> = {}): { wallets: Record<string, Move[]>; total: number } {
  const all = rows(decode(bytes)), head = (all.shift() || []).map((h) => h.trim().toLowerCase());
  const col = (...n: string[]) => head.findIndex((h) => n.includes(h));
  const c = { date: col("fecha", "date"), cat: col("categoria", "categoría", "category"), amt: col("cantidad", "amount"), cur: col("moneda", "currency"), note: col("nota", "note"), wal: col("cuenta", "cartera", "wallet", "account") };
  if (c.date < 0 || c.cat < 0 || c.amt < 0 || c.cur < 0 || c.wal < 0) throw new ParseError("No parece una exportación de Money Lover: faltan columnas.");
  const wallets: Record<string, Move[]> = {}, seen = new Map<string, number>();
  all.forEach((r, i) => {
    const bad = (what: string) => new ParseError(`Fila ${i + 2}: ${what}.`);
    const d = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(r[c.date]?.trim() || ""), raw = (r[c.amt] || "").trim(), cur = (r[c.cur] || "").trim().toUpperCase();
    if (!d || +d[2] < 1 || +d[2] > 12 || +d[1] < 1 || +d[1] > 31) throw bad("la fecha no tiene el formato DD/MM/AAAA");
    if (!/^[-+]?(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(raw)) throw bad("no se entiende el monto");
    if (!/^[A-Z]{3}$/.test(cur)) throw bad("falta la moneda");
    const amount = Number(raw.replace(/,/g, "")), wallet = (r[c.wal] || "").trim().slice(0, 40) || "General";
    if (!amount) return;
    const category = (r[c.cat] || "").trim().slice(0, 60), note = c.note < 0 ? "" : (r[c.note] || "").trim();
    const posted_on = `${d[3]}-${d[2]}-${d[1]}`;
    // El Id del archivo es la posición y cambia en cada exportación, así que la identidad sale del contenido.
    const key = [wallet, posted_on, category, amount, cur, note].join("|"), n = (seen.get(key) || 0) + 1; seen.set(key, n);
    const { kind, reason } = classify(category, note, amount, amount * (rates[cur] ?? 1));
    (wallets[wallet] ||= []).push({
      external_id: "ml-" + createHash("sha256").update(key + "|" + n).digest("hex").slice(0, 24), posted_on, amount, currency: cur,
      description: note.replace(LONG_NUMBER, "•••").slice(0, 200), category, kind, reason, essential: kind === "expense" && ESSENTIAL.test(category),
    });
  });
  const total = Object.values(wallets).reduce((t, w) => t + w.length, 0);
  if (!total) throw new ParseError("El archivo no tiene movimientos.");
  return { wallets, total };
}
