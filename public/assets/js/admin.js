// Pasaporte de Boda — Nati & Leo — Panel de administración

import { supabase, storageUrl } from "./supabase-client.js";
import { deriveView, buildRanking, competitionPhase, scoringChallenges } from "./podio-state.js";
import { bindPresentationControls } from "./podio-controls.js";
import { stageClock } from "./podio-sequence.js";

const ADMIN_EMAIL = "narroyac@gmail.com";

const els = {
  loginScreen: document.getElementById("login-screen"),
  loginForm: document.getElementById("login-form"),
  loginPassword: document.getElementById("login-password"),
  loginError: document.getElementById("login-error"),
  shell: document.getElementById("admin-shell"),
  logoutBtn: document.getElementById("logout-btn"),
  toast: document.getElementById("toast"),
  guestModal: document.getElementById("guest-modal"),
  guestModalTitle: document.getElementById("guest-modal-title"),
  guestModalBody: document.getElementById("guest-modal-body"),
  guestModalClose: document.getElementById("guest-modal-close"),
  exportZipBtn: document.getElementById("export-zip-btn"),
};

let db = {
  guests: [],
  challenges: [],
  submissions: [],
  badges: [],
  comments: [],
  reactions: [],
  appConfig: null,
};

function toast(msg, isError = false) {
  els.toast.textContent = msg;
  els.toast.classList.toggle("error", isError);
  els.toast.classList.add("show");
  setTimeout(() => els.toast.classList.remove("show"), 2400);
}

function escapeHtml(s) {
  const d = document.createElement("div");
  d.textContent = s ?? "";
  return d.innerHTML;
}

// ---------------------------------------------------------------------------
// Auth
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

els.logoutBtn.addEventListener("click", async () => {
  await supabase.auth.signOut();
  window.location.reload();
});

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

document.querySelectorAll(".admin-tab-btn[data-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".admin-tab-btn[data-tab]").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".admin-panel").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`panel-${btn.dataset.tab}`).classList.add("active");
  });
});

// ---------------------------------------------------------------------------
// Data loading
// ---------------------------------------------------------------------------

async function loadAll() {
  const [{ data: guests }, { data: challenges }, { data: submissions }, { data: badges }, { data: comments }, { data: reactions }, { data: config }] =
    await Promise.all([
      supabase.from("guests").select("*").order("invitation_label"),
      supabase.from("challenges").select("*").order("sort_order"),
      supabase.from("submissions").select("*"),
      supabase.from("special_badges").select("*").order("sort_order"),
      supabase.from("comments").select("*").order("created_at", { ascending: false }),
      supabase.from("reactions").select("*"),
      supabase.from("app_config").select("*").single(),
    ]);
  db.guests = guests || [];
  db.challenges = challenges || [];
  db.submissions = submissions || [];
  db.badges = badges || [];
  db.comments = comments || [];
  db.reactions = reactions || [];
  db.appConfig = config;
}

function submissionsFor(guestId) {
  return db.submissions.filter((s) => s.guest_id === guestId);
}

// ---------------------------------------------------------------------------
// Invitados
// ---------------------------------------------------------------------------

function rsvpBadge(status) {
  if (status === "confirmed") return `<span class="badge badge-confirmed">Confirmado</span>`;
  if (status === "declined") return `<span class="badge badge-declined">No asiste</span>`;
  return `<span class="badge badge-pending">Pendiente</span>`;
}

function menuLabel(m) {
  if (m === "lomo") return "Lomo";
  if (m === "pechuga") return "Pechuga";
  return "—";
}

const MENU_LABELS_FULL = {
  lomo: "Lomo de res, puré cremoso de papa amarilla y canasta de vegetales en salsa de la casa.",
  pechuga:
    "Pechuga de pollo envuelta en tocineta con salsa de uchuva, puré cremoso de papa amarilla y canasta de vegetales en salsa de la casa.",
};

function renderInvitadosStats() {
  const total = db.guests.length;
  const confirmed = db.guests.filter((g) => g.rsvp_status === "confirmed").length;
  const declined = db.guests.filter((g) => g.rsvp_status === "declined").length;
  const lomo = db.guests.filter((g) => g.menu_choice === "lomo").length;
  const pechuga = db.guests.filter((g) => g.menu_choice === "pechuga").length;
  const completed = db.guests.filter((g) => g.completed_at).length;

  document.getElementById("invitados-stats").innerHTML = `
    <div class="stat-card"><div class="stat-value">${total}</div><div class="stat-label">Invitados</div></div>
    <div class="stat-card"><div class="stat-value">${confirmed}</div><div class="stat-label">Confirmados</div></div>
    <div class="stat-card"><div class="stat-value">${declined}</div><div class="stat-label">No asisten</div></div>
    <div class="stat-card"><div class="stat-value">${lomo} / ${pechuga}</div><div class="stat-label">Lomo / Pechuga</div></div>
    <div class="stat-card" id="stat-completos" style="cursor:pointer" title="Ver quiénes completaron su pasaporte"><div class="stat-value">${completed}</div><div class="stat-label">Pasaportes completos</div></div>
  `;

  // La lista de quién completó ya vive en la pestaña Finalización
  // (renderRanking) — acá solo se reusa ese tab en vez de duplicar la
  // tabla.
  document.getElementById("stat-completos").addEventListener("click", () => {
    document.querySelector('.admin-tab-btn[data-tab="finalizacion"]')?.click();
  });
}

