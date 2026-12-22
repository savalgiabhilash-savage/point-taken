"use client";

import * as React from "react";
import type { ComparePlayer } from "@/lib/compare";

// Landing hero: a field of floodlit particles that assembles itself into a football pitch (seen from behind one
// goal, in perspective) with a projected XI, as the visitor scrolls. `progress` (0..1) comes from the sticky
// hero's scroll position; 0 = loose particles, 1 = pitch and XI fully formed with xPts pills.
// Pure canvas, no libraries. Reduced motion: drawn once, fully formed.
// With `xi` (this week's real best 3-4-3) each spot shows the player's FPL photo, name and next-GW xPts;
// without it, the example labels below. `bare`: pitch only (the landing lays full FUT cards over it instead).

type P = { sx: number; sy: number; vx: number; vy: number; tx: number; tz: number; delay: number; hue: number; r: number };

// Pitch in metres: x across (−34..34), z away from the camera (0..105).
const W = 34;
const L = 105;

function pitchPoints(): [number, number][] {
  const segs: [number, number, number, number][] = [
    [-W, 0, -W, L], [W, 0, W, L], [-W, 0, W, 0], [-W, L, W, L], [-W, L / 2, W, L / 2],
    [-20.16, 0, -20.16, 16.5], [20.16, 0, 20.16, 16.5], [-20.16, 16.5, 20.16, 16.5],
    [-20.16, L, -20.16, L - 16.5], [20.16, L, 20.16, L - 16.5], [-20.16, L - 16.5, 20.16, L - 16.5],
    [-9.16, 0, -9.16, 5.5], [9.16, 0, 9.16, 5.5], [-9.16, 5.5, 9.16, 5.5],
    [-9.16, L, -9.16, L - 5.5], [9.16, L, 9.16, L - 5.5], [-9.16, L - 5.5, 9.16, L - 5.5],
  ];
  const pts: [number, number][] = [];
  const step = 1.6; // metres between particles on a line
  for (const [x1, z1, x2, z2] of segs) {
    const n = Math.max(2, Math.round(Math.hypot(x2 - x1, z2 - z1) / step));
    for (let i = 0; i <= n; i++) pts.push([x1 + ((x2 - x1) * i) / n, z1 + ((z2 - z1) * i) / n]);
  }
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * Math.PI * 2;
    pts.push([Math.cos(a) * 9.15, L / 2 + Math.sin(a) * 9.15]);
  }
  return pts;
}

// A 3-4-3 attacking the far goal. Example projections only (labelled "Example XI" in the page).
const XI: { x: number; z: number; pos: string; xp: string; cap?: boolean }[] = [
  { x: 0, z: 7, pos: "GK", xp: "4.1" },
  { x: -19, z: 24, pos: "DEF", xp: "4.6" }, { x: 0, z: 22, pos: "DEF", xp: "5.0" }, { x: 19, z: 24, pos: "DEF", xp: "4.3" },
  { x: -27, z: 44, pos: "MID", xp: "5.2" }, { x: -9, z: 41, pos: "MID", xp: "6.1" }, { x: 9, z: 41, pos: "MID", xp: "5.7" }, { x: 27, z: 44, pos: "MID", xp: "4.9" },
  { x: -20, z: 68, pos: "FWD", xp: "5.3" }, { x: 0, z: 72, pos: "FWD", xp: "6.8", cap: true }, { x: 20, z: 68, pos: "FWD", xp: "4.7" },
];

export type HeroPlayer = { name: string; photo: string | null; xp: number; cap: boolean; card?: ComparePlayer };

