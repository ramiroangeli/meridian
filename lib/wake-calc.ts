// Cálculos del aviso a Claude, sin base ni red.
export type WakeStatus = "sent" | "working" | "done" | "failed";
export type Wake = { status: WakeStatus; finished_at: Date | string | null };
export type WaitState = "off" | "paused" | "queued" | "sent" | "working" | "failed" | "idle";

// Se busca el código de la tarea y la clave dentro de lo que se haya pegado: con comillas, con "Bearer", con saltos de línea
// o el ejemplo completo. La dirección se arma siempre acá, así la clave solo viaja a Anthropic.
const TASK = /trig_[A-Za-z0-9]+/, KEY = /sk-ant-oat\d+-[\w-]+/;
const LOCAL = /^http:\/\/127\.0\.0\.1:\d+\/[\w/]*$/;
export function wakeTarget(urlVar: string | undefined, tokenVar: string | undefined, allowLocal: boolean): { cfg: "on" | "off" | "bad"; url: string; token: string; problems: string[] } {
  const u = (urlVar ?? "").replace(/\s+/g, ""), t = (tokenVar ?? "").replace(/\s+/g, "");
  if (!u && !t) return { cfg: "off", url: "", token: "", problems: [] };
  if (allowLocal && LOCAL.test(u) && t) return { cfg: "on", url: u, token: t, problems: [] };
  // Si se cargaron cruzadas, cada dato se encuentra igual en la otra.
  const task = TASK.exec(u)?.[0] ?? TASK.exec(t)?.[0], key = KEY.exec(t)?.[0] ?? KEY.exec(u)?.[0];
  // Se nombra la variable y el motivo, nunca su contenido.
  const problems: string[] = [];
  if (!task) problems.push(u ? "CLAUDE_ROUTINE_URL no contiene la dirección de la tarea: tiene que incluir un código que empieza con trig_." : "Falta CLAUDE_ROUTINE_URL.");
  if (!key) problems.push(t ? "CLAUDE_ROUTINE_TOKEN no contiene la clave de la tarea: empieza con sk-ant-oat." : "Falta CLAUDE_ROUTINE_TOKEN.");
  if (!task || !key) return { cfg: "bad", url: "", token: "", problems };
  return { cfg: "on", url: `https://api.anthropic.com/v1/claude_code/routines/${task}/fire`, token: key, problems };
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