function renderGuestsTable() {
  const tbody = document.getElementById("guests-tbody");
  tbody.innerHTML = db.guests
    .map((g) => {
      const done = submissionsFor(g.id).length;
      const total = db.challenges.length;
      const myBadges = db.badges.filter((b) => (g.badge_ids || []).includes(b.id));
      return `
      <tr data-id="${g.id}">
        <td><input class="inline-input name-input" data-field="first_name" value="${escapeHtml(g.first_name)}" /></td>
        <td style="font-variant-numeric: tabular-nums;">${escapeHtml(g.code)}</td>
        <td>${rsvpBadge(g.rsvp_status)}</td>
        <td>${menuLabel(g.menu_choice)}</td>
        <td>${escapeHtml(g.dietary_notes || "—")}</td>
        <td><input class="inline-input table-input" data-field="table_number" type="number" min="1" style="width:64px" value="${g.table_number ?? ""}" placeholder="—" /></td>
        <td><span class="badge badge-count">${done}/${total}</span></td>
        <td>${myBadges.map((b) => `<span class="role-chip">${escapeHtml(b.label)}</span>`).join("") || "—"}</td>
        <td><button class="icon-btn manage-btn">Gestionar</button></td>
      </tr>
    `;
    })
    .join("");

  tbody.querySelectorAll(".name-input").forEach((input) => {
    input.addEventListener("blur", () => saveField(input));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
  });
  tbody.querySelectorAll(".table-input").forEach((input) => {
    input.addEventListener("blur", () => saveField(input));
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") input.blur(); });
  });
  tbody.querySelectorAll(".manage-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.closest("tr").dataset.id;
      openGuestModal(db.guests.find((g) => g.id === id));
    });
  });
}

async function saveField(input) {
  const tr = input.closest("tr");
  const id = tr.dataset.id;
  const field = input.dataset.field;
  let value = input.value;
  if (field === "table_number") value = value === "" ? null : parseInt(value, 10);
  if (field === "first_name" && !value.trim()) {
    toast("El nombre no puede quedar vacío.", true);
    input.value = db.guests.find((g) => g.id === id)[field];
    return;
  }
  const { error } = await supabase.from("guests").update({ [field]: value }).eq("id", id);
  if (error) return toast("No se pudo guardar.", true);
  const g = db.guests.find((x) => x.id === id);
  g[field] = value;
  toast("Guardado.");
}

