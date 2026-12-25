// Cuentas de las compras puntuales. Sin red ni base, para poder probarlas solas.
export const SPOT = {
  assets: ["BTC", "ETH", "XRP", "HYPE"],
  maxAud: 5000, // por aprobación
  minAud: 20,
  maxDrift: 0.01, // hasta dónde se persigue el precio, desde el primero de cada orden
  repriceMs: 45_000,
  resendMs: 90_000, // la orden lleva un vencimiento de 30 s para entrar: pasado este tiempo, si Kraken no la tiene, no entró
  days: 10, // después de la última fecha, lo que falte se cancela
};
export type Meta = { ordermin: number; costmin: number; lotDecimals: number; pairDecimals: number };
export type Leg = { kind: "buy" | "fx"; asset: string; pair: string; quote: "AUD" | "USD"; aud: number; notBefore: string | null; after: number | null; ref: number | null; done: boolean; note: string };
export type Done = { vol: number; cost: number; fee: number };

const down = (x: number, d: number) => { const k = 10 ** d; return Math.floor(x * k + 1e-9) / k; };
const up = (x: number, d: number) => { const k = 10 ** d; return Math.ceil(x * k - 1e-9) / k; };

// Precio de la orden: el mejor de nuestro lado del libro, sin pasar el tope. Así espera en el libro y no cruza el spread.
export function limitPrice(kind: Leg["kind"], bid: number, ask: number, ref: number, d: number) {
  return kind === "buy" ? down(Math.min(bid, ref * (1 + SPOT.maxDrift)), d) : up(Math.max(ask, ref * (1 - SPOT.maxDrift)), d);
}

// Cuánto falta: en una compra el presupuesto incluye la comisión; en el cambio a USD, el volumen son los AUD a vender.
export function nextVolume(kind: Leg["kind"], budget: number, done: Done, price: number, fee: number, m: Meta): number {
  const left = kind === "buy" ? (budget - done.cost - done.fee) / (price * (1 + fee)) : budget - done.vol;
  const v = down(Math.max(0, left), m.lotDecimals);
  return v < m.ordermin || v * price < m.costmin ? 0 : v;
}

// Conviene mover la orden solo si el mercado se alejó y todavía hay margen hasta el tope.
export const shouldMove = (kind: Leg["kind"], mine: number, next: number, ageMs: number) => ageMs >= SPOT.repriceMs && (kind === "buy" ? next > mine : next < mine);

export type Item = { asset: string; amount_aud: number; not_before?: string };
export function checkItems(items: Item[], now: number): string | null {
  if (!items.length || items.length > 8) return "Van entre 1 y 8 compras.";
  for (const i of items) {
    if (!SPOT.assets.includes(i.asset)) return `${i.asset} no está entre las monedas que se compran así: ${SPOT.assets.join(", ")}.`;
    if (!(i.amount_aud >= SPOT.minAud)) return `El mínimo por compra es AUD ${SPOT.minAud}.`;
    if (i.not_before) { const t = Date.parse(i.not_before); if (!(t > now - 864e5 && t < now + 31 * 864e5)) return "La fecha tiene que caer dentro de los próximos 31 días."; }
  }
  if (items.reduce((t, i) => t + i.amount_aud, 0) > SPOT.maxAud + 1e-9) return `El máximo por aprobación es AUD ${SPOT.maxAud}.`;
  return null;
}
