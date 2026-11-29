// Pasaporte de Boda — Nati & Leo — Escenario del podio (render + animación).
//
// Recibe una "vista" ya derivada (podio-state.js → deriveView) y la dibuja.
// No conoce Supabase, reglas ni cronómetro.
//
// Principios:
//  · Cada participante es un "conjunto" (avatar + mesa + nombre + estampillas +
//    plataforma 3D) con clave estable = id del participante, nunca el índice de
//    su posición. El DOM de un conjunto se crea una vez y se reutiliza.
//  · Todo movimiento usa transform/opacity. Cada cambio de posición arranca
//    desde el estado visual ACTUAL (se lee la matriz computada), así que una
//    actualización que llega a mitad de una animación redirige el movimiento en
//    vez de encolar animaciones obsoletas.
//  · Si los datos no cambian, no se anima nada.
//  · Capas independientes: movimiento del conjunto · transformación de la
//    plataforma (CSS) · contenedor del avatar · información (conteo/+N) ·
//    iluminación ambiental · celebración final.

import { createAvatar, hashString } from "./avatar.js";
import { SEQUENCE } from "./podio-sequence.js";
import { MESSAGES } from "./podio-state.js";
import { createAmbient, createConfetti } from "./podio-fx.js";

// Geometría en "unidades" (rem). La pantalla escala con la ventana (podio.css).
const SLOT_W = 21.5;
const SLOT_GAP = 3;
const PLAT_H = { 1: 13, 2: 9.6, 3: 7.4 };
const HERO_PLAT_H = 8.5; // altura visible de la plataforma en la pantalla final
const SLOT_COL = { 1: 1, 2: 0, 3: 2 }; // columna visual: 2º izquierda · 1º centro · 3º derecha

// Curva con ligera "inercia" (sobrepasa un poco y asienta) para el movimiento.
const EASE_MOVE = "cubic-bezier(.22, 1.14, .36, 1)";
const EASE_SOFT = "cubic-bezier(.4, 0, .2, 1)";

const AMBIENT_INTENSITY = { dim: 0.3, expect: 0.45, activate: 0.6, dynamic: 0.7, pause: 0.22, dramatic: 0.12, celebrate: 0.55 };

const LETTERS = "abcdefghijklmnopqrstuvxyz";

/** Nombre enmascarado y ESTABLE por participante. No deriva del nombre real ni
 * de su largo: el nombre verdadero no existe en el DOM antes de la revelación. */
function maskFor(id) {
  let h = hashString(`mask:${id}`);
  const word = (n) => {
    let s = "";
    for (let i = 0; i < n; i++) {
      h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
      s += LETTERS[h % LETTERS.length];
    }
    return s[0].toUpperCase() + s.slice(1);
  };
  const a = 5 + (h % 4);
  const b = 4 + ((h >>> 3) % 4);
  return `${word(a)} ${word(b)}`;
}

function platLayers(rank) {
  return `
    <i class="plat-layer" data-for="empty"></i>
    <i class="plat-layer" data-for="1"></i>
    <i class="plat-layer" data-for="2"></i>
    <i class="plat-layer" data-for="3"></i>
    <i class="plat-top"></i><i class="plat-edge"></i><i class="plat-accent"></i><i class="plat-sheen"></i>
    <div class="plat-num"><span class="roll"><span class="roll-i">${rank}</span></span></div>`;
}