function openGuestModal(guest) {
  els.guestModalTitle.textContent = `Editar a ${guest.first_name}`;
  const badgeChecks = db.badges
    .map((b) => {
      const checked = (guest.badge_ids || []).includes(b.id) ? "checked" : "";
      return `<label class="checkbox-row"><input type="checkbox" class="role-check" data-badge="${b.id}" ${checked} /> ${escapeHtml(b.label)}</label>`;
    })
    .join("");

  const isConfirmed = guest.rsvp_status === "confirmed";
  const isDeclined = guest.rsvp_status === "declined";
  const isPending = !isConfirmed && !isDeclined;

  els.guestModalBody.innerHTML = `
    <div class="field">
      <label>Confirmación de asistencia</label>
      <div style="display:flex; gap:10px;">
        <button class="btn ${isConfirmed ? "" : "btn-outline"}" id="gm-confirm">Confirmar</button>
        <button class="btn ${isPending ? "" : "btn-outline"}" id="gm-pending">Pendiente</button>
        <button class="btn ${isDeclined ? "" : "btn-outline"}" id="gm-decline">No asiste</button>
      </div>
    </div>
    <div class="field">
      <label for="gm-menu">Menú</label>
      <select id="gm-menu" class="inline-input" style="border:1.5px solid var(--navy-soft); padding:10px;" ${isConfirmed ? "" : "disabled"}>
        <option value="">Sin elegir</option>
        <option value="lomo" ${guest.menu_choice === "lomo" ? "selected" : ""}>${MENU_LABELS_FULL.lomo}</option>
        <option value="pechuga" ${guest.menu_choice === "pechuga" ? "selected" : ""}>${MENU_LABELS_FULL.pechuga}</option>
      </select>
      ${isConfirmed ? "" : '<p class="panel-sub">Solo disponible si confirmó asistencia.</p>'}
    </div>
    <div class="field">
      <label for="gm-notes">Restricciones / alergias</label>
      <textarea id="gm-notes" class="inline-input" style="border:1.5px solid var(--navy-soft); padding:10px;" ${isConfirmed ? "" : "disabled"}>${escapeHtml(isConfirmed ? guest.dietary_notes || "" : "")}</textarea>
    </div>
    <div class="field">
      <label>Roles especiales</label>
      ${badgeChecks || '<p class="panel-sub">No hay roles en el catálogo. Créalos en la pestaña Roles.</p>'}
    </div>
    <button class="btn" id="gm-save" style="width:100%">Guardar cambios</button>
  `;

  els.guestModal.classList.add("show");

  async function setRsvp(status, message) {
    if (status === "pending") {
      // No hay RPC para "volver a pendiente" (submit_rsvp solo maneja
      // confirmed/declined) — se actualiza directo, y de paso se limpia
      // menú/restricciones porque dejan de tener sentido sin asistencia.
      const { error } = await supabase
        .from("guests")
        .update({ rsvp_status: "pending", menu_choice: null, dietary_notes: null })
        .eq("id", guest.id);
      if (error) {
        toast(`No se pudo actualizar: ${error.message}`, true);
        return;
      }
    } else {
      const { error } = await supabase.rpc("submit_rsvp", { p_code: guest.code, p_status: status });
      if (error) {
        toast(`No se pudo actualizar: ${error.message}`, true);
        return;
      }
      if (status === "declined") {
        await supabase.from("guests").update({ menu_choice: null, dietary_notes: null }).eq("id", guest.id);
      }
    }
    toast(message);
    await refreshAndRerenderInvitados();
    openGuestModal(db.guests.find((g) => g.id === guest.id));
  }

  document.getElementById("gm-confirm").addEventListener("click", () => setRsvp("confirmed", "Asistencia confirmada."));
  document.getElementById("gm-pending").addEventListener("click", () => setRsvp("pending", "Vuelto a dejar pendiente."));
  document.getElementById("gm-decline").addEventListener("click", () => setRsvp("declined", "Registrado como 'no asiste'."));

  document.getElementById("gm-save").addEventListener("click", async () => {
    if (isConfirmed) {
      const menu = document.getElementById("gm-menu").value;
      const notes = document.getElementById("gm-notes").value.trim();
      if (menu) {
        await supabase.rpc("submit_menu", { p_code: guest.code, p_menu: menu, p_notes: notes || null });
      } else if (notes) {
        await supabase.from("guests").update({ dietary_notes: notes }).eq("id", guest.id);
      }
    }
    const selectedBadgeIds = Array.from(els.guestModalBody.querySelectorAll(".role-check:checked")).map(
      (c) => c.dataset.badge
    );
    await supabase.from("guests").update({ badge_ids: selectedBadgeIds }).eq("id", guest.id);
    toast("Cambios guardados.");
    await refreshAndRerenderInvitados();
    closeGuestModal();
  });
}

function closeGuestModal() {
  els.guestModal.classList.remove("show");
  els.guestModalBody.innerHTML = "";
}
els.guestModalClose.addEventListener("click", closeGuestModal);
els.guestModal.addEventListener("click", (e) => {
  if (e.target === els.guestModal) closeGuestModal();
});

async function refreshAndRerenderInvitados() {
  await loadAll();
  renderInvitadosStats();
  renderGuestsTable();
  renderRanking();
  renderLinks();
}

// ---------------------------------------------------------------------------
// Galería
// ---------------------------------------------------------------------------

function renderGallery() {
  const grid = document.getElementById("gallery-grid");
  const photos = db.submissions.filter((s) => s.photo_url);
  if (photos.length === 0) {
    grid.innerHTML = `<p class="panel-sub">Todavía no hay fotos subidas.</p>`;
  } else {
    grid.innerHTML = photos
      .map((s) => {
        const guest = db.guests.find((g) => g.id === s.guest_id);
        const challenge = db.challenges.find((c) => c.id === s.challenge_id);
        const media =
          s.media_type === "video"
            ? `<video src="${s.photo_url}" muted playsinline preload="metadata" controls></video>`
            : `<img src="${s.photo_url}" alt="" loading="lazy" />`;
        return `
        <div class="gallery-item ${s.is_hidden ? "hidden-item" : ""}" data-id="${s.id}">
          ${media}
          <div class="gallery-meta">
            <div class="gallery-guest">${escapeHtml(guest?.first_name || "—")}</div>
            <div class="gallery-challenge">${escapeHtml(challenge?.title || "")}</div>
            <button class="icon-btn toggle-hide-btn" style="width:100%">${s.is_hidden ? "Mostrar" : "Ocultar"}</button>
          </div>
        </div>
      `;
      })
      .join("");

    grid.querySelectorAll(".toggle-hide-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const item = btn.closest(".gallery-item");
        const id = item.dataset.id;
        const sub = db.submissions.find((s) => s.id === id);
        const { error } = await supabase.from("submissions").update({ is_hidden: !sub.is_hidden }).eq("id", id);
        if (error) return toast("No se pudo actualizar.", true);
        sub.is_hidden = !sub.is_hidden;
        renderGallery();
      });
    });
  }

  renderComments();
  renderWishes();
}

