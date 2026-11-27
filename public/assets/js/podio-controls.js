// Pasaporte de Boda — Nati & Leo — Controles de premiación (compartidos).
// Los usan la pantalla del podio y el panel admin (Finalización), así el
// operador puede manejar la revelación desde cualquiera de los dos —incluso
// desde otro dispositivo— y el estado queda sincronizado vía app_config.
//
// Estos controles SOLO cambian el momento de la presentación (podium_stage /
// podium_celebration_nonce). Nunca tocan la clasificación ni al ganador.

import { controlState } from "./podio-state.js";

const MIGRATION_HINT = "Falta correr el SQL 0018_podium_presentation.sql en Supabase.";

export function bindPresentationControls({ supabase, getConfig, buttons, statusEl, toast, onChange }) {
  async function write(patch, okMessage) {
    const { error } = await supabase.from("app_config").update(patch).eq("id", true);
    if (error) {
      toast(/podium|column|schema/i.test(error.message || "") ? MIGRATION_HINT : "No se pudo guardar.", true);
      return false;
    }
    if (okMessage) toast(okMessage);
    await onChange?.();
    return true;
  }

  buttons.results?.addEventListener("click", () => write({ podium_stage: "results" }, "Mostrando resultados."));
  buttons.reveal?.addEventListener("click", () => write({ podium_stage: "reveal" }, "Revelando al ganador."));
  buttons.repeat?.addEventListener("click", () =>
    write({ podium_celebration_nonce: (getConfig()?.podium_celebration_nonce || 0) + 1 }, "Celebración repetida."),
  );
  buttons.reset?.addEventListener("click", () => write({ podium_stage: "competing" }, "De vuelta a la competencia."));

  return {
    sync(view) {
      const cs = controlState(view);
      if (buttons.results) buttons.results.disabled = !cs.canResults;
      if (buttons.reveal) buttons.reveal.disabled = !cs.canReveal;
      if (buttons.repeat) buttons.repeat.disabled = !cs.canRepeat;
      if (buttons.reset) buttons.reset.disabled = !cs.canReset;
      if (statusEl) statusEl.textContent = cs.hint;
    },
  };
}
