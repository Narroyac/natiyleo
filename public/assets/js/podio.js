// Pasaporte de Boda — Nati & Leo — Podio en vivo (pantalla de proyección).
// Esta capa solo se ocupa de: login, carga de datos, tiempo real, conexión y
// controles. Toda la lógica de estados vive en podio-state.js y toda la
// animación en podio-stage.js (ver podio-engine.js).

import { supabase } from "./supabase-client.js";
import { createPodio } from "./podio-engine.js";
import { bindPresentationControls } from "./podio-controls.js";
import { stageClock } from "./podio-sequence.js";

const ADMIN_EMAIL = "narroyac@gmail.com";
const PAGE = 1000; // límite de filas por consulta de Supabase
const POLL_MS = 15000;
const PROJECTION_KEY = "podio_projection";

const $ = (id) => document.getElementById(id);
const els = {
  loginScreen: $("login-screen"),
  loginForm: $("login-form"),
  loginPassword: $("login-password"),
  loginError: $("login-error"),
  screen: $("podio-screen"),
};

let engine = null;
let controls = null;
let db = { guests: [], submissions: [], challenges: [], config: null };
let loaded = false;
let connection = "connecting"; // connecting | ok | offline
let serverOffset = 0; // reloj del servidor − reloj local (sincroniza la premiación entre pantallas)
let lastStage = null;
let observedAt = null; // respaldo si falta podium_stage_at (migración 0021): cuándo se VIO el cambio

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

let toastTimer = 0;
function toast(message, isError = false) {
  // En modo proyección no se muestran avisos de éxito encima de la escena (los errores sí).
  if (!isError && document.body.classList.contains("projection")) return;
  const el = $("toast");
  el.textContent = message;
  el.classList.toggle("error", isError);
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

// ---------------------------------------------------------------------------
// Auth (misma cuenta compartida del panel admin)
// ---------------------------------------------------------------------------

els.loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  els.loginError.classList.remove("show");
  const { error } = await supabase.auth.signInWithPassword({
    email: ADMIN_EMAIL,
    password: els.loginPassword.value,
  });
  if (error) {
    els.loginError.classList.add("show");
    return;
  }
  await boot();
});

// ---------------------------------------------------------------------------
// Datos
// ---------------------------------------------------------------------------

async function fetchRows(table, columns) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select(columns).range(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < PAGE) return rows;
  }
}

async function fetchAll() {
  const [guests, submissions, challenges, cfg] = await Promise.all([
    fetchRows("guests", "id, first_name, invitation_label, table_number"),
    fetchRows("submissions", "guest_id, challenge_id, created_at"),
    fetchRows("challenges", "id, sort_order"),
    supabase.from("app_config").select("*").single(),
  ]);
  if (cfg.error) throw cfg.error;
  return { guests, submissions, challenges, config: cfg.data };
}

// Se unifican las cargas: si llegan varios cambios seguidos, se hace UNA
// recarga más al terminar la actual (nunca se acumulan peticiones).
let inflight = false;
let dirty = false;
async function refresh() {
  if (inflight) {
    dirty = true;
    return;
  }
  inflight = true;
  try {
    db = await fetchAll();
    loaded = true;
    connection = "ok";
  } catch {
    // Ante una falla se conserva el último estado válido: nunca se vuelve al
    // podio vacío por una caída de red.
    connection = loaded ? "offline" : "connecting";
  } finally {
    inflight = false;
  }
  render();
  if (dirty) {
    dirty = false;
    refresh();
  }
}

let debounce = 0;
function scheduleRefresh() {
  clearTimeout(debounce);
  debounce = setTimeout(refresh, 150);
}

/** Hora de inicio de la presentación en el reloj local (la fija el servidor, ver 0021). */
function currentClock() {
  const stage = db.config?.podium_stage || "competing";
  if (loaded) {
    if (lastStage === null) lastStage = stage; // primera carga: no se vio ningún cambio, nada se repite
    else if (stage !== lastStage) {
      observedAt = stage === "competing" ? null : Date.now();
      lastStage = stage;
    }
  }
  return stageClock(db.config, { offsetMs: serverOffset, observedAt });
}

function render() {
  engine.update({ ...db, loaded, connection, ...currentClock() });
  const conn = $("podio-conn");
  conn.textContent = connection === "ok" ? "" : connection === "offline" ? "Reconectando…" : "Conectando…";
}

/** Se ejecuta tras cada cambio de la vista (datos o tiempo). */
function onView(view) {
  controls?.sync(view);
  // Durante la secuencia los controles desaparecen por completo.
  document.body.classList.toggle("sequence-running", !!view.sequence && !view.sequence.done);
}

async function syncServerClock() {
  try {
    const t0 = Date.now();
    const { data, error } = await supabase.rpc("podium_server_time");
    const t1 = Date.now();
    if (!error && data) serverOffset = Date.parse(data) - (t0 + t1) / 2;
  } catch {
    /* sin la migración 0021 se usa el reloj local */
  }
}