/** Mensajes/deseos de texto (reto "Déjanos un mensaje") — se guardan en
 * submissions.text_content, sin photo_url. A propósito nunca aparecen en
 * la galería pública ni en get_public_gallery(); esta es la única vista
 * para leerlos. */
function renderWishes() {
  const tbody = document.getElementById("wishes-tbody");
  if (!tbody) return;
  const wishes = db.submissions
    .filter((s) => s.text_content && !s.photo_url)
    .slice()
    .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  if (wishes.length === 0) {
    tbody.innerHTML = `<tr><td colspan="3" class="panel-sub">Todavía no hay mensajes.</td></tr>`;
    return;
  }
  tbody.innerHTML = wishes
    .map((s) => {
      const guest = db.guests.find((g) => g.id === s.guest_id);
      const time = new Date(s.created_at).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" });
      return `
      <tr>
        <td>${escapeHtml(guest?.first_name || "—")}</td>
        <td>${escapeHtml(s.text_content)}</td>
        <td>${time}</td>
      </tr>
    `;
    })
    .join("");
}

function renderComments() {
  const tbody = document.getElementById("comments-tbody");
  if (!tbody) return;
  if (db.comments.length === 0) {
    tbody.innerHTML = `<tr><td colspan="4" class="panel-sub">Todavía no hay comentarios.</td></tr>`;
    return;
  }
  tbody.innerHTML = db.comments
    .map((c) => {
      const commenter = db.guests.find((g) => g.id === c.guest_id);
      const sub = db.submissions.find((s) => s.id === c.submission_id);
      const photoOwner = sub ? db.guests.find((g) => g.id === sub.guest_id) : null;
      const challenge = sub ? db.challenges.find((ch) => ch.id === sub.challenge_id) : null;
      const photoLabel = photoOwner
        ? `${escapeHtml(photoOwner.first_name)}${challenge ? ` · ${escapeHtml(challenge.title)}` : ""}`
        : "—";
      return `
      <tr class="${c.is_hidden ? "hidden-item" : ""}" data-id="${c.id}">
        <td>${escapeHtml(commenter?.first_name || "—")}</td>
        <td>${photoLabel}</td>
        <td>${escapeHtml(c.text)}</td>
        <td><button class="icon-btn toggle-hide-comment-btn">${c.is_hidden ? "Mostrar" : "Ocultar"}</button></td>
      </tr>
    `;
    })
    .join("");

  tbody.querySelectorAll(".toggle-hide-comment-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const row = btn.closest("tr");
      const id = row.dataset.id;
      const comment = db.comments.find((c) => c.id === id);
      const { error } = await supabase.from("comments").update({ is_hidden: !comment.is_hidden }).eq("id", id);
      if (error) return toast("No se pudo actualizar.", true);
      comment.is_hidden = !comment.is_hidden;
      renderComments();
    });
  });
}

// ---------------------------------------------------------------------------
// Finalización — ranking + cronómetro
// ---------------------------------------------------------------------------

function renderRanking() {
  // Misma clasificación que el podio en vivo (podio-state.js → buildRanking):
  // más estampillas primero; a igual cantidad, gana quien obtuvo la última antes.
  const now = Date.now();
  const ended = competitionPhase(db.appConfig, now) === "ended";
  const ranked = buildRanking({ guests: db.guests, submissions: db.submissions, challenges: db.challenges, config: db.appConfig, now }).filter((r) => r.count > 0);
  const total = scoringChallenges(db.challenges).length;

  const tbody = document.getElementById("ranking-tbody");
  if (ranked.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="panel-sub">Nadie tiene estampillas todavía.</td></tr>`;
    return;
  }
  tbody.innerHTML = ranked
    .map((r, i) => {
      const rank = i + 1;
      const rankBadge =
        rank === 1
          ? `<span class="badge badge-rank1">${ended ? "🏅 Ganador" : "Líder"}</span>`
          : `<span class="badge badge-count">#${rank}</span>`;
      // Precisión completa del servidor (microsegundos), sin redondear.
      const micro = String(r.lastKey % 1000000).padStart(6, "0");
      const time = new Date(Math.floor(r.lastKey / 1000)).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "medium" });
      return `<tr><td>${rankBadge}</td><td>${escapeHtml(r.g.first_name)}</td><td>${escapeHtml(r.g.code)}</td><td>${r.count}/${total}</td><td>${time}.${micro}</td></tr>`;
    })
    .join("");
}

// ---------------------------------------------------------------------------
// Activación de retos 3-10 (RSVP y menú siempre quedan activos aparte)
// ---------------------------------------------------------------------------

function challengesEffectiveUnlocked(c) {
  if (!c) return false;
  if (c.challenges_unlocked) return true;
  return Boolean(c.challenges_unlock_at) && new Date(c.challenges_unlock_at).getTime() <= Date.now();
}

