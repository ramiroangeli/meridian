// Cálculos del aviso a Claude, sin base ni red.
export type WakeStatus = "sent" | "working" | "done" | "failed";
export type Wake = { status: WakeStatus; finished_at: Date | string | null };
export type WaitState = "off" | "paused" | "queued" | "sent" | "working" | "failed" | "idle";

// La URL y la clave salen de la tarea de Claude. Se exige el dominio de Anthropic para que la clave no viaje a otro lado.
const FIRE = /^https:\/\/api\.anthropic\.com\/v1\/claude_code\/routines\/trig_[A-Za-z0-9]+\/fire$/;
const LOCAL = /^http:\/\/127\.0\.0\.1:\d+\/[\w/]*$/;
export function wakeTarget(url: string | undefined, token: string | undefined, allowLocal: boolean): { cfg: "on" | "off" | "bad"; url: string; token: string } {
  const u = (url ?? "").trim(), t = (token ?? "").trim();
  if (!u && !t) return { cfg: "off", url: u, token: t };
  const ok = (FIRE.test(u) || (allowLocal && LOCAL.test(u))) && /^\S{8,}$/.test(t);
  return { cfg: ok ? "on" : "bad", url: u, token: t };
}

// Cuánto se espera sin novedades de Claude antes de darlo por caído.
export const STALE_MIN = { sent: 10, working: 15 };
// Pasado este tiempo sin aviso, el mensaje quedó guardado pero nadie lo está atendiendo.
const QUEUE_MS = 90_000;

// En qué está un mensaje de la persona que todavía no tiene respuesta.
export function waitState(at: Date | string, last: Wake | undefined, o: { cfg: string; paused: boolean; now: number }): WaitState {
  if (last?.status === "sent" || last?.status === "working") return last.status;
  if (o.paused) return "paused";
  if (o.cfg !== "on") return "off";
  const t = +new Date(at);
  if (last?.status === "failed" && last.finished_at && +new Date(last.finished_at) >= t) return "failed";
  return o.now - t < QUEUE_MS ? "queued" : "idle";
}

export function fireError(status: number): string {
  if (status === 401) return "La clave cargada en Vercel no coincide con la tarea de Claude. Generá una nueva y reemplazala.";
  if (status === 403) return "Claude no permite usar esta tarea con tu cuenta.";
  if (status === 404) return "La tarea de Claude ya no existe. Revisá CLAUDE_ROUTINE_URL en Vercel.";
  if (status === 429) return "Claude no acepta más avisos por ahora, por el límite por hora o por el de tu plan. Probá más tarde.";
  if (status === 400) return "Claude rechazó el aviso. Suele pasar si la tarea está en pausa.";
  return "Claude no está disponible en este momento. Probá de nuevo en unos minutos.";
}
