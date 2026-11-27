// Pasaporte de Boda — Nati & Leo — Avatar del podio.
// Componente reutilizable que NO depende de ningún diseño de personaje. Hoy
// dibuja un placeholder neutro; el kit de avatares (gatos) se enchufa después
// con registerAvatarKit() sin tocar el podio.
//
// Contrato del kit (todo opcional salvo mount):
//   kit.mount(el, { id, variant })   → dibuja el personaje dentro de `el`
//   kit.setState(el, state, ctx)     → reposo / nueva estampilla / ascenso /
//                                      descenso / cambio de liderazgo / celebración
//   kit.unmount(el)
// Estados (AVATAR_STATES). Las animaciones de desplazamiento/escala del
// CONTENEDOR las maneja el podio; las microanimaciones internas son del kit.

export const AVATAR_STATES = ["idle", "new-stamp", "rise", "fall", "lead-change", "celebrate"];

let kit = null;

export function registerAvatarKit(nextKit) {
  kit = nextKit && typeof nextKit.mount === "function" ? nextKit : null;
}

export function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Variantes del placeholder: tonos azul/plata de la identidad, discretos.
const PALETTES = [
  ["#dfe5f4", "#9fb0da", "#0d1f4e"],
  ["#e6e9f0", "#aab3c8", "#1b2f6b"],
  ["#d6def2", "#8ea2d4", "#13285f"],
  ["#eceef4", "#b8bfd1", "#233a7a"],
  ["#d9e0f0", "#97a6cf", "#0d1f4e"],
  ["#e3e6ee", "#a3aec6", "#16296b"],
];
export const AVATAR_VARIANTS = PALETTES.length;

/** Asignación estable: el mismo participante siempre recibe la misma variante. */
export function variantFor(id) {
  return hashString(String(id)) % AVATAR_VARIANTS;
}

function placeholderMarkup(variant) {
  const [c1, c2, ink] = PALETTES[variant];
  const gid = `av-${variant}`;
  return `
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/>
        </linearGradient>
      </defs>
      <circle cx="50" cy="50" r="49" fill="url(#${gid})"/>
      <circle cx="50" cy="40" r="15" fill="${ink}" opacity=".78"/>
      <path d="M18 88c4-19 17-28 32-28s28 9 32 28a49 49 0 0 1-64 0z" fill="${ink}" opacity=".78"/>
    </svg>`;
}

/**
 * Crea el contenedor de avatar de un participante.
 * @param {string} id identificador único del participante (clave estable)
 */
export function createAvatar(id) {
  const variant = variantFor(id);
  const el = document.createElement("div");
  el.className = "avatar";
  el.dataset.variant = String(variant);
  el.dataset.state = "idle";

  const body = document.createElement("div");
  body.className = "avatar-body";
  el.appendChild(body);

  // Punto de integración del accesorio de ganador (lo entrega el kit).
  const accessory = document.createElement("div");
  accessory.className = "avatar-accessory";
  accessory.dataset.slot = "winner-accessory";
  el.appendChild(accessory);

  if (kit) kit.mount(body, { id, variant });
  else body.innerHTML = placeholderMarkup(variant);

  return {
    el,
    variant,
    accessorySlot: accessory,
    setState(state) {
      if (!AVATAR_STATES.includes(state) || el.dataset.state === state) return;
      el.dataset.state = state;
      if (kit && typeof kit.setState === "function") kit.setState(body, state, { id, variant });
    },
    destroy() {
      if (kit && typeof kit.unmount === "function") kit.unmount(body);
      el.remove();
    },
  };
}