// Colombia (America/Bogota) no usa horario de verano: UTC-5 fijo, así que
// alcanza con anexar ese offset directo en vez de una librería de zonas horarias.
function bogotaLocalToUtcIso(localValue) {
  return new Date(`${localValue}:00-05:00`).toISOString();
}

function utcIsoToBogotaLocal(isoString) {
  if (!isoString) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(new Date(isoString));
  const get = (type) => parts.find((p) => p.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

function renderChallengeGate() {
  const c = db.appConfig;
  document.getElementById("challenges-toggle").checked = Boolean(c?.challenges_unlocked);
  document.getElementById("challenges-schedule").value = utcIsoToBogotaLocal(c?.challenges_unlock_at);

  const statusEl = document.getElementById("challenges-status");
  const scheduleLabel = c?.challenges_unlock_at
    ? new Date(c.challenges_unlock_at).toLocaleString("es-CO", { timeZone: "America/Bogota", dateStyle: "long", timeStyle: "short" })
    : null;

  if (c?.challenges_unlocked) {
    statusEl.textContent = "✅ Activados manualmente ahora mismo.";
  } else if (challengesEffectiveUnlocked(c)) {
    statusEl.textContent = `✅ Se activaron automáticamente el ${scheduleLabel} (hora Colombia).`;
  } else if (scheduleLabel) {
    statusEl.textContent = `⏳ Programados para activarse el ${scheduleLabel} (hora Colombia).`;
  } else {
    statusEl.textContent = "🔒 Bloqueados — actívalos manualmente o programa una fecha.";
  }
}

document.getElementById("challenges-toggle").addEventListener("change", async (e) => {
  const { error } = await supabase.from("app_config").update({ challenges_unlocked: e.target.checked }).eq("id", true);
  if (error) {
    toast("No se pudo actualizar.", true);
    e.target.checked = !e.target.checked;
    return;
  }
  toast(e.target.checked ? "Retos activados." : "Retos desactivados.");
  await loadAll();
  renderChallengeGate();
});

document.getElementById("challenges-save-schedule").addEventListener("click", async () => {
  const value = document.getElementById("challenges-schedule").value;
  if (!value) return toast("Elige una fecha y hora.", true);
  const { error } = await supabase
    .from("app_config")
    .update({ challenges_unlock_at: bogotaLocalToUtcIso(value) })
    .eq("id", true);
  if (error) return toast("No se pudo guardar la fecha.", true);
  toast("Fecha programada guardada.");
  await loadAll();
  renderChallengeGate();
});

document.getElementById("challenges-clear-schedule").addEventListener("click", async () => {
  const { error } = await supabase.from("app_config").update({ challenges_unlock_at: null }).eq("id", true);
  if (error) return toast("No se pudo quitar la fecha.", true);
  toast("Fecha programada eliminada.");
  await loadAll();
  renderChallengeGate();
});

let timerInterval = null;

function computeDeadline() {
  const c = db.appConfig;
  if (!c?.challenge_started_at) return null;
  const start = new Date(c.challenge_started_at).getTime();
  const durationMs = (c.challenge_duration_minutes || 0) * 60000;
  const extraMs = (c.challenge_extra_seconds || 0) * 1000;
  return start + durationMs + extraMs;
}

// ---------------------------------------------------------------------------
// Premiación en vivo (misma lógica y mismos controles que la pantalla del podio)
// ---------------------------------------------------------------------------

const presentation = bindPresentationControls({
  supabase,
  getConfig: () => db.appConfig,
  buttons: {
    results: document.getElementById("pres-results"),
    reveal: document.getElementById("pres-reveal"),
    repeat: document.getElementById("pres-repeat"),
    reset: document.getElementById("pres-reset"),
  },
  statusEl: document.getElementById("presentation-status"),
  toast,
  onChange: async () => {
    await loadAll();
    renderPresentation();
  },
});

let presentationTimer = 0;
function renderPresentation() {
  const view = deriveView({
    guests: db.guests,
    submissions: db.submissions,
    challenges: db.challenges,
    config: db.appConfig,
    loaded: true,
    ...stageClock(db.appConfig),
  });
  presentation.sync(view);
  renderRanking();
  // Cuando la secuencia termina por tiempo, los botones se actualizan solos.
  clearTimeout(presentationTimer);
  if (view.sequence && !view.sequence.done && view.sequence.endsAt != null) {
    presentationTimer = setTimeout(renderPresentation, Math.max(300, view.sequence.endsAt - Date.now() + 250));
  }
}

function renderTimer() {
  const c = db.appConfig;
  renderPresentation();
  document.getElementById("timer-duration").value = c?.challenge_duration_minutes ?? 15;

  const statusEl = document.getElementById("timer-status");
  const display = document.getElementById("timer-display");

  if (timerInterval) clearInterval(timerInterval);

  if (!c?.challenge_started_at) {
    statusEl.textContent = "Sin iniciar.";
    display.textContent = "--:--:--";
    return;
  }
  if (c.challenge_paused_at) {
    statusEl.textContent = "Pausado.";
  } else {
    statusEl.textContent = "En curso.";
  }

  function tick() {
    const deadline = computeDeadline();
    const now = c.challenge_paused_at ? new Date(c.challenge_paused_at).getTime() : Date.now();
    let remaining = Math.max(0, deadline - now);
    const h = String(Math.floor(remaining / 3600000)).padStart(2, "0");
    const m = String(Math.floor((remaining % 3600000) / 60000)).padStart(2, "0");
    const s = String(Math.floor((remaining % 60000) / 1000)).padStart(2, "0");
    display.textContent = `${h}:${m}:${s}`;
    if (remaining <= 0 && !c.challenge_paused_at) {
      statusEl.textContent = "Tiempo terminado.";
      clearInterval(timerInterval);
      renderPresentation();
    }
  }
  tick();
  if (!c.challenge_paused_at) timerInterval = setInterval(tick, 1000);
}

document.getElementById("timer-start").addEventListener("click", async () => {
  const duration = parseInt(document.getElementById("timer-duration").value, 10) || 15;
  const { error } = await supabase
    .from("app_config")
    .update({
      challenge_duration_minutes: duration,
      challenge_started_at: new Date().toISOString(),
      challenge_paused_at: null,
      challenge_extra_seconds: 0,
    })
    .eq("id", true);
  if (error) return toast("No se pudo iniciar.", true);
  // Nueva ronda: la presentación vuelve a "competencia". Es un paso aparte y
  // opcional (si todavía no se corrió el SQL 0018, simplemente se ignora).
  await supabase.from("app_config").update({ podium_stage: "competing" }).eq("id", true);
  toast("Cronómetro iniciado.");
  await loadAll();
  renderTimer();
});

document.getElementById("timer-pause").addEventListener("click", async () => {
  if (!db.appConfig?.challenge_started_at || db.appConfig.challenge_paused_at) return;
  const { error } = await supabase
    .from("app_config")
    .update({ challenge_paused_at: new Date().toISOString() })
    .eq("id", true);
  if (error) return toast("No se pudo pausar.", true);
  await loadAll();
  renderTimer();
});

document.getElementById("timer-resume").addEventListener("click", async () => {
  const c = db.appConfig;
  if (!c?.challenge_paused_at) return;
  const pausedMs = Date.now() - new Date(c.challenge_paused_at).getTime();
  const addedSeconds = Math.round(pausedMs / 1000);
  const { error } = await supabase
    .from("app_config")
    .update({
      challenge_paused_at: null,
      challenge_extra_seconds: (c.challenge_extra_seconds || 0) + addedSeconds,
    })
    .eq("id", true);
  if (error) return toast("No se pudo reanudar.", true);
  toast("Cronómetro reanudado.");
  await loadAll();
  renderTimer();
});

document.getElementById("timer-extend-btn").addEventListener("click", async () => {
  const mins = parseInt(document.getElementById("timer-extend").value, 10) || 0;
  if (!mins) return;
  const c = db.appConfig;
  const { error } = await supabase
    .from("app_config")
    .update({ challenge_extra_seconds: (c.challenge_extra_seconds || 0) + mins * 60 })
    .eq("id", true);
  if (error) return toast("No se pudo extender.", true);
  toast(`+${mins} min agregados.`);
  await loadAll();
  renderTimer();
});

// ---------------------------------------------------------------------------
// Roles
// ---------------------------------------------------------------------------

function slugify(label) {
  return label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function renderRoles() {
  const tbody = document.getElementById("roles-tbody");
  tbody.innerHTML = db.badges
    .map((b) => {
      const file = b.icon_url ? b.icon_url.split("/").pop() : `role-${slugify(b.label)}.svg`;
      return `
      <tr data-id="${b.id}">
        <td><img src="${storageUrl(b.icon_url)}" alt="" style="width:32px;height:32px;object-fit:contain;" onerror="this.style.visibility='hidden'" /></td>
        <td>${escapeHtml(b.label)}</td>
        <td><code>${escapeHtml(file)}</code></td>
        <td>
          <label class="checkbox-row" style="padding:0;">
            <input type="checkbox" class="active-check" ${b.is_active ? "checked" : ""} />
          </label>
        </td>
        <td><button class="icon-btn danger delete-role-btn">Eliminar</button></td>
      </tr>
    `;
    })
    .join("");

  tbody.querySelectorAll(".active-check").forEach((cb) => {
    cb.addEventListener("change", async () => {
      const id = cb.closest("tr").dataset.id;
      await supabase.from("special_badges").update({ is_active: cb.checked }).eq("id", id);
      toast("Actualizado.");
      await loadAll();
    });
  });
  tbody.querySelectorAll(".delete-role-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.closest("tr").dataset.id;
      const badge = db.badges.find((b) => b.id === id);
      if (!confirm(`¿Eliminar el rol "${badge.label}"? Se quitará de todos los invitados que lo tengan.`)) return;
      await supabase.from("special_badges").delete().eq("id", id);
      for (const g of db.guests) {
        if ((g.badge_ids || []).includes(id)) {
          await supabase
            .from("guests")
            .update({ badge_ids: g.badge_ids.filter((x) => x !== id) })
            .eq("id", g.id);
        }
      }
      toast("Rol eliminado.");
      await refreshAndRerenderInvitados();
      renderRoles();
    });
  });
}