// ---------------------------------------------------------------------------
// Tiempo real
// ---------------------------------------------------------------------------

function subscribeRealtime() {
  const channel = supabase.channel("podio-live");
  for (const table of ["guests", "submissions", "app_config"]) {
    channel.on("postgres_changes", { event: "*", schema: "public", table }, scheduleRefresh);
  }
  channel.subscribe((status) => {
    if (status === "SUBSCRIBED") scheduleRefresh();
    else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
      if (loaded) {
        connection = "offline";
        render();
      }
    }
  });
  // Respaldo: aunque el tiempo real falle, la pantalla se mantiene al día.
  setInterval(scheduleRefresh, POLL_MS);
  window.addEventListener("online", scheduleRefresh);
}

// ---------------------------------------------------------------------------
// Modo proyección (oculta los controles; pantalla completa)
// ---------------------------------------------------------------------------

let requestedFullscreen = false;
function setProjection(on) {
  document.body.classList.toggle("projection", on);
  $("dk-projection").textContent = on ? "Salir de proyección" : "Modo proyección";
  try {
    localStorage.setItem(PROJECTION_KEY, on ? "1" : "0");
  } catch {
    /* sin localStorage: no se recuerda */
  }
  if (on && document.fullscreenEnabled && !document.fullscreenElement) {
    requestedFullscreen = true;
    document.documentElement.requestFullscreen().catch(() => (requestedFullscreen = false));
  } else if (!on && document.fullscreenElement) {
    requestedFullscreen = false;
    document.exitFullscreen().catch(() => {});
  }
}

function initProjection() {
  $("dk-projection").addEventListener("click", () => setProjection(!document.body.classList.contains("projection")));
  document.addEventListener("keydown", (e) => {
    if ((e.key === "p" || e.key === "P") && !e.metaKey && !e.ctrlKey && !e.altKey && els.screen.classList.contains("show")) {
      setProjection(!document.body.classList.contains("projection"));
    }
  });
  // Si el usuario sale de pantalla completa con Esc, también sale de proyección.
  document.addEventListener("fullscreenchange", () => {
    if (!document.fullscreenElement && requestedFullscreen) {
      requestedFullscreen = false;
      setProjection(false);
    }
  });
  let saved = false;
  try {
    saved = localStorage.getItem(PROJECTION_KEY) === "1";
  } catch {
    /* ignore */
  }
  const fromUrl = new URLSearchParams(location.search).get("proyeccion") === "1";
  // Al restaurar no se pide pantalla completa (el navegador exige un gesto del usuario).
  if (saved || fromUrl) {
    document.body.classList.add("projection");
    $("dk-projection").textContent = "Salir de proyección";
  }
}

// ---------------------------------------------------------------------------
// Controles: ocultos por defecto, aparecen con el puntero (también en pantalla completa)
// ---------------------------------------------------------------------------

function initDock() {
  const dock = $("podio-dock");
  dock.addEventListener("pointerleave", () => dock.classList.remove("is-dismissed"));
  // En proyección el cursor se esconde tras unos segundos quieto; al moverlo reaparece
  // (así se puede llegar al círculo de la esquina sin dejar el puntero sobre la escena).
  let timer = 0;
  const wake = () => {
    document.body.classList.remove("cursor-idle");
    clearTimeout(timer);
    timer = setTimeout(() => document.body.classList.add("cursor-idle"), 2500);
  };
  document.addEventListener("pointermove", wake);
  wake();
}

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------

async function boot() {
  els.loginScreen.style.display = "none";
  els.screen.classList.add("show");
  engine = createPodio({
    screenEl: els.screen,
    stageEl: $("podio-stage"),
    timerEl: $("podio-timer"),
    chipEl: $("podio-chip"),
    chipTextEl: $("podio-chip-text"),
    titleEl: $("msg-title"),
    subEl: $("msg-sub"),
    onView,
  });
  controls = bindPresentationControls({
    supabase,
    getConfig: () => db.config,
    buttons: { results: $("dk-results"), reveal: $("dk-reveal"), repeat: $("dk-repeat"), reset: $("dk-reset") },
    statusEl: $("dock-status"),
    toast,
    onChange: refresh,
    // Tras una acción, los controles se ocultan hasta que el puntero salga y vuelva a entrar.
    onAction: () => $("podio-dock").classList.add("is-dismissed"),
  });
  initProjection();
  initDock();
  await syncServerClock();
  setInterval(syncServerClock, 5 * 60000);
  render(); // primer pintado: escenario en estado "boot" (sin mensajes ni datos)
  await refresh();
  subscribeRealtime();
}

(async function init() {
  const { data } = await supabase.auth.getSession();
  if (data?.session) await boot();
})();
