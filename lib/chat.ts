import { q } from "./db";
import { waitState, type WaitState } from "./wake-calc";

/*
 Chat de Agentes. Junta en una sola línea de tiempo lo que ya se guarda (tareas, cierres de turno, propuestas)
 con los mensajes de agent_messages. No inventa nada: cada elemento es una fila de la base.
*/
export type ChatItem = {
  id: string; at: string; from: string; to: string;
  k: "msg" | "task" | "reply" | "run" | "prop";
  text: string; title?: string; st?: string; src?: string; pending?: boolean; wait?: WaitState; answered?: boolean;
};

export const MAX_BODY = 2000;
export const MSG_LIMIT_DAY = 60;
const LIMITS = { msgs: 600, tasks: 300, runs: 200, props: 200 };

// Números de cuenta, tarjeta o IBAN: no se guardan en los mensajes. Fechas y montos sí pasan.
const SECRET = [/(?<![\w-])\d{8,}(?![\w-])/, /(?<!\d)(?:\d{4}[ -]){3}\d{1,7}(?!\d)/, /\b\d{3}-\d{3}\s+\d{5,}\b/, /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,}/];
export const hasSecret = (s: string) => SECRET.some((r) => r.test(s));
export const NO_SECRETS = "No incluyas números de cuenta ni de tarjeta en los mensajes.";

export async function addMessage(uid: string, m: { from: string; to: string; body: string; source: "app" | "claude" | "agente"; read?: boolean; offsetMs?: number }) {
  const r = await q(
    `insert into agent_messages (user_id,from_code,to_code,body,source,read_at,created_at)
     values ($1,$2,$3,$4,$5, case when $6::boolean then now() end, now() + make_interval(secs => $7::float8 / 1000)) returning id`,
    [uid, m.from, m.to, m.body, m.source, !!m.read, m.offsetMs ?? 0]);
  return r[0].id as string;
}

// Al contestarle a la persona, los mensajes que el agente ya leyó dejan de estar sin responder.
// Uno que entró mientras escribía sigue pendiente.
export async function markAnswered(uid: string, agent: string) {
  await q("update agent_messages set read_at=now() where user_id=$1 and from_code='user' and to_code=$2 and read_at is null and seen_at is not null", [uid, agent]);
}

// Lo que un agente tiene que leer al empezar: lo que la persona le escribió y espera respuesta, y lo nuevo de sus colegas.
export async function userMessages(uid: string, agent: string) {
  const rows = await q(
    `with l as (select id from agent_messages where user_id=$1 and to_code=$2 and from_code='user' and read_at is null order by created_at limit 20)
     update agent_messages m set seen_at=coalesce(m.seen_at, now()) from l where m.id=l.id returning m.body as mensaje, m.created_at as enviado`, [uid, agent]);
  return rows.sort((a, b) => +new Date(a.enviado) - +new Date(b.enviado));
}
export async function inboxMessages(uid: string, agent: string) {
  const user = await userMessages(uid, agent);
  const team = await q(
    `with nuevos as (select id from agent_messages where user_id=$1 and to_code=$2 and from_code<>'user' and read_at is null order by created_at limit 20)
     update agent_messages m set read_at=now() from nuevos where m.id=nuevos.id returning m.from_code as de, m.body as mensaje, m.created_at as enviado`, [uid, agent]);
  team.sort((a, b) => +new Date(a.enviado) - +new Date(b.enviado));
  return { user, team };
}

export async function unanswered(uid: string) {
  return q("select to_code as agente, count(*)::int as mensajes from agent_messages where user_id=$1 and from_code='user' and read_at is null group by 1 order by 1", [uid]);
}

export async function chatView(uid: string, wake: { cfg: string; problems: string[]; last?: { status: "sent" | "working" | "done" | "failed"; note: string; session_url: string | null; finished_at: Date | null } }, paused: boolean) {
  const [msgs, tasks, runs, props] = await Promise.all([
    q("select id, from_code, to_code, body, source, read_at, created_at from agent_messages where user_id=$1 order by created_at desc limit $2", [uid, LIMITS.msgs]),
    q("select id, from_code, to_code, title, detail, status, result, created_at, updated_at from agent_tasks where user_id=$1 order by created_at desc limit $2", [uid, LIMITS.tasks]),
    q("select r.id, a.code, r.status, r.task, r.result, r.finished_at from agent_runs r join agents a on a.id=r.agent_id where r.user_id=$1 and r.finished_at is not null and r.result<>'' order by r.finished_at desc limit $2", [uid, LIMITS.runs]),
    q("select id, agent_code, title, evidence, next_step, status, created_at from proposals where user_id=$1 order by created_at desc limit $2", [uid, LIMITS.props]),
  ]);
  const iso = (d: unknown) => new Date(d as string).toISOString();
  const items: ChatItem[] = [];
  const now = Date.now();
  for (const m of msgs) {
    const mine = m.from_code === "user" && m.source === "app", pending = mine && !m.read_at;
    items.push({ id: m.id, at: iso(m.created_at), from: m.from_code, to: m.to_code, k: "msg", text: m.body, src: m.source, pending,
      ...(pending ? { wait: waitState(m.created_at, wake.last, { cfg: wake.cfg, paused, now }) } : mine ? { answered: true } : {}) });
  }
  for (const t of tasks) {
    const byUser = t.status === "cancelled" && t.result === "Cancelada por el usuario";
    items.push({ id: t.id, at: iso(t.created_at), from: t.from_code, to: t.to_code, k: "task", title: t.title, text: t.detail, st: byUser ? "cancelled_user" : t.status });
    // Lo que contestó quien recibió la tarea, en el momento en que la cerró o la trabó.
    if ((t.status === "done" || t.status === "blocked") && t.result)
      items.push({ id: t.id + ":r", at: iso(t.updated_at), from: t.to_code, to: t.from_code, k: "reply", title: t.title, text: t.result, st: t.status });
  }
  // El cierre de turno de cada agente lo revisa Alma; el de Alma es para la persona.
  for (const r of runs) items.push({ id: r.id, at: iso(r.finished_at), from: r.code, to: r.code === "A" ? "user" : "A", k: "run", title: r.task, text: r.result, st: r.status });
  for (const p of props) items.push({ id: p.id, at: iso(p.created_at), from: p.agent_code, to: "user", k: "prop", title: p.title, text: p.evidence + (p.next_step ? "\nPróximo paso: " + p.next_step : ""), st: p.status });
  items.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const partial = msgs.length === LIMITS.msgs || tasks.length === LIMITS.tasks || runs.length === LIMITS.runs || props.length === LIMITS.props;
  return { items, partial, wake: { cfg: wake.cfg, problems: wake.problems, note: wake.last?.note ?? "", url: wake.last?.session_url || null } };
}
