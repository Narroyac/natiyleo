// Pasaporte de Boda — Nati & Leo — Podio en vivo: estado puro.
// Sin DOM ni red: recibe los datos ya cargados y devuelve (a) el ranking con
// EXACTAMENTE la misma regla que ya existía y (b) una "vista" derivada que
// dice en qué momento de la experiencia está el podio. Todo el comportamiento
// visual (podio-stage.js) sale de acá; este archivo no decide cómo se ve nada.

export const TOP_N = 3;

// Una vez que el tiempo termina, la clasificación se calcula solo con las
// estampillas obtenidas hasta el límite. Sin esto, una estampilla que llegue
// después del cierre reordenaría el podio ya "congelado". Es presentación, no
// una regla nueva: el ganador oficial ya exigía completed_at <= límite.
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
 * Ordena por (1) # de estampillas — más estampillas siempre gana — y (2)
 * velocidad como desempate: entre quienes tienen el mismo #, gana quien llegó
 * antes. Ganador oficial = completó todo (con completed_at), dentro de los
 * primeros `prize_winners_count` y antes del límite.
 */
export function buildRanking({ guests, submissions, totalChallenges, config, now = Date.now() }) {
  const total = totalChallenges;
  const winnersCount = config?.prize_winners_count ?? 3;
  const deadline = computeDeadline(config);
  const cutoff = FREEZE_AT_DEADLINE && deadline !== null && isTimeUp(config, now) ? deadline : Infinity;

  const byGuest = new Map();
  for (const s of submissions) {
    const t = new Date(s.created_at).getTime();
    if (t > cutoff) continue;
    const e = byGuest.get(s.guest_id);
    if (e) {
      e.count += 1;
      e.last = Math.max(e.last, t);
    } else {
      byGuest.set(s.guest_id, { count: 1, last: t });
    }
  }

  const rows = guests.map((g) => {
    const e = byGuest.get(g.id);
    return { g, count: e ? e.count : 0, lastStampAt: e ? e.last : null };
  });

  rows.sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    if (a.lastStampAt === null && b.lastStampAt === null) return displayName(a.g).localeCompare(displayName(b.g));
    if (a.lastStampAt === null) return 1;
    if (b.lastStampAt === null) return -1;
    return a.lastStampAt - b.lastStampAt;
  });

  let winnerRank = 0;
  return rows.map((row) => {
    const isComplete = total > 0 && row.count >= total;
    let isOfficialWinner = false;
    if (isComplete && row.g.completed_at) {
      winnerRank++;
      isOfficialWinner =
        winnerRank <= winnersCount && (deadline === null || new Date(row.g.completed_at).getTime() <= deadline);
    }
    return { ...row, isComplete, isOfficialWinner };
  });
}

// ---------------------------------------------------------------------------
// Vista derivada
// ---------------------------------------------------------------------------

const MESSAGES = {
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
  results: "pause",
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

function messageFor(stage, { pending, noWinner }) {
  if (stage === "ended") {
    if (pending) return { title: "¡Llegó el momento!", sub: "Estamos confirmando los resultados…" };
    if (noWinner) {
      return { title: "La competencia ha terminado", sub: "Esta vez nadie completó el pasaporte a tiempo. ¡Gracias por jugar!" };
    }
  }
  return MESSAGES[stage] || MESSAGES.boot;
}

/**
 * input: { guests, submissions, totalChallenges, config, loaded, connection, now }
 * - `loaded` false = todavía no llegó la primera carga (NO es "sin participantes").
 * - `connection` solo informa; ante una caída se conserva el último estado válido
 *   (eso lo hace quien llama: nunca pasa datos vacíos por una falla de red).
 */
export function deriveView(input) {
  const { guests = [], submissions = [], totalChallenges = 0, config = null, loaded = true, connection = "ok" } = input;
  const now = input.now ?? Date.now();

  if (!loaded) {
    return {
      stage: "boot",
      phase: "boot",
      ended: false,
      contenders: [],
      winnerId: null,
      pending: false,
      noWinner: false,
      validResult: false,
      presentation: "competing",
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
  const ranking = buildRanking({ guests, submissions, totalChallenges, config, now });
  const eligible = ranking.filter((r) => r.count > 0).slice(0, TOP_N);

  // Resultado pendiente: alguien ya tiene todo completo pero todavía no figura
  // su completed_at (desfase de sincronización) → no se anuncia nada aún.
  const pending = ended && ranking.some((r) => r.isComplete && !r.g.completed_at);
  const top = ranking[0];
  const winnerRow = ended && !pending && top?.isOfficialWinner ? top : null;
  const noWinner = ended && !pending && !winnerRow;
  const presentation = config?.podium_stage || "competing";

  let stage;
  if (phase === "not-started") stage = "idle";
  else if (!ended) stage = eligible.length === 0 ? "open-empty" : eligible.length < TOP_N ? "partial" : "live";
  // Tiempo vencido pero sin ningún participante con estampillas: no hay nada que
  // premiar ni "terminar", se muestra la pantalla de expectativa (nunca un cierre).
  else if (eligible.length === 0) stage = "idle";
  else if (winnerRow && presentation === "reveal") stage = "final";
  else if (winnerRow && presentation === "results") stage = "results";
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
    pending,
    noWinner,
    validResult: !!winnerRow,
    presentation,
    nonce: config?.podium_celebration_nonce ?? 0,
    message: messageFor(stage, { pending, noWinner }),
    lighting: LIGHTING[stage],
    chip,
    total: totalChallenges,
    connection,
  };
}

/** Qué controles de premiación están disponibles (los de revelación solo con
 * un resultado final válido; nunca modifican la clasificación). */
export function controlState(view) {
  const valid = view.validResult;
  let hint = "";
  if (!view.ended) hint = "Disponible cuando termine el tiempo.";
  else if (view.contenders.length === 0) hint = "Aún no hay participantes con estampillas.";
  else if (view.pending) hint = "Confirmando resultados…";
  else if (!valid) hint = "Sin ganador confirmado: no hay revelación.";
  else if (view.presentation === "reveal") hint = "Ganador revelado.";
  else if (view.presentation === "results") hint = "Mostrando resultados.";
  else hint = "Listo para presentar.";
  return {
    canResults: valid && view.presentation === "competing",
    canReveal: valid && view.presentation !== "reveal",
    canRepeat: valid && view.presentation === "reveal",
    canReset: view.presentation !== "competing",
    hint,
  };
}
