// Pasaporte de Boda — Nati & Leo — Podio en vivo: estado puro.
// Sin DOM ni red: recibe los datos ya cargados y devuelve (a) el ranking con
// EXACTAMENTE la misma regla que ya existía y (b) una "vista" derivada que
// dice en qué momento de la experiencia está el podio. Todo el comportamiento
// visual (podio-stage.js) sale de acá; este archivo no decide cómo se ve nada.

import { sequenceStatus } from "./podio-sequence.js";

export const TOP_N = 3;

// Los retos 1 (confirmar asistencia) y 2 (elegir menú) NO puntúan en la
// competencia: la cuenta de estampillas empieza en el reto 3 (mismo criterio de
// la app: "retos 3 al 10"). Se identifican por `challenges.sort_order`.
export const FIRST_SCORING_SORT_ORDER = 3;

/** Retos que puntúan (los que cuentan para el podio y su total). */
export function scoringChallenges(challenges = []) {
  return challenges.filter((c) => c.sort_order >= FIRST_SCORING_SORT_ORDER);
}

// Una vez que el tiempo termina, la clasificación se calcula solo con las
// estampillas obtenidas hasta el límite: una estampilla que llegue después del
// cierre no puede reordenar el podio ya "congelado".
export const FREEZE_AT_DEADLINE = true;

// ---------------------------------------------------------------------------
// Cronómetro (misma lógica de pausa/extensión que el panel admin)
// ---------------------------------------------------------------------------

export function computeDeadline(config) {
  if (!config?.challenge_started_at) return null;
  const start = new Date(config.challenge_started_at).getTime();
  const durationMs = (config.challenge_duration_minutes || 0) * 60000;
  const extraMs = (config.challenge_extra_seconds || 0) * 1000;
  return start + durationMs + extraMs;
}

function clockNow(config, now) {
  return config?.challenge_paused_at ? new Date(config.challenge_paused_at).getTime() : now;
}

export function isTimeUp(config, now = Date.now()) {
  const deadline = computeDeadline(config);
  if (deadline === null) return false;
  return clockNow(config, now) >= deadline;
}

/** 'not-started' | 'running' | 'paused' | 'ended' — nunca se infiere del valor
 * del temporizador: "sin iniciar" y "terminó" son estados distintos. */
export function competitionPhase(config, now = Date.now()) {
  if (!config?.challenge_started_at) return "not-started";
  if (isTimeUp(config, now)) return "ended";
  return config.challenge_paused_at ? "paused" : "running";
}