document.getElementById("new-role-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const input = document.getElementById("new-role-label");
  const label = input.value.trim();
  if (!label) return;
  const iconUrl = `stamps/role-${slugify(label)}.svg`;
  const sortOrder = db.badges.length + 1;
  const { error } = await supabase.from("special_badges").insert({ label, icon_url: iconUrl, sort_order: sortOrder });
  if (error) return toast("No se pudo crear (¿ya existe ese nombre?).", true);
  input.value = "";
  toast("Rol creado. Recuerda subir su ícono a Storage.");
  await loadAll();
  renderRoles();
});

// ---------------------------------------------------------------------------
// Enlaces
// ---------------------------------------------------------------------------

function guestUrl(code) {
  // Resolved against the current page (served from /admin/) rather than
  // window.location.origin, so this keeps working under a GitHub Pages
  // project subpath (e.g. /natiyleo/admin/), not just at a domain root.
  return new URL(`../invitacion/pasaporte.html?c=${encodeURIComponent(code)}`, window.location.href).href;
}

function siteUrl() {
  return new URL("../", window.location.href).href;
}

function whatsappMessage(guest) {
  const site = siteUrl();
  const passport = guestUrl(guest.code);
  return `🤍¡Hola, ${guest.first_name}! 🤍

¡Ya falta poco! Te compartimos dos enlaces importantes para nuestra boda:

💌 *Información general:* aquí encuentras ubicación, horarios y todos los detalles:
${site}

📷 *Tu Pasaporte de Boda:* confirma tu asistencia, elige tu proteína y úsalo el día de la boda para completar algunos retos:
${passport}

*Tu código:* ${guest.code}

Nos emociona muchísimo celebrar contigo.
Nati & Leo 💙`;
}