export function createStage(root, { screenEl = null, titleEl = null, subEl = null, reducedMotion = false } = {}) {
  root.innerHTML = `
    <div class="stg-bg" aria-hidden="true">
      <i class="stg-ground"></i>
    </div>
    <canvas class="fx fx-ambient" aria-hidden="true"></canvas>
    <div class="stg-scene">
      <div class="stg-slots"></div>
      <div class="stg-ens-layer"></div>
    </div>
    <canvas class="fx fx-confetti" aria-hidden="true"></canvas>`;

  const scene = root.querySelector(".stg-scene");
  const slotsEl = root.querySelector(".stg-slots");
  const ensLayer = root.querySelector(".stg-ens-layer");
  const confettiCanvas = root.querySelector(".fx-confetti");
  const ambient = createAmbient(root.querySelector(".fx-ambient"), { reducedMotion });
  const confetti = createConfetti(confettiCanvas, { reducedMotion });

  const state = {
    view: null,
    ens: new Map(),
    mode: "normal", // normal | reveal-a | reveal-b | reveal-c | final
    token: 0,
    timers: [],
    revealPlaying: false,
    seqKey: null, // presentación en curso o ya mostrada (evita reiniciarla con cada actualización de datos)
    nonce: null,
    lighting: null,
    msgKey: null,
    u: 16,
  };

  // --- plataformas vacías (siempre presentes: el escenario nunca está vacío) ---
  const slots = {};
  for (const rank of [2, 1, 3]) {
    const el = document.createElement("div");
    el.className = "slot";
    el.dataset.rank = String(rank);
    el.style.width = `${SLOT_W}rem`;
    el.innerHTML = `
      <div class="slot-marker" aria-hidden="true"><i class="medal"></i></div>
      <i class="slot-shadow"></i>
      <div class="plat is-slot" data-tone="${rank}" style="height:${PLAT_H[rank]}rem">${platLayers(rank)}</div>`;
    slotsEl.appendChild(el);
    slots[rank] = el;
  }

  // ---------------------------------------------------------------------
  // Utilidades
  // ---------------------------------------------------------------------

  const unit = () => (state.u = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
  const sceneW = () => scene.clientWidth;
  const slotLeft = (rank) => sceneW() / 2 + (SLOT_COL[rank] - 1) * (SLOT_W + SLOT_GAP) * unit() - (SLOT_W * unit()) / 2;
  const toTransform = (t) => `translate3d(${t.x}px, ${t.y}px, 0) scale(${t.s})`;

  function positionSlots() {
    for (const rank of [1, 2, 3]) slots[rank].style.left = `${slotLeft(rank)}px`;
  }

  function readVisual(el) {
    const cs = getComputedStyle(el);
    const m = cs.transform && cs.transform !== "none" ? new DOMMatrixReadOnly(cs.transform) : new DOMMatrixReadOnly();
    return { x: m.m41, y: m.m42, s: m.a, o: parseFloat(cs.opacity) };
  }

  const pulse = (el, keyframes, opts) => {
    if (!reducedMotion && el) el.animate(keyframes, opts);
  };

  /** Intercambia el texto con un desplazamiento vertical (conteo, número de puesto). */
  function roll(el, text, dir = -1, duration = 420) {
    if (!el) return;
    el.querySelectorAll(".roll-i.is-old").forEach((n) => n.remove());
    const cur = el.querySelector(".roll-i");
    if (cur && cur.textContent === text) return;
    const next = document.createElement("span");
    next.className = "roll-i";
    next.textContent = text;
    if (!cur || reducedMotion) {
      el.replaceChildren(next);
      return;
    }
    cur.classList.add("is-old");
    el.appendChild(next);
    cur
      .animate([{ transform: "translateY(0)", opacity: 1 }, { transform: `translateY(${dir * 70}%)`, opacity: 0 }], {
        duration,
        easing: EASE_SOFT,
        fill: "forwards",
      })
      .finished.then(() => cur.remove())
      .catch(() => {});
    next.animate([{ transform: `translateY(${-dir * 70}%)`, opacity: 0 }, { transform: "translateY(0)", opacity: 1 }], {
      duration,
      easing: EASE_SOFT,
    });
  }

  // ---------------------------------------------------------------------
  // Mensaje inferior + iluminación
  // ---------------------------------------------------------------------

  function swapText(el, text) {
    if (!el) return;
    el.getAnimations().forEach((a) => a.cancel());
    if (reducedMotion || !el.textContent || !text) {
      el.textContent = text;
      if (text && !reducedMotion) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: EASE_SOFT });
      return;
    }
    const out = el.animate([{ opacity: 1, transform: "translateY(0)" }, { opacity: 0, transform: "translateY(-.6rem)" }], {
      duration: 260,
      easing: EASE_SOFT,
      fill: "forwards",
    });
    out.finished
      .then(() => {
        el.textContent = text;
        out.cancel();
        el.animate([{ opacity: 0, transform: "translateY(.6rem)" }, { opacity: 1, transform: "translateY(0)" }], {
          duration: 460,
          easing: EASE_SOFT,
        });
      })
      .catch(() => {});
  }

  function setMessage(msg) {
    const key = `${msg.title}|${msg.sub}`;
    if (state.msgKey === key) return;
    state.msgKey = key;
    swapText(titleEl, msg.title);
    swapText(subEl, msg.sub);
  }

  function setLighting(name) {
    if (state.lighting === name) return;
    state.lighting = name;
    root.dataset.lighting = name;
    if (screenEl) screenEl.dataset.lighting = name;
    ambient.setIntensity(AMBIENT_INTENSITY[name] ?? 0.4);
  }

  // ---------------------------------------------------------------------
  // Conjuntos (participante + plataforma)
  // ---------------------------------------------------------------------

  function createEns(c) {
    const avatar = createAvatar(c.id);
    const el = document.createElement("div");
    el.className = "ens";
    el.dataset.rank = String(c.rank);
    el.style.width = `${SLOT_W}rem`;
    el.innerHTML = `
      <div class="ens-info">
        <div class="ens-avatar"></div>
        <div class="ens-table"></div>
        <div class="ens-name" aria-label="Nombre oculto hasta la revelación"><span class="name-mask" aria-hidden="true"></span></div>
        <div class="ens-count">
          <div class="cnt-line"><span class="cnt-num roll"></span><span class="cnt-total"></span><span class="cnt-of">estampillas</span></div>
          <div class="cnt-seg" aria-hidden="true"></div>
        </div>
      </div>
      <div class="plat" data-tone="${c.rank}">${platLayers(c.rank)}</div>`;
    const ens = {
      id: c.id,
      el,
      rank: c.rank,
      count: c.count,
      total: c.total,
      name: c.name,
      isWinner: c.isWinner,
      avatar,
      leaving: false,
      nameRevealed: false,
      anim: null,
      leaveTimer: 0,
      avatarTimer: 0,
      refs: {
        avatarWrap: el.querySelector(".ens-avatar"),
        table: el.querySelector(".ens-table"),
        name: el.querySelector(".ens-name"),
        mask: el.querySelector(".name-mask"),
        count: el.querySelector(".ens-count"),
        num: el.querySelector(".cnt-num"),
        total: el.querySelector(".cnt-total"),
        seg: el.querySelector(".cnt-seg"),
        plat: el.querySelector(".plat"),
        accent: el.querySelector(".plat-accent"),
        platNum: el.querySelector(".plat-num .roll"),
      },
    };
    ens.refs.avatarWrap.appendChild(avatar.el);
    ens.refs.mask.textContent = maskFor(c.id);
    ens.refs.table.textContent = c.table != null ? `Mesa ${c.table}` : "Sin mesa";
    roll(ens.refs.num, String(c.count));
    ens.refs.total.textContent = `/${c.total}`;
    ens.refs.count.setAttribute("aria-label", `${c.count} de ${c.total} estampillas`);
    setProgress(ens);
    return ens;
  }

  function targetFor(ens) {
    const u = unit();
    const rank = ens.rank;
    const mode = state.mode;
    let x = slotLeft(rank);
    let y = (PLAT_H[1] - PLAT_H[rank]) * u;
    let s = 1;
    let o = 1;
    if (mode === "reveal-a" || mode === "reveal-b" || mode === "reveal-c") {
      if (!ens.isWinner) {
        x += (rank === 2 ? -1 : 1) * 5 * u;
        s = 0.8;
        o = 0.38;
      } else if (mode !== "reveal-a") {
        y -= 0.5 * u;
        s = 1.03;
      }
    } else if (mode === "final") {
      if (!ens.isWinner) {
        x += (rank === 2 ? -1 : 1) * 8 * u;
        s = 0.7;
        o = 0;
      } else {
        x = slotLeft(1);
        y = (PLAT_H[1] - HERO_PLAT_H) * u;
      }
    }
    return { x, y, s, o };
  }

  function moveTo(ens, t, { duration = 1000, easing = EASE_MOVE, lift = 0, instant = false } = {}) {
    const el = ens.el;
    const target = toTransform(t);
    if (instant || reducedMotion || duration <= 0) {
      ens.anim?.cancel();
      ens.anim = null;
      el.style.transform = target;
      el.style.opacity = String(t.o);
      return;
    }
    const from = readVisual(el);
    el.style.transform = target;
    el.style.opacity = String(t.o);
    const same =
      Math.abs(from.x - t.x) < 0.5 && Math.abs(from.y - t.y) < 0.5 && Math.abs(from.s - t.s) < 0.002 && Math.abs(from.o - t.o) < 0.01;
    if (same) {
      ens.anim?.cancel();
      ens.anim = null;
      return;
    }
    const u = state.u;
    const kf = [{ transform: `translate3d(${from.x}px, ${from.y}px, 0) scale(${from.s})`, opacity: from.o }];
    if (lift) {
      kf.push({
        transform: `translate3d(${(from.x + t.x) / 2}px, ${(from.y + t.y) / 2 - lift * u}px, 0) scale(${(from.s + t.s) / 2 + (lift > 0 ? 0.045 : -0.03)})`,
        opacity: Math.max(from.o, t.o),
        offset: 0.5,
      });
    }
    kf.push({ transform: target, opacity: t.o });
    ens.anim?.cancel();
    el.style.zIndex = lift > 0 ? "6" : "3";
    ens.anim = el.animate(kf, { duration, easing });
  }

  function relayout(opts = {}) {
    for (const ens of state.ens.values()) {
      if (!ens.leaving) moveTo(ens, targetFor(ens), opts);
    }
  }

  function setAvatarState(ens, avatarState, revertMs = 1800) {
    ens.avatar.setState(avatarState);
    clearTimeout(ens.avatarTimer);
    if (avatarState !== "idle" && avatarState !== "celebrate") {
      ens.avatarTimer = setTimeout(() => ens.avatar.setState("idle"), revertMs);
    }
  }

  /** Destellos ilustrados de cuatro puntas (formas planas, sin brillo ni sombra de color). */
  function sparkle(ens, { count = 3, delay = 0 } = {}) {
    if (reducedMotion) return;
    const host = ens.refs.avatarWrap;
    for (let i = 0; i < count; i++) {
      const sp = document.createElement("i");
      sp.className = "spark";
      sp.dataset.tone = i % 2 ? "ink" : "pink";
      // A los costados del gato (nunca encima del contador).
      const side = i % 2 ? 1 : -1;
      sp.style.left = `${50 + side * (58 + Math.random() * 22)}%`;
      sp.style.top = `${12 + Math.random() * 66}%`;
      sp.style.setProperty("--s", `${(1.3 + Math.random() * 1.1).toFixed(2)}rem`);
      host.appendChild(sp);
      const rot = (Math.random() < 0.5 ? -1 : 1) * (35 + Math.random() * 40);
      sp.animate(
        [
          { opacity: 0, transform: "scale(.2) rotate(0deg)" },
          { opacity: 1, transform: "scale(1) rotate(" + rot / 2 + "deg)", offset: 0.4 },
          { opacity: 0, transform: "scale(.35) rotate(" + rot + "deg)" },
        ],
        { duration: 900 + Math.random() * 500, delay: delay + i * 110, easing: EASE_SOFT, fill: "backwards" },
      ).finished.then(() => sp.remove()).catch(() => sp.remove());
    }
  }

  /** Pulso discreto del filo fucsio de la plataforma (cambio de liderazgo). */
  function accentPulse(ens) {
    pulse(ens.refs.accent, [{ scale: "1 1" }, { scale: "1 2.6", offset: 0.4 }, { scale: "1 1" }], { duration: 1200, easing: EASE_SOFT });
  }

  function setRank(ens, rank, { animate, dir }) {
    ens.rank = rank;
    ens.el.dataset.rank = String(rank);
    ens.refs.plat.dataset.tone = String(rank);
    if (animate) roll(ens.refs.platNum, String(rank), dir);
    else roll(ens.refs.platNum, String(rank));
  }

  /** Un segmento por estampilla disponible; los obtenidos van en fucsia. */
  function setProgress(ens, { animateFrom = null } = {}) {
    const seg = ens.refs.seg;
    while (seg.children.length < ens.total) seg.appendChild(document.createElement("i"));
    while (seg.children.length > ens.total) seg.lastElementChild.remove();
    [...seg.children].forEach((node, i) => {
      node.classList.toggle("is-on", i < ens.count);
      if (animateFrom !== null && i >= animateFrom && i < ens.count) {
        pulse(node, [{ scale: "1 0.4", opacity: 0.5 }, { scale: "1.15 2.2", opacity: 1, offset: 0.5 }, { scale: "1 1", opacity: 1 }], { duration: 750, easing: EASE_SOFT });
      }
    });
  }

  function updateCount(ens, count, total, animate) {
    const delta = count - ens.count;
    ens.count = count;
    ens.total = total;
    ens.refs.total.textContent = `/${total}`;
    ens.refs.count.setAttribute("aria-label", `${count} de ${total} estampillas`);
    setProgress(ens, { animateFrom: animate && delta > 0 ? count - delta : null });
    roll(ens.refs.num, String(count), -1, animate ? 420 : 0);
    if (!animate || delta <= 0) return;
    setAvatarState(ens, "new-stamp", 1200);
    sparkle(ens, { count: 3 });
    if (!reducedMotion) {
      const plus = document.createElement("span");
      plus.className = "cnt-plus";
      plus.textContent = `+${delta}`;
      ens.refs.count.appendChild(plus);
      plus
        .animate(
          [
            { opacity: 0, transform: "translateY(.4rem) scale(.8)" },
            { opacity: 1, transform: "translateY(-.6rem) scale(1)", offset: 0.25 },
            { opacity: 1, transform: "translateY(-1.2rem) scale(1)", offset: 0.7 },
            { opacity: 0, transform: "translateY(-2rem) scale(1)" },
          ],
          { duration: 1700, easing: EASE_SOFT },
        )
        .finished.then(() => plus.remove())
        .catch(() => plus.remove());
    }
  }

  // --- nombre: enmascarado hasta la revelación ---

  function fitName(ens) {
    const el = ens.refs.name.querySelector(".name-real, .name-mask.is-armed");
    if (!el) return;
    el.style.fontSize = "";
    const hero = ens.el.classList.contains("is-hero");
    const max = (hero ? 100 : SLOT_W * 0.96) * unit();
    const w = el.getBoundingClientRect().width;
    if (w > max) el.style.fontSize = `${Math.max(40, (max / w) * 100)}%`;
  }

  /** Prepara la revelación: el texto desenfocado pasa a ser el nombre REAL (todavía
   * ilegible por el desenfoque), de modo que lo que se enfoca después es exactamente
   * lo que se veía borroso. Hasta este momento el DOM solo contiene un texto de relleno. */
  function armName(ens) {
    if (ens.nameRevealed) return;
    const mask = ens.refs.name.querySelector(".name-mask");
    if (!mask || mask.classList.contains("is-armed")) return;
    mask.textContent = ens.name;
    mask.classList.add("is-armed");
    fitName(ens);
  }

  /** Cancela una revelación a medias: vuelve al texto de relleno. */
  function disarmName(ens) {
    if (ens.nameRevealed) return;
    const mask = ens.refs.name.querySelector(".name-mask.is-armed");
    if (!mask) return;
    mask.classList.remove("is-armed");
    mask.style.fontSize = "";
    mask.textContent = maskFor(ens.id);
  }

  function showName(ens, { instant = false, duration = 1600 } = {}) {
    if (ens.nameRevealed) return;
    ens.nameRevealed = true;
    const holder = ens.refs.name;
    holder.removeAttribute("aria-label");
    let el = holder.querySelector(".name-mask");
    if (!el) {
      el = document.createElement("span");
      el.className = "name-mask";
      holder.appendChild(el);
    }
    el.textContent = ens.name;
    el.classList.add("is-armed");
    fitName(ens);
    // Un SOLO elemento: el mismo texto borroso se enfoca en su lugar (no hay segundo texto).
    const settle = () => {
      el.classList.remove("name-mask", "is-armed");
      el.classList.add("name-real");
      el.removeAttribute("aria-hidden");
      el.getAnimations().forEach((a) => a.cancel());
      fitName(ens);
    };
    if (instant || reducedMotion) {
      settle();
      return;
    }
    el.animate(
      [
        { filter: "blur(.2em)", opacity: 0.62, color: "#5a6787", letterSpacing: "0em" },
        { filter: "blur(.09em)", opacity: 0.85, offset: 0.5 },
        { filter: "blur(0)", opacity: 1, color: "#0d1f4e", letterSpacing: "0em" },
      ],
      { duration, easing: "cubic-bezier(.3, .6, .3, 1)" },
    ).finished.then(settle).catch(() => {});
  }

  function hideName(ens) {
    if (!ens.nameRevealed) return;
    ens.nameRevealed = false;
    const holder = ens.refs.name;
    holder.replaceChildren();
    const mask = document.createElement("span");
    mask.className = "name-mask";
    mask.setAttribute("aria-hidden", "true");
    mask.textContent = maskFor(ens.id);
    holder.appendChild(mask);
    holder.setAttribute("aria-label", "Nombre oculto hasta la revelación");
  }

  function syncNames(view, instant) {
    const active = !!view.sequence;
    // Con la secuencia terminada (según el escenario o según el estado) el ganador queda a la vista.
    const finished = view.stage === "final" || (active && state.seqKey === view.sequence.key && !state.revealPlaying);
    for (const c of view.contenders) {
      const ens = state.ens.get(c.id);
      if (!ens || ens.leaving) continue;
      ens.name = c.name;
      // Fuera de la premiación todo vuelve a estar oculto. Durante ella, los nombres de los puestos
      // secundarios los muestra la propia secuencia (y se conservan hasta que se vuelva a competir).
      if (!active) {
        if (ens.nameRevealed && !state.revealPlaying) hideName(ens);
      } else if (c.isWinner && finished && !ens.nameRevealed) {
        showName(ens, { instant, duration: SEQUENCE.nameFade });
      }
    }
  }

  // ---------------------------------------------------------------------
  // Alta / actualización / baja de conjuntos
  // ---------------------------------------------------------------------

  function enter(ens, instant) {
    const u = unit();
    const t = targetFor(ens);
    ens.el.style.transform = toTransform({ x: t.x, y: t.y + 3 * u, s: 0.92, o: 0 });
    ens.el.style.opacity = "0";
    ens.refs.plat.classList.add("is-entering");
    ensLayer.appendChild(ens.el);
    if (instant) {
      ens.refs.plat.classList.remove("is-entering");
      moveTo(ens, t, { instant: true });
      return;
    }
    requestAnimationFrame(() => {
      ens.refs.plat.classList.remove("is-entering");
      moveTo(ens, t, { duration: 1100 });
      pulse(ens.refs.avatarWrap, [{ opacity: 0, scale: 0.55 }, { opacity: 1, scale: 1.08, offset: 0.7 }, { opacity: 1, scale: 1 }], {
        duration: 1000,
        delay: 250,
        easing: EASE_SOFT,
        fill: "backwards",
      });
      if (ens.rank === 1) sparkle(ens, { count: 3, delay: 500 });
    });
  }

  function update(ens, c) {
    ens.isWinner = c.isWinner;
    ens.refs.table.textContent = c.table != null ? `Mesa ${c.table}` : "Sin mesa";
    if (c.count !== ens.count || c.total !== ens.total) updateCount(ens, c.count, c.total, true);
    if (c.rank === ens.rank) return;
    const rise = c.rank < ens.rank;
    const leader = c.rank === 1;
    setRank(ens, c.rank, { animate: true, dir: rise ? -1 : 1 });
    moveTo(ens, targetFor(ens), { duration: leader ? 1250 : 1000, lift: rise ? (leader ? 3.2 : 2 ) : -0.8 });
    if (rise) {
      setAvatarState(ens, leader ? "lead-change" : "rise", 2000);
      pulse(ens.refs.avatarWrap, [{ translate: "0 0", scale: 1 }, { translate: "0 -1rem", scale: 1.1, offset: 0.45 }, { translate: "0 0", scale: 1 }], {
        duration: 1000,
        delay: 450,
        easing: EASE_MOVE,
      });
    } else {
      setAvatarState(ens, "fall", 2000);
    }
    if (leader) {
      sparkle(ens, { count: 7, delay: 350 });
      accentPulse(ens);
      pulse(ens.refs.platNum, [{ scale: 1 }, { scale: 1.16, offset: 0.5 }, { scale: 1 }], { duration: 1100, delay: 500, easing: EASE_SOFT });
    }
  }

  function leave(ens) {
    ens.leaving = true;
    const t = targetFor(ens);
    moveTo(ens, { x: t.x + (ens.rank === 2 ? -1 : 1) * 3 * unit(), y: t.y + 2 * unit(), s: 0.86, o: 0 }, { duration: 800, easing: EASE_SOFT });
    clearTimeout(ens.leaveTimer);
    ens.leaveTimer = setTimeout(() => {
      if (!ens.leaving) return;
      ens.avatar.destroy();
      ens.el.remove();
      state.ens.delete(ens.id);
    }, 900);
  }

  function reconcile(view, first) {
    const seen = new Set();
    for (const c of view.contenders) {
      seen.add(c.id);
      let ens = state.ens.get(c.id);
      if (!ens) {
        ens = createEns(c);
        state.ens.set(c.id, ens);
        enter(ens, first || reducedMotion);
      } else if (ens.leaving) {
        ens.leaving = false;
        clearTimeout(ens.leaveTimer);
        setRank(ens, c.rank, { animate: false });
        update(ens, c);
        moveTo(ens, targetFor(ens), { duration: 900 });
      } else {
        update(ens, c);
      }
    }
    for (const ens of state.ens.values()) {
      if (!seen.has(ens.id) && !ens.leaving) leave(ens);
    }
  }

  function syncSlots() {
    const occupied = new Set();
    for (const ens of state.ens.values()) if (!ens.leaving) occupied.add(ens.rank);
    const hide = state.mode !== "normal";
    for (const rank of [1, 2, 3]) {
      slots[rank].classList.toggle("is-occupied", occupied.has(rank));
      slots[rank].classList.toggle("is-hidden", hide);
    }
  }

  // ---------------------------------------------------------------------
  // Modos de composición + revelación del ganador
  // ---------------------------------------------------------------------

  function setMode(mode, { instant = false, duration = 1300 } = {}) {
    state.mode = mode;
    root.dataset.mode = mode;
    if (screenEl) screenEl.dataset.mode = mode;
    for (const ens of state.ens.values()) {
      // El ganador adopta su escala de protagonista desde reveal-b: así el nombre (aún oculto)
      // ya tiene su tamaño final cuando se revela en reveal-c.
      ens.el.classList.toggle("is-hero", ens.isWinner && (mode === "final" || mode === "reveal-c" || mode === "reveal-b"));
      ens.el.classList.toggle("is-dim", !ens.isWinner && mode !== "normal");
    }
    relayout({ instant, duration, easing: EASE_SOFT });
    syncSlots();
    clearTimeout(state.fitTimer);
    state.fitTimer = setTimeout(() => state.ens.forEach(fitName), instant ? 0 : duration + 100);
  }

  const winnerEns = () => [...state.ens.values()].find((e) => e.isWinner && !e.leaving);

  function originOf(el) {
    const r = el.getBoundingClientRect();
    const c = confettiCanvas.getBoundingClientRect();
    return { x: r.left + r.width / 2 - c.left, y: r.top + r.height / 2 - c.top, w: c.width, h: c.height };
  }

  function celebrate(ens, { big = true } = {}) {
    // idle → celebrate: así el kit repite el gesto y la corona también en "repetir celebración".
    ens.avatar.setState("idle");
    ens.avatar.setState("celebrate");
    pulse(ens.refs.avatarWrap, [{ translate: "0 0", scale: 1 }, { translate: "0 -1.6rem", scale: 1.16, offset: 0.4 }, { translate: "0 -.3rem", scale: 1.06 }], {
      duration: 1500,
      easing: EASE_MOVE,
    });
    sparkle(ens, { count: 10 });
    sparkle(ens, { count: 8, delay: 700 });
    accentPulse(ens);
    const o = originOf(ens.refs.avatarWrap);
    confetti.burst(o.x, o.y, { count: big ? 230 : 150 });
    setTimeout(() => {
      confetti.burst(o.w * 0.18, o.h * 0.9, { count: 90 });
      confetti.burst(o.w * 0.82, o.h * 0.9, { count: 90 });
    }, 320);
  }

  function cancelReveal() {
    state.token++;
    state.timers.forEach(clearTimeout);
    state.timers = [];
    state.revealPlaying = false;
  }

  const ensByRank = (rank) => [...state.ens.values()].find((e) => !e.leaving && e.rank === rank);

  /** Un puesto secundario (3.º / 2.º): su nombre se enfoca; sin corona ni confeti. */
  function revealSecondary(ens, instant) {
    if (!ens) return;
    showName(ens, { instant, duration: SEQUENCE.nameFade });
    if (!instant) pulse(ens.refs.avatarWrap, [{ translate: "0 0" }, { translate: "0 -0.8rem", offset: 0.45 }, { translate: "0 0" }], { duration: 900, easing: EASE_MOVE });
  }

  // Cada fase recibe `instant` (true = aplicar directamente su estado final, para retomar una
  // secuencia en curso tras una recarga sin repetir animaciones ni adelantar nada).
  const PHASES = {
    intro(instant) {
      if (instant) return;
      state.ens.forEach((e) => pulse(e.refs.platNum, [{ scale: 1 }, { scale: 1.08, offset: 0.5 }, { scale: 1 }], { duration: 900, easing: EASE_SOFT }));
    },
    third: (instant) => revealSecondary(ensByRank(3), instant),
    second: (instant) => revealSecondary(ensByRank(2), instant),
    concentrate(instant) {
      const w = winnerEns();
      setMode("reveal-a", { instant, duration: 1300 });
      const grow = () => {
        if (w) armName(w); // el nombre real queda (aún desenfocado) donde se va a revelar
        setMode("reveal-b", { instant, duration: 1500 });
      };
      if (instant) grow();
      else state.timers.push(setTimeout(grow, SEQUENCE.concentrateSplit));
    },
    reveal(instant) {
      const w = winnerEns();
      if (!w) return;
      setMode("reveal-c", { instant, duration: 1200 });
      showName(w, { instant, duration: SEQUENCE.revealFade });
      setMessage({ title: "¡Tenemos ganador!", sub: "" });
      if (instant) w.avatar.setState("celebrate");
      else celebrate(w);
    },
  };

  /** Pantalla final dedicada al ganador (no vuelve sola al podio). */
  function enterFinal({ instant }) {
    state.revealPlaying = false;
    setLighting("celebrate");
    setMode("final", { instant, duration: 1700 });
    const w = winnerEns();
    if (w) {
      showName(w, { instant });
      if (instant) w.avatar.setState("celebrate"); // recarga en la pantalla final: el ganador sigue celebrando
    }
    setMessage(MESSAGES.final);
    confetti.loop(true);
  }

  /**
   * Ejecuta el plan de la secuencia UNA sola vez (la clave la protege de reinicios). Si se
   * llega a mitad de camino (recarga), las fases ya cumplidas se aplican de golpe y se
   * continúa desde la fase en curso.
   */
  function runSequence(seq) {
    cancelReveal();
    const token = state.token;
    state.revealPlaying = true;
    setLighting("dramatic");
    setMessage(MESSAGES.ended); // «¡Llegó el momento!» hasta la gran revelación
    const schedule = (ms, fn) => state.timers.push(setTimeout(() => token === state.token && fn(), Math.max(0, ms)));
    for (const step of seq.plan.steps) {
      const end = step.at + step.duration;
      if (end <= seq.elapsed) PHASES[step.name](true);
      else schedule(step.at - seq.elapsed, () => PHASES[step.name](false));
    }
    schedule(seq.plan.total - seq.elapsed, () => enterFinal({ instant: false }));
  }

  // ---------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------

  function render(view) {
    const first = !state.view;
    const prevStage = state.view?.stage;
    state.view = view;
    if (screenEl) screenEl.dataset.stage = view.stage;
    root.dataset.stage = view.stage;
    root.dataset.connection = view.connection;
    unit();
    positionSlots();

    reconcile(view, first);

    const seq = view.sequence;
    if (seq) {
      if (seq.key !== state.seqKey) {
        // Presentación nueva (o recién vista tras una recarga): se inicia una sola vez.
        state.seqKey = seq.key;
        if (seq.done) {
          cancelReveal();
          enterFinal({ instant: true });
        } else {
          runSequence(seq);
        }
      }
    } else if (state.seqKey !== null || state.revealPlaying || state.mode !== "normal") {
      // Se volvió a la competencia: todo regresa al podio normal y a los nombres ocultos.
      state.seqKey = null;
      cancelReveal();
      confetti.loop(false);
      confetti.clear();
      setMode("normal");
      state.ens.forEach((e) => {
        e.avatar.setState("idle"); // nadie celebra fuera de la revelación
        disarmName(e);
      });
    }

    if (!seq) {
      setLighting(view.lighting);
      setMessage(view.message);
    }
    syncNames(view, first);
    syncSlots();

    if (state.nonce !== null && state.nonce !== view.nonce && view.stage === "final" && !state.revealPlaying) {
      const w = winnerEns();
      if (w) {
        celebrate(w, { big: false });
        pulse(w.refs.name, [{ scale: 1 }, { scale: 1.05, offset: 0.4 }, { scale: 1 }], { duration: 1200, easing: EASE_SOFT });
      }
    }
    state.nonce = view.nonce;
  }

  // ---------------------------------------------------------------------
  // Tamaño de ventana
  // ---------------------------------------------------------------------

  const ro = new ResizeObserver(() => {
    unit();
    positionSlots();
    relayout({ instant: true });
    ambient.resize();
    confetti.resize();
    state.ens.forEach(fitName);
  });
  ro.observe(scene);
  positionSlots();
  setLighting("dim");

  return {
    render,
    destroy() {
      cancelReveal();
      ro.disconnect();
      ambient.stop();
      confetti.clear();
      root.replaceChildren();
    },
    /** Solo para depuración / laboratorio. */
    _state: state,
  };
}