export function formatClock(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = String(Math.floor(total / 3600)).padStart(2, "0");
  const m = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const s = String(total % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

/** Texto del reloj según el estado REAL: antes de iniciar no corre nada, solo
 * muestra la duración configurada (atenuada). */
export function timerSnapshot(config, now = Date.now()) {
  const phase = competitionPhase(config, now);
  if (phase === "not-started") {
    const mins = config?.challenge_duration_minutes;
    return { phase, text: mins ? formatClock(mins * 60000) : "--:--:--", dim: true };
  }
  const deadline = computeDeadline(config);
  const remaining = Math.max(0, deadline - clockNow(config, now));
  return { phase, text: formatClock(remaining), dim: false };
}

// ---------------------------------------------------------------------------
// Ranking — misma regla que el podio anterior
// ---------------------------------------------------------------------------

export function displayName(g) {
  return g.first_name || g.invitation_label || "—";
}

/**
 * Marca de tiempo de un registro de la base de datos con TODA su precisión
 * (microsegundos), como entero comparable. Date solo llega a milisegundos, así
 * que los dígitos extra se leen aparte: nada se redondea a segundos ni minutos.
 */
export function tsKey(iso) {
  const frac = /\.(\d+)/.exec(iso);
  const micro = frac ? Number(`${frac[1]}000000`.slice(3, 6)) : 0;
  const ms = Date.parse(String(iso).replace(/(\.\d{3})\d+/, "$1"));
  return ms * 1000 + micro;
}

/**
 * ÚNICA fuente de la clasificación (podio en vivo, panel admin y ganador final):
 *   1) más estampillas válidas primero (prioridad absoluta);
 *   2) con la misma cantidad, gana quien obtuvo su ÚLTIMA estampilla antes
 *      (timestamp del servidor, `submissions.created_at`, a precisión completa).
 * No hay puntaje ponderado ni otro criterio. Si dos participantes empatan en
 * ambos, queda el orden en que llegaron los datos (no se inventa otra regla).
 * Una vez terminado el tiempo solo cuentan las estampillas hasta el límite.
 */
export function buildRanking({ guests, submissions, challenges, config, now = Date.now() }) {
  const scoring = new Set(scoringChallenges(challenges).map((c) => c.id));
  const deadline = computeDeadline(config);
  const cutoff = FREEZE_AT_DEADLINE && deadline !== null && isTimeUp(config, now) ? deadline * 1000 : Infinity;

  const byGuest = new Map();
  for (const s of submissions) {
    if (!scoring.has(s.challenge_id)) continue; // RSVP y menú no puntúan
    const t = tsKey(s.created_at);
    if (t > cutoff) continue;
    const e = byGuest.get(s.guest_id);
    if (e) {
      e.count += 1;
      if (t > e.last) e.last = t;
    } else {
      byGuest.set(s.guest_id, { count: 1, last: t });
    }
  }

  const rows = guests.map((g) => {
    const e = byGuest.get(g.id);
    return { g, count: e ? e.count : 0, lastKey: e ? e.last : null };
  });

  rows.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (a.lastKey === null || b.lastKey === null) return 0; // 0 estampillas: no se clasifican
    return a.lastKey - b.lastKey;
  });
  return rows;
}

// ---------------------------------------------------------------------------
// Vista derivada
// ---------------------------------------------------------------------------

export const MESSAGES = {
  boot: { title: "", sub: "" },
  idle: { title: "La competencia está por comenzar", sub: "Completa los retos y reúne tus estampillas para conquistar el podio." },
  "open-empty": {
    title: "¡Que comience la aventura!",
    sub: "Completa los retos y reúne tus estampillas para conquistar el podio.",
  },
  partial: { title: "El podio empieza a cobrar vida", sub: "Todavía hay lugar para ti: completa los retos y sube." },
  live: { title: "¿Quién se llevará el premio?", sub: "Las posiciones cambian en tiempo real." },
  ended: { title: "¡Llegó el momento!", sub: "En unos instantes conoceremos el resultado." },
  results: { title: "Así quedó la competencia", sub: "Pronto conoceremos al ganador." },
  final: { title: "¡Felicitaciones!", sub: "Conquistaste el podio de Nati & Leo." },
};

const LIGHTING = {
  boot: "dim",
  idle: "dim",
  "open-empty": "expect",
  partial: "activate",
  live: "dynamic",
  ended: "pause",
  presenting: "pause",
  final: "celebrate",
};

const CHIP = {
  boot: { text: "", tone: "none" },
  idle: { text: "Próximamente", tone: "idle" },
  running: { text: "En vivo", tone: "live" },
  paused: { text: "En pausa", tone: "paused" },
  ended: { text: "Tiempo terminado", tone: "ended" },
  final: { text: "Resultados", tone: "ended" },
};

function messageFor(stage) {
  // Durante la secuencia el escenario muestra «¡Llegó el momento!» hasta la gran revelación.
  return MESSAGES[stage === "presenting" ? "ended" : stage] || MESSAGES.boot;
}

/**
 * input: { guests, submissions (con challenge_id), challenges (con sort_order), config, loaded, connection, now }
 * - `loaded` false = todavía no llegó la primera carga (NO es "sin participantes").
 * - `connection` solo informa; ante una caída se conserva el último estado válido
 *   (eso lo hace quien llama: nunca pasa datos vacíos por una falla de red).
 */