function renderLinks() {
  const tbody = document.getElementById("links-tbody");
  tbody.innerHTML = db.guests
    .map(
      (g) => `
      <tr data-id="${g.id}">
        <td>${escapeHtml(g.first_name)}</td>
        <td>${escapeHtml(g.code)}</td>
        <td style="max-width:260px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${guestUrl(g.code)}</td>
        <td><button class="icon-btn copy-link-btn">Copiar mensaje</button></td>
        <td style="text-align:center;"><input type="checkbox" class="sent-check" data-field="invitation_sent" style="width:20px; height:20px; margin:0;" ${g.invitation_sent ? "checked" : ""} /></td>
        <td style="text-align:center;"><input type="checkbox" class="sent-check" data-field="reminder_sent" style="width:20px; height:20px; margin:0;" ${g.reminder_sent ? "checked" : ""} /></td>
      </tr>
    `
    )
    .join("");

  tbody.querySelectorAll(".copy-link-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.closest("tr").dataset.id;
      const guest = db.guests.find((g) => g.id === id);
      await navigator.clipboard.writeText(whatsappMessage(guest));
      toast("Mensaje copiado.");
    });
  });

  // Casillas "Invitación"/"Recordatorio": marca manual, solo para llevar
  // control de a quién ya le escribieron — no dispara ningún envío.
  tbody.querySelectorAll(".sent-check").forEach((checkbox) => {
    checkbox.addEventListener("change", async () => {
      const id = checkbox.closest("tr").dataset.id;
      const field = checkbox.dataset.field;
      const value = checkbox.checked;
      const { error } = await supabase.from("guests").update({ [field]: value }).eq("id", id);
      if (error) {
        checkbox.checked = !value;
        return toast("No se pudo guardar.", true);
      }
      const guest = db.guests.find((g) => g.id === id);
      guest[field] = value;
    });
  });
}

