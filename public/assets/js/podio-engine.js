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
import { registerAvatarKit } from "./avatar.js";
import catKit from "./cat-avatar.js";

// Kit definitivo de avatares (gatos). Debe quedar registrado antes de crear escenarios.
registerAvatarKit(catKit);

export function createPodio({ screenEl, stageEl, timerEl, chipEl, chipTextEl, titleEl, subEl, onView = null }) {
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  const stage = createStage(stageEl, { screenEl, titleEl, subEl, reducedMotion });

  let input = null;
  let view = null;
  let interval = 0;

  function paintTimer(now) {
    const snap = timerSnapshot(input?.config, now);
    let text = snap.text;
    let state = snap.phase;
    // Pantalla de expectativa: no se muestra un reloj (ni 00:00:00); solo la
    // duración de la aventura, en tono amable.
    if (view?.stage === "idle") {
      const mins = input?.config?.challenge_duration_minutes;
      text = mins ? `${mins} minutos de aventura` : "";
      state = "idle";
    }
    if (timerEl.textContent !== text) timerEl.textContent = text;
    timerEl.dataset.state = state;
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
    onView?.(view); // controles y estado de la pantalla siguen también los cambios por tiempo
  }

  function tick() {
    if (!input) return;
    const now = Date.now();
    paintTimer(now);
    // El tiempo puede cruzar el límite (o reanudarse) sin que llegue ningún dato
    // nuevo: se re-deriva solo cuando la fase realmente cambió.
    if (view && view.phase !== "boot" && competitionPhase(input.config, now) !== view.phase) rerender();
    // La secuencia de premiación termina por tiempo, no por datos nuevos.
    else if (view?.sequence && !view.sequence.done && view.sequence.endsAt != null && now >= view.sequence.endsAt) rerender();
  }

  return {
    /** input: { guests, submissions, challenges, config, loaded, connection } */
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
