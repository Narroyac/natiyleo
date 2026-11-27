// Pasaporte de Boda — Nati & Leo — Avatar del podio.
// Componente reutilizable que NO depende de ningún diseño de personaje. Con el
// kit registrado (cat-avatar.js, ver podio-engine.js) dibuja los gatos; sin kit,
// cae a un placeholder neutro. El kit se enchufa con registerAvatarKit().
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

// Variantes del placeholder: degradados azules sutilmente distintos, con una
// silueta clara. Es un espacio reservado temporal (el kit definitivo lo reemplaza).
const PALETTES = [
  ["#7691e3", "#2f4ba0"],
  ["#6482d6", "#233c8c"],
  ["#829be6", "#3652a8"],
  ["#6e8adb", "#203682"],
  ["#8aa2e8", "#3b58b0"],
  ["#5e7dd1", "#2a4492"],
];
export const AVATAR_VARIANTS = PALETTES.length;

/** Asignación estable: el mismo participante siempre recibe la misma variante. */
export function variantFor(id) {
  // Con el kit registrado, la variante se reparte entre sus personajes (12); la
  // asignación es determinista: el mismo participante siempre recibe el mismo.
  return hashString(String(id)) % (kit?.variantCount || AVATAR_VARIANTS);
}

function placeholderMarkup(variant) {
  const [top, bottom] = PALETTES[variant];
  const gid = `av-${variant}`;
  return `
    <svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="${gid}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/>
        </linearGradient>
        <radialGradient id="${gid}-l" cx=".3" cy=".18" r=".7">
          <stop offset="0" stop-color="#fff" stop-opacity=".32"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="50" fill="url(#${gid})"/>
      <circle cx="50" cy="39" r="14.5" fill="#fff" fill-opacity=".92"/>
      <path d="M20 90c3-18 15-27 30-27s27 9 30 27a50 50 0 0 1-60 0z" fill="#fff" fill-opacity=".82"/>
      <circle cx="50" cy="50" r="50" fill="url(#${gid}-l)"/>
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