document.getElementById("export-csv").addEventListener("click", () => {
  const rows = [["Nombre", "Código", "Menú", "Restricciones"]];
  db.guests.forEach((g) => rows.push([g.first_name, g.code, menuLabel(g.menu_choice), g.dietary_notes || ""]));
  const escapeCell = (v) => `"${String(v).replace(/"/g, '""')}"`;
  // ";" en vez de "," — el hint "sep=," no lo respetan todas las versiones
  // de Excel/Sheets, mientras que ";" es el separador que Excel en
  // configuración regional en español reconoce de forma nativa (esa misma
  // configuración usa "," como separador decimal, por eso no usa la coma
  // para delimitar columnas). El BOM al inicio es para que tildes/ñ no
  // salgan corruptas en Excel.
  const csv = rows.map((r) => r.map(escapeCell).join(";")).join("\r\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "conteo-menu.csv";
  link.click();
});

// ---------------------------------------------------------------------------
// Exportar recuerdo
// ---------------------------------------------------------------------------

const COMBINING_MARKS_RE = new RegExp("[̀-ͯ]", "g");

function sanitizeFilename(s) {
  const clean = (s || "")
    .normalize("NFKD")
    .replace(COMBINING_MARKS_RE, "") // quita tildes, máxima compatibilidad al descomprimir
    .replace(/[\\/:*?"<>|]/g, "")
    .trim();
  return clean.slice(0, 80) || "sin-nombre";
}

function extensionFromUrl(url, mediaType) {
  const match = /\.([a-zA-Z0-9]+)(?:\?.*)?$/.exec(url || "");
  if (match) return match[1].toLowerCase();
  return mediaType === "video" ? "mp4" : "jpg";
}

els.exportZipBtn?.addEventListener("click", async () => {
  const btn = els.exportZipBtn;
  const originalText = btn.textContent;
  const items = db.submissions.filter((s) => s.photo_url && !s.is_hidden);

  if (items.length === 0) {
    toast("Todavía no hay fotos ni videos para exportar.", true);
    return;
  }

  btn.disabled = true;
  try {
    const { zipSync, strToU8 } = await import("https://esm.sh/fflate@0.8.2");

    const files = {};
    const usedNames = new Set();
    const summaryLines = [
      "Pasaporte de Boda — Nati & Leo",
      `Recuerdo exportado el ${new Date().toLocaleString("es-CO")}`,
      "",
    ];

    const challengesInUse = db.challenges.filter((c) => items.some((s) => s.challenge_id === c.id));

    let done = 0;
    for (const challenge of challengesInUse) {
      const folder = sanitizeFilename(challenge.title);
      summaryLines.push(`=== ${challenge.title} ===`, "");

      const challengeItems = items.filter((s) => s.challenge_id === challenge.id);
      for (const sub of challengeItems) {
        const guest = db.guests.find((g) => g.id === sub.guest_id);
        const guestName = guest?.first_name || "Invitado";
        const ext = extensionFromUrl(sub.photo_url, sub.media_type);

        const base = sanitizeFilename(guestName);
        let fileName = `${base}.${ext}`;
        let n = 2;
        while (usedNames.has(`${folder}/${fileName}`)) {
          fileName = `${base}-${n}.${ext}`;
          n++;
        }
        usedNames.add(`${folder}/${fileName}`);

        btn.textContent = `Descargando ${done + 1}/${items.length}…`;
        const res = await fetch(sub.photo_url);
        if (!res.ok) throw new Error(`no se pudo descargar ${sub.photo_url}`);
        files[`${folder}/${fileName}`] = new Uint8Array(await res.arrayBuffer());
        done++;

        const reactionsHere = db.reactions.filter((r) => r.submission_id === sub.id);
        const reactionCounts = reactionsHere.reduce((acc, r) => {
          acc[r.emoji] = (acc[r.emoji] || 0) + 1;
          return acc;
        }, {});
        const reactionSummary = Object.entries(reactionCounts)
          .map(([emoji, count]) => `${emoji} ${count}`)
          .join("  ") || "sin reacciones";

        const commentsHere = db.comments.filter((c) => c.submission_id === sub.id && !c.is_hidden);

        summaryLines.push(
          `- ${fileName} — ${guestName}${sub.media_type === "video" ? ` (video, ${sub.duration_seconds || 0}s)` : ""}`,
          `  Reacciones: ${reactionSummary}`
        );
        if (commentsHere.length) {
          summaryLines.push("  Comentarios:");
          commentsHere.forEach((c) => {
            const commenter = db.guests.find((g) => g.id === c.guest_id);
            summaryLines.push(`    · ${commenter?.first_name || "Invitado"}: ${c.text}`);
          });
        } else {
          summaryLines.push("  Comentarios: ninguno");
        }
        summaryLines.push("");
      }
    }

    files["comentarios-y-reacciones.txt"] = strToU8(summaryLines.join("\n"));

    btn.textContent = "Comprimiendo…";
    const zipped = zipSync(files, { level: 6 });

    const blob = new Blob([zipped], { type: "application/zip" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `pasaporte-boda-recuerdo-${new Date().toISOString().slice(0, 10)}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);

    toast("¡Listo! Se descargó el ZIP.");
  } catch (err) {
    console.error(err);
    toast("No se pudo generar el ZIP. Intenta de nuevo.", true);
  } finally {
    btn.disabled = false;
    btn.textContent = originalText;
  }
});

// ---------------------------------------------------------------------------
// boot
// ---------------------------------------------------------------------------

async function boot() {
  await loadAll();
  els.loginScreen.style.display = "none";
  els.shell.classList.add("show");
  renderInvitadosStats();
  renderGuestsTable();
  renderGallery();
  renderRanking();
  renderChallengeGate();
  renderTimer();
  renderRoles();
  renderLinks();
}

(async function init() {
  const { data } = await supabase.auth.getSession();
  if (data?.session) {
    await boot();
  }
})();
