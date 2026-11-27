// Pasaporte de Boda — Nati & Leo — Motor del podio.
// Une: estado derivado (podio-state.js) + escenario animado (podio-stage.js) +
// reloj. Lo usan la pantalla real (podio.js) y el laboratorio de desarrollo
// (podio-lab.js) — por eso no sabe nada de Supabase ni de autenticación.
//
// El reloj corre en su propio intervalo y SOLO toca su texto: nunca reinicia ni
// dispara animaciones del podio. Si el cronómetro cruza el límite, se vuelve a
// derivar la vista (y si no cambió nada, el escenario no anima nada).

import { deriveView, timerSnapshot, competitionPhase } from "./podio-state.js";
import { createStage } from "./podio-stage.js";

export function createPodio({ screenEl, stageEl, timerEl, chipEl, chipTextEl, titleEl, subEl }) {
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const stage = createStage(stageEl, { screenEl, titleEl, subEl, reducedMotion });

  let input = null;
  let view = null;
  let interval = 0;

  function paintTimer(now) {
    const snap = timerSnapshot(input?.config, now);
    if (timerEl.textContent !== snap.text) timerEl.textContent = snap.text;
    timerEl.dataset.state = snap.phase;
  }

  function paintChip() {
    chipEl.dataset.tone = view.chip.tone;
    chipTextEl.textContent = view.chip.text;
  }

  function rerender() {
    const now = Date.now();
    view = deriveView({ ...input, now });
    stage.render(view);
    paintChip();
    paintTimer(now);
  }

  function tick() {
    if (!input) return;
    const now = Date.now();
    paintTimer(now);
    // El tiempo puede cruzar el límite (o reanudarse) sin que llegue ningún dato
    // nuevo: se re-deriva solo cuando la fase realmente cambió.
    if (view && view.phase !== "boot" && competitionPhase(input.config, now) !== view.phase) rerender();
  }

  return {
    /** input: { guests, submissions, totalChallenges, config, loaded, connection } */
    update(next) {
      input = { ...next };
      rerender();
      if (!interval) interval = setInterval(tick, 500);
      return view;
    },
    get view() {
      return view;
    },
    destroy() {
      clearInterval(interval);
      stage.destroy();
    },
    _stage: stage,
  };
}
