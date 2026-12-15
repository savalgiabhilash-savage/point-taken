// One-off confetti burst (no dependency): a full-screen canvas for ~3 s, then removed. Fired when an account gets
// Pro (access code redeemed, or back from a Pro checkout). Skipped when the device asks for reduced motion.
const COLOURS = ["#22d3ee", "#3b82f6", "#818cf8", "#f8fafc", "#fbbf24"];

export function confetti() {
  if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const c = document.createElement("canvas");
  c.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:9999";
  document.body.appendChild(c);
  const ctx = c.getContext("2d");
  if (!ctx) return c.remove();
  const dpr = window.devicePixelRatio || 1;
  const W = window.innerWidth, H = window.innerHeight;
  c.width = W * dpr; c.height = H * dpr; ctx.scale(dpr, dpr);
  // Two bursts from the bottom corners, aimed up and inwards.
  const bits = Array.from({ length: 160 }, (_, i) => {
    const left = i % 2 === 0;
    const a = (left ? -60 : -120) * (Math.PI / 180) + (Math.random() - 0.5) * 0.9;
    const v = 9 + Math.random() * 9;
    return {
      x: left ? 0 : W, y: H, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 1.4,
      w: 6 + Math.random() * 6, h: 3 + Math.random() * 4, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.4,
      col: COLOURS[i % COLOURS.length],
    };
  });
  const start = performance.now();
  const frame = (t: number) => {
    const age = t - start;
    ctx.clearRect(0, 0, W, H);
    ctx.globalAlpha = Math.max(0, 1 - Math.max(0, age - 2200) / 800);
    for (const b of bits) {
      b.vy += 0.35; b.vx *= 0.99; b.x += b.vx; b.y += b.vy; b.r += b.vr;
      ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.r); ctx.fillStyle = b.col;
      ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h * Math.abs(Math.cos(b.r * 2)));
      ctx.restore();
    }
    if (age < 3000) requestAnimationFrame(frame);
    else c.remove();
  };
  requestAnimationFrame(frame);
}