export function deriveView(input) {
  const { guests = [], submissions = [], challenges = [], config = null, loaded = true, connection = "ok" } = input;
  const totalChallenges = scoringChallenges(challenges).length;
  const now = input.now ?? Date.now();

  if (!loaded) {
    return {
      stage: "boot",
      phase: "boot",
      ended: false,
      contenders: [],
      winnerId: null,
      validResult: false,
      presentation: "competing",
      sequence: null,
      nonce: 0,
      message: MESSAGES.boot,
      lighting: LIGHTING.boot,
      chip: CHIP.boot,
      total: totalChallenges,
      connection,
    };
  }

  const phase = competitionPhase(config, now);
  const ended = phase === "ended";
  const ranking = buildRanking({ guests, submissions, challenges, config, now });
  const eligible = ranking.filter((r) => r.count > 0).slice(0, TOP_N);

  // Ganador = primer lugar de la clasificación definitiva, con al menos una
  // estampilla válida. No se exige completar el pasaporte. Mientras corre el
  // tiempo solo hay líderes, nunca ganadores.
  const winnerRow = ended && eligible.length > 0 ? eligible[0] : null;
  const presentation = config?.podium_stage || "competing";
  // La premiación solo existe con un ganador y el tiempo terminado; el estado guardado se ignora antes.
  const sequence = winnerRow
    ? sequenceStatus({ presentation, count: eligible.length, stageAtMs: input.stageAtMs, stageKey: input.stageKey, now })
    : null;

  let stage;
  if (phase === "not-started") stage = "idle";
  else if (!ended) stage = eligible.length === 0 ? "open-empty" : eligible.length < TOP_N ? "partial" : "live";
  // Tiempo vencido y ningún participante con estampillas: único caso sin ganador.
  // No hay nada que premiar, se muestra la pantalla de expectativa (nunca un cierre).
  else if (eligible.length === 0) stage = "idle";
  else if (sequence) stage = sequence.done ? "final" : "presenting";
  else stage = "ended";

  const contenders = eligible.map((r, i) => ({
    id: r.g.id,
    rank: i + 1,
    table: r.g.table_number ?? null,
    count: r.count,
    total: totalChallenges,
    name: displayName(r.g),
    isWinner: !!winnerRow && r.g.id === winnerRow.g.id,
  }));

  let chip;
  if (stage === "final") chip = CHIP.final;
  else if (phase === "not-started" || stage === "idle") chip = CHIP.idle;
  else chip = CHIP[phase];

  return {
    stage,
    phase,
    ended,
    contenders,
    winnerId: winnerRow ? winnerRow.g.id : null,
    validResult: !!winnerRow,
    presentation,
    sequence,
    nonce: config?.podium_celebration_nonce ?? 0,
    message: messageFor(stage),
    lighting: LIGHTING[stage],
    chip,
    total: totalChallenges,
    connection,
  };
}

/** Qué controles de premiación están disponibles. Nunca modifican la clasificación.
 * Ambos modos de iniciar la premiación son manuales, solo se ofrecen con el tiempo
 * terminado y un ganador, y NINGUNO está disponible mientras la secuencia está en curso. */
export function controlState(view) {
  const valid = view.validResult;
  const seq = view.sequence;
  const running = !!seq && !seq.done;
  let hint = "";
  if (!view.ended) hint = "Disponible cuando termine el tiempo.";
  else if (view.contenders.length === 0) hint = "Aún no hay participantes con estampillas.";
  else if (!valid) hint = "Sin ganador confirmado: no hay premiación.";
  else if (running) hint = "Presentación en curso…";
  else if (seq?.done) hint = "Pantalla final. Puedes repetir la celebración.";
  else hint = "Listo: presenta los resultados o revela directo al ganador.";
  return {
    canResults: valid && view.presentation === "competing",
    canReveal: valid && view.presentation === "competing",
    canRepeat: valid && !!seq?.done,
    canReset: view.presentation !== "competing" && !running,
    running,
    hint,
  };
}
