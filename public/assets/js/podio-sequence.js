// Pasaporte de Boda — Nati & Leo — Secuencia de premiación (tiempos y plan).
// Módulo PURO (sin DOM ni red). Es la ÚNICA fuente de las duraciones: para
// sincronizar la gran revelación con una canción basta con cambiar SEQUENCE.
//
// Dos formas de iniciarla, siempre manualmente por el operador:
//   · "full"   (botón «Presentar resultados»): expectativa → 3.º → 2.º →
//              concentración → gran revelación → pantalla final.
//   · "direct" (botón «Revelar ganador»): concentración → gran revelación →
//              pantalla final (omite los puestos secundarios).

/** Duraciones en milisegundos. */
export const SEQUENCE = {
  intro: 1200, //       expectativa: nombres aún desenfocados
  third: 2200, //       el 3.er lugar se revela (omitida si no existe)
  second: 2200, //      el 2.º lugar se revela (omitida si no existe)
  concentrate: 3000, // se retiran 2.º y 3.º y crece el ganador (nombre aún oculto)
  concentrateSplit: 1400, // dentro de «concentrate»: cuándo empieza el crecimiento del ganador
  reveal: 4900, //      gran revelación + celebración, hasta asentarse en la pantalla final
  nameFade: 1100, //    desenfoque → nombre nítido de los puestos secundarios
  revealFade: 1900, //  desenfoque → nombre nítido del ganador
};

export function kindFor(presentation) {
  if (presentation === "results") return "full";
  if (presentation === "reveal") return "direct";
  return null;
}

/** Fases (en orden) con su hora de inicio relativa; `count` = participantes elegibles. */
export function planFor(kind, count) {
  const phases = [];
  if (kind === "full") {
    phases.push("intro");
    if (count >= 3) phases.push("third");
    if (count >= 2) phases.push("second");
  }
  phases.push("concentrate", "reveal");
  let at = 0;
  const steps = phases.map((name) => {
    const step = { name, at, duration: SEQUENCE[name] };
    at += SEQUENCE[name];
    return step;
  });
  return { steps, total: at };
}

/**
 * Estado de la secuencia. `stageAtMs` = hora (en el reloj LOCAL) en que el operador
 * inició la presentación; null = desconocida (carga heredada o sin la migración):
 * se trata como ya terminada, así una recarga nunca repite ni adelanta la premiación.
 * `stageKey` identifica la presentación: mientras no cambie, la secuencia no se reinicia.
 */
export function sequenceStatus({ presentation, count, stageAtMs, stageKey, now }) {
  const kind = kindFor(presentation);
  if (!kind) return null;
  const plan = planFor(kind, count);
  const known = Number.isFinite(stageAtMs);
  const elapsed = known ? Math.max(0, now - stageAtMs) : Infinity;
  const done = elapsed >= plan.total;
  return {
    kind,
    key: `${presentation}:${stageKey ?? "legacy"}`,
    plan,
    elapsed: done ? plan.total : elapsed,
    done,
    endsAt: known ? stageAtMs + plan.total : null,
  };
}

/**
 * Reloj de la presentación a partir de la configuración guardada. La hora la asigna
 * el SERVIDOR (podium_stage_at); `offsetMs` = servidor − reloj local, para que todas
 * las pantallas avancen sincronizadas aunque sus relojes difieran.
 */
export function stageClock(config, { offsetMs = 0, observedAt = null } = {}) {
  const raw = config?.podium_stage_at;
  if (raw) {
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return { stageAtMs: ms - offsetMs, stageKey: String(raw) };
  }
  if (observedAt != null) return { stageAtMs: observedAt, stageKey: `obs:${observedAt}` };
  return { stageAtMs: null, stageKey: null };
}