// bare: the pitch only (the hero lays the real players over it as full cards).
export function HeroCanvas({ progress, xi, bare = false }: { progress: React.RefObject<number>; xi?: HeroPlayer[] | null; bare?: boolean }) {
  const ref = React.useRef<HTMLCanvasElement>(null);

  React.useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;

    let w = 0, h = 0, dpr = 1, f = 1, hy = 0;
    const fam = getComputedStyle(canvas).fontFamily || "system-ui, sans-serif";
    let parts: P[] = [];
    // Real players: photos loaded once (drawn as they arrive; initials until then or if one fails).
    const real = xi && xi.length === XI.length ? xi : null;
    const photos = (real ?? []).map((pl) => {
      if (!pl.photo) return null;
      const img = new Image();
      img.src = pl.photo;
      return img;
    });
    let mx = 0, my = 0, smx = 0, smy = 0; // pointer parallax, smoothed

    // Camera distance behind the near goal line and its height (metres). Phones (portrait) look down more steeply so
    // the pitch fills the height instead of shrinking to fit the width.
    let D = 40, CAM_H = 38, small = false;
    const project = (x: number, z: number, sway: number) => {
      const d = D + z;
      return [w / 2 + (f * (x + sway)) / d, hy + (f * CAM_H) / d, D / d] as const; // depth: 1 at the near line, ~0.28 far
    };

    // Size the canvas to its box and fit the camera. Runs on every resize; the particles are only re-seeded when
    // the width changes (rotation, desktop resize), so an in-app browser's toolbar sliding in and out (a height-only
    // change, e.g. Instagram) never scrambles the pitch.
    let seededW = -1;
    const build = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      if (!w || !h) return;
      small = w < 700;
      D = small ? 60 : 40;
      CAM_H = small ? 110 : 38;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Fit: the pitch spans ~52% of the height and never more than ~94% of the width at the near line.
      f = Math.min((0.5 * h) / (CAM_H * (1 / D - 1 / (D + L))), (0.94 * w * D) / (2 * W));
      hy = h * 0.9 - (f * CAM_H) / D;
      // Phones with the real player cards over the pitch: fit the pitch to the cards instead, so the keeper card
      // stands near our goal line (z 7) and the forwards' row near z 72, with the pitch wide enough for every row.
      // A lower, closer camera than the plain phone view (more perspective) makes it wide without making it tall.
      const cards = bare && small ? canvas.parentElement?.querySelector<HTMLElement>(".lp-cards") : null;
      const rows = cards ? [...cards.children] as HTMLElement[] : [];
      if (rows.length === 4) {
        const top = cards!.getBoundingClientRect().top - canvas.getBoundingClientRect().top; // layout, not the rise-in offset
        const mid = (r: HTMLElement) => top + r.offsetTop + r.offsetHeight / 2;
        const yF = mid(rows[0]), yG = mid(rows[3]);
        if (yG > yF) {
          D = 50;
          CAM_H = 70;
          f = (yG - yF) / (CAM_H * (1 / (D + 7) - 1 / (D + 72)));
          hy = yG - (f * CAM_H) / (D + 7);
        }
      }
      if (w === seededW) return;
      seededW = w;
      const lines = pitchPoints();
      const keep = small ? 0.62 : 1;
      const targets: [number, number, number][] = [];
      lines.forEach((p, i) => { if (!small || i % 8 < 8 * keep) targets.push([p[0], p[1], 0]); });
      XI.forEach((pl) => { for (let k = 0; k < (small ? 7 : 12); k++) targets.push([pl.x + (Math.random() - 0.5) * 2.4, pl.z + (Math.random() - 0.5) * 2.4, 1]); });
      const extra = small ? 140 : 320; // loose particles that never land: the stadium haze
      parts = targets.map(([tx, tz, node]) => ({
        sx: Math.random() * w, sy: Math.random() * h, vx: (Math.random() - 0.5) * 0.25, vy: (Math.random() - 0.5) * 0.25,
        tx, tz, delay: Math.random() * 0.45, hue: node ? 1 : Math.random(), r: node ? 1.7 : 1.15,
      }));
      for (let i = 0; i < extra; i++) {
        parts.push({ sx: Math.random() * w, sy: Math.random() * h, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3,
          tx: NaN, tz: NaN, delay: 0, hue: Math.random(), r: 0.9 });
      }
    };

    const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : 1 - Math.pow(1 - t, 3));
    const color = (hue: number, a: number) => {
      // cyan (#22d3ee) → blue (#3b82f6)
      const r = Math.round(34 + (59 - 34) * hue), g = Math.round(211 + (130 - 211) * hue), b = Math.round(238 + (246 - 238) * hue);
      return `rgba(${r},${g},${b},${a})`;
    };

    const pill = (x: number, y: number, s: number, text: string, cap: boolean, a: number) => {
      const fs = small ? Math.max(9, 8 + 4 * s) : Math.max(10, Math.min(15, 9 + 6 * s));
      ctx.font = `700 ${fs}px ${fam}`;
      const tw = ctx.measureText(text).width;
      const pw = tw + fs * 1.1 + (cap ? fs * 1.3 : 0), ph = fs * 1.75;
      const px = x - pw / 2, py = y - ph - fs * 0.9;
      ctx.globalAlpha = a;
      ctx.fillStyle = "rgba(10,16,36,.82)";
      ctx.strokeStyle = cap ? "rgba(34,211,238,.95)" : "rgba(34,211,238,.45)";
      ctx.lineWidth = cap ? 1.6 : 1;
      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, ph / 2);
      ctx.fill();
      ctx.stroke();
      let cx = px + fs * 0.55;
      if (cap) {
        ctx.fillStyle = "#22d3ee";
        ctx.beginPath();
        ctx.arc(cx + fs * 0.5, py + ph / 2, fs * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#06132a";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("C", cx + fs * 0.5, py + ph / 2 + 0.5);
        cx += fs * 1.3;
      }
      ctx.fillStyle = "#eef2ff";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(text, cx, py + ph / 2 + 0.5);
      ctx.globalAlpha = 1;
    };

    let raf = 0, visible = true;
    const t0 = performance.now();
    const frame = (now: number) => {
      const t = (now - t0) / 1000;
      const p = reduce ? 1 : (progress.current ?? 0);
      smx += (mx - smx) * 0.06;
      smy += (my - smy) * 0.06;
      ctx.clearRect(0, 0, w, h);
      const sway = smx * 3.5 + Math.sin(t * 0.25) * 0.8;
      // Faint turf glow under the forming pitch.
      const form = ease((p - 0.15) / 0.6);
      if (form > 0) {
        const [nx, ny] = project(0, 0, sway), [, fy] = project(0, L, sway);
        const g = ctx.createRadialGradient(nx, (ny + fy) / 2, 10, nx, (ny + fy) / 2, w * 0.55);
        g.addColorStop(0, `rgba(34,211,238,${0.08 * form})`);
        g.addColorStop(1, "rgba(34,211,238,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, w, h);
      }
      for (const q of parts) {
        if (!reduce) {
          q.sx += q.vx + smx * 0.15;
          q.sy += q.vy + smy * 0.1;
          if (q.sx < -10) q.sx = w + 10; else if (q.sx > w + 10) q.sx = -10;
          if (q.sy < -10) q.sy = h + 10; else if (q.sy > h + 10) q.sy = -10;
        }
        let x = q.sx, y = q.sy, a = 0.35, r = q.r;
        if (!Number.isNaN(q.tx)) {
          const k = ease((p - 0.08 - q.delay) / 0.45);
          const [px, py, s] = project(q.tx, q.tz, sway);
          x = q.sx + (px - q.sx) * k;
          y = q.sy + (py - q.sy) * k + Math.sin(t * 1.3 + q.delay * 20) * (1 - k) * 2;
          a = 0.35 + 0.6 * k;
          r = q.r * (1 - k) + Math.max(0.7, q.r * (0.5 + s)) * k;
        } else {
          a = 0.18 + 0.12 * Math.sin(t + q.hue * 9);
        }
        ctx.fillStyle = color(q.hue, a);
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Player glows and xPts pills once the XI has formed.
      const lab = ease((p - 0.66) / 0.22);
      if (lab > 0 && !bare) {
        XI.forEach((pl, i) => {
          const [x, y, s] = project(pl.x, pl.z, sway);
          const pulse = 1 + 0.15 * Math.sin(t * 2 + i);
          const gr = (10 + 22 * s) * pulse;
          const g = ctx.createRadialGradient(x, y, 0, x, y, gr);
          g.addColorStop(0, `rgba(34,211,238,${0.45 * lab})`);
          g.addColorStop(1, "rgba(34,211,238,0)");
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, gr, 0, Math.PI * 2);
          ctx.fill();
          if (!real) { pill(x, y, s, small ? pl.xp : `${pl.pos} ${pl.xp}`, !!pl.cap, lab); return; }
          const who = real[i];
          const r = small ? 9 + 10 * s : 12 + 16 * s; // photo radius, bigger nearer the camera
          const cy = y - r * 0.75;
          ctx.globalAlpha = lab;
          ctx.save();
          ctx.beginPath();
          ctx.arc(x, cy, r, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(10,16,36,.9)";
          ctx.fill();
          ctx.clip();
          const img = photos[i];
          if (img && img.complete && img.naturalWidth) {
            // FPL photos are 110x140 portraits: fit the width, keep the face (top) in the circle.
            const iw = r * 2.1, ih = (iw * img.naturalHeight) / img.naturalWidth;
            ctx.drawImage(img, x - iw / 2, cy - r * 0.95, iw, ih);
          } else {
            ctx.fillStyle = "#eef2ff";
            ctx.font = `700 ${Math.round(r * 0.8)}px ${fam}`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(who.name.slice(0, 2).toUpperCase(), x, cy + 1);
          }
          ctx.restore();
          ctx.globalAlpha = lab;
          ctx.strokeStyle = who.cap ? "rgba(34,211,238,1)" : "rgba(34,211,238,.6)";
          ctx.lineWidth = who.cap ? 2.2 : 1.3;
          ctx.beginPath();
          ctx.arc(x, cy, r, 0, Math.PI * 2);
          ctx.stroke();
          ctx.globalAlpha = 1;
          const label = small ? who.xp.toFixed(1) : `${who.name} ${who.xp.toFixed(1)}`;
          pill(x, cy - r + (small ? 4 : 8), s, label, who.cap, lab);
        });
      }
      if (!reduce && visible) raf = requestAnimationFrame(frame);
    };

    build();
    const onResize = () => { build(); if (reduce) frame(performance.now()); };
    // Watch the canvas box itself: its height can change without a window resize (dynamic viewport units).
    const ro = new ResizeObserver(onResize);
    ro.observe(canvas);
    const cardsEl = canvas.parentElement?.querySelector(".lp-cards");
    if (cardsEl) ro.observe(cardsEl);
    const onMove = (e: PointerEvent) => { mx = e.clientX / window.innerWidth - 0.5; my = e.clientY / window.innerHeight - 0.5; };
    window.addEventListener("pointermove", onMove, { passive: true });
    // Only animate while the hero is on screen.
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      cancelAnimationFrame(raf);
      if (visible) raf = requestAnimationFrame(frame);
    });
    io.observe(canvas);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      ro.disconnect();
      window.removeEventListener("pointermove", onMove);
    };
  }, [progress, xi, bare]);

  return <canvas ref={ref} aria-hidden className="absolute inset-0 size-full" />;
}
