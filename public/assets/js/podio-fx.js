// Pasaporte de Boda — Nati & Leo — Efectos del podio (canvas, sin dependencias).
//  · createAmbient  → partículas muy tenues, siempre presentes (no es celebración).
//  · createConfetti → confeti/partículas de celebración, SOLO para el ganador.
// Ambos solo corren mientras hay algo que dibujar, se pausan con la pestaña
// oculta y respetan "movimiento reducido".

const BLUE = [43, 67, 144];
const NAVY = [13, 31, 78];
const SILVER = [176, 186, 208];
const WHITE = [255, 255, 255];
const PINK = [236, 38, 129]; // --accent-pink del pasaporte (#ec2681)

function fitCanvas(canvas) {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: rect.width, h: rect.height };
}

// ---------------------------------------------------------------------------
// Ambiente
// ---------------------------------------------------------------------------

export function createAmbient(canvas, { reducedMotion = false } = {}) {
  let ctx, w = 0, h = 0, raf = 0, last = 0, intensity = 0.4, particles = [];
  const palette = [BLUE, SILVER, SILVER, WHITE, NAVY, BLUE, PINK]; // el fucsia es acento (≈1 de 7)

  function seed() {
    particles = Array.from({ length: 34 }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      r: 1 + Math.random() * 2.4,
      vy: -(4 + Math.random() * 9),
      vx: (Math.random() - 0.5) * 6,
      a: 0.16 + Math.random() * 0.26,
      phase: Math.random() * Math.PI * 2,
      c: palette[(Math.random() * palette.length) | 0],
    }));
  }

  function resize() {
    ({ ctx, w, h } = fitCanvas(canvas));
    seed();
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (t - (last || t)) / 1000);
    last = t;
    ctx.clearRect(0, 0, w, h);
    for (const p of particles) {
      p.y += p.vy * dt;
      p.x += (p.vx + Math.sin(t / 2600 + p.phase) * 5) * dt;
      if (p.y < -10) { p.y = h + 10; p.x = Math.random() * w; }
      if (p.x < -10) p.x = w + 10;
      if (p.x > w + 10) p.x = -10;
      const alpha = p.a * intensity * (0.65 + 0.35 * Math.sin(t / 1700 + p.phase));
      ctx.fillStyle = `rgba(${p.c[0]},${p.c[1]},${p.c[2]},${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function start() {
    if (reducedMotion || raf || document.hidden) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    cancelAnimationFrame(raf);
    raf = 0;
  }
  document.addEventListener("visibilitychange", () => (document.hidden ? stop() : start()));

  resize();
  start();
  return {
    resize,
    start,
    stop,
    setIntensity(v) { intensity = v; },
  };
}

// ---------------------------------------------------------------------------
// Confeti de celebración (azul, blanco y plateado, con acento fucsia)
// ---------------------------------------------------------------------------

export function createConfetti(canvas, { reducedMotion = false } = {}) {
  let ctx, w = 0, h = 0, raf = 0, last = 0, parts = [], looping = false, loopCarry = 0;
  // Confeti: azul y blanco como base, fucsia como protagonista de la fiesta (≈1 de 3).
  const colors = [NAVY, BLUE, [78, 102, 178], SILVER, [214, 220, 234], WHITE, PINK, PINK, PINK];

  function resize() {
    ({ ctx, w, h } = fitCanvas(canvas));
  }

  function spawn(x, y, angle, speed, life) {
    const c = colors[(Math.random() * colors.length) | 0];
    parts.push({
      x, y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      w: 7 + Math.random() * 9,
      h: 4 + Math.random() * 6,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 9,
      c,
      age: 0,
      life,
      round: Math.random() < 0.25,
    });
  }

  function frame(t) {
    const dt = Math.min(0.05, (t - (last || t)) / 1000);
    last = t;
    if (looping) {
      loopCarry += dt * 7;
      while (loopCarry >= 1) {
        loopCarry -= 1;
        spawn(Math.random() * w, -12, Math.PI / 2 + (Math.random() - 0.5) * 0.5, 90 + Math.random() * 120, 9 + Math.random() * 4);
      }
    }
    ctx.clearRect(0, 0, w, h);
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.age += dt;
      if (p.age > p.life || p.y > h + 30) { parts.splice(i, 1); continue; }
      p.vy += 900 * dt;
      p.vx *= 0.992;
      p.vy *= 0.992;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const fade = Math.min(1, (p.life - p.age) / 1.2);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = `rgba(${p.c[0]},${p.c[1]},${p.c[2]},${(0.95 * fade).toFixed(3)})`;
      if (p.round) { ctx.beginPath(); ctx.arc(0, 0, p.h * 0.6, 0, Math.PI * 2); ctx.fill(); }
      else ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }
    if (parts.length || looping) raf = requestAnimationFrame(frame);
    else { raf = 0; ctx.clearRect(0, 0, w, h); }
  }

  function kick() {
    if (!raf && !document.hidden) { last = 0; raf = requestAnimationFrame(frame); }
  }

  resize();
  return {
    resize,
    /** Explosión desde (x, y) en px del canvas. */
    burst(x, y, { count = 170 } = {}) {
      if (reducedMotion) return;
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.15;
        spawn(x, y, angle, 420 + Math.random() * 760, 3.2 + Math.random() * 2.6);
      }
      kick();
    },
    /** Lluvia suave continua (pantalla final). */
    loop(on) {
      looping = on && !reducedMotion;
      if (looping) kick();
    },
    clear() {
      parts = [];
      looping = false;
      if (ctx) ctx.clearRect(0, 0, w, h);
    },
  };
}
