/**
 * PROTOTYPE, throw away. Three diorama looks for the Course, switchable via `?variant=A|B|C`, on a
 * throwaway page (`/prototype-diorama.html`). It answers one question: how much depth (extrusion,
 * perspective, Scenery layers) and which palette, judged by eye. The Course is the real Piece
 * data; the Birds' movement is faked. Time of day follows Distance: dawn 0 m, day 120 m, dusk
 * 450 m, night 800 m.
 */
import { courseForSeed, layoutAt, isBlowing, type Layout, type PlacedSpan, type Span } from "@tbob/shared";

const PX_PER_M = 48;
const BODY_Y = 0.38;
const ROPE_LENGTH = 4;
const WALK = 1.6;

interface Variant {
  key: string;
  name: string;
  /** Focal distance in meters: smaller is stronger perspective and parallax. */
  focal: number;
  /** How deep the Course's top strip goes back, in meters. */
  depth: number;
  /** Where the eye is, as a fraction of screen height. */
  eye: number;
  /** Scenery layers behind the Course: depth in meters and how tall. */
  layers: { z: number; amp: number; base: number; kind: "mountain" | "hill" | "bush" }[];
  paper: boolean;
  shadows: boolean;
  fog: number;
  foreground: boolean;
  vignette: boolean;
}

const VARIANTS: Variant[] = [
  {
    key: "A", name: "Layer cake (subtle)", focal: 40, depth: 0.5, eye: 0.38,
    layers: [{ z: 80, amp: 4, base: 3, kind: "hill" }, { z: 30, amp: 2, base: 0.8, kind: "hill" }],
    paper: false, shadows: false, fog: 0, foreground: false, vignette: false,
  },
  {
    key: "B", name: "Paper diorama (medium)", focal: 18, depth: 1.2, eye: 0.3,
    layers: [
      { z: 70, amp: 8, base: 5, kind: "mountain" },
      { z: 28, amp: 2.5, base: 1.2, kind: "hill" },
      { z: 9, amp: 0.9, base: 0.4, kind: "bush" },
    ],
    paper: true, shadows: true, fog: 0.25, foreground: false, vignette: false,
  },
  {
    key: "C", name: "Deep stage (heavy)", focal: 10, depth: 2.6, eye: 0.16,
    layers: [
      { z: 90, amp: 12, base: 7, kind: "mountain" },
      { z: 40, amp: 5, base: 2.5, kind: "mountain" },
      { z: 16, amp: 2, base: 1, kind: "hill" },
      { z: 6, amp: 0.8, base: 0.3, kind: "bush" },
    ],
    paper: true, shadows: true, fog: 0.55, foreground: true, vignette: true,
  },
];

// ---- palette by time of day ----

type Palette = Record<"skyTop" | "skyBottom" | "far" | "mid" | "near" | "top" | "front" | "side" | "ceiling" | "chasm", string> & { light: number; night: number };

const KEYS: [number, Palette][] = [
  [0, { skyTop: "#f6c7b6", skyBottom: "#fde8d0", far: "#e8bfcf", mid: "#cddcae", near: "#a9cf9a", top: "#cbe8b8", front: "#e2c4a2", side: "#c9a685", ceiling: "#a99aae", chasm: "#5a4660", light: 0.95, night: 0 }],
  [120, { skyTop: "#a6d8f4", skyBottom: "#fdf6ec", far: "#bcd3ea", mid: "#a8d5a2", near: "#8cc485", top: "#b8e0b0", front: "#e6cfa8", side: "#cdb18a", ceiling: "#9a8f9e", chasm: "#3d3a4b", light: 1, night: 0 }],
  [450, { skyTop: "#8f7fb8", skyBottom: "#f7b89a", far: "#a88fb6", mid: "#93ad92", near: "#6f9a78", top: "#a3cc9c", front: "#d1a98c", side: "#ad8a74", ceiling: "#7d6f8a", chasm: "#2e2440", light: 0.85, night: 0.2 }],
  [800, { skyTop: "#161a36", skyBottom: "#353a68", far: "#2b3157", mid: "#2f4553", near: "#2b4645", top: "#79a892", front: "#6f6480", side: "#564c66", ceiling: "#4a4560", chasm: "#0c0c1a", light: 0.7, night: 1 }],
];

function hex(c: string): number[] {
  return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
}
function mix(a: string, b: string, t: number): string {
  const [x, y] = [hex(a), hex(b)];
  return "#" + x.map((v, i) => Math.round(v + (y[i]! - v) * t).toString(16).padStart(2, "0")).join("");
}
function paletteAt(d: number): Palette {
  let i = 0;
  while (i < KEYS.length - 1 && d > KEYS[i + 1]![0]) i++;
  const [d0, p0] = KEYS[i]!;
  const [d1, p1] = KEYS[Math.min(i + 1, KEYS.length - 1)]!;
  const t = d1 === d0 ? 0 : Math.min(1, Math.max(0, (d - d0) / (d1 - d0)));
  const out = {} as Palette;
  for (const k of Object.keys(p0) as (keyof Palette)[]) {
    (out as Record<string, unknown>)[k] = typeof p0[k] === "number" ? (p0[k] as number) + ((p1[k] as number) - (p0[k] as number)) * t : mix(p0[k] as string, p1[k] as string, t);
  }
  return out;
}

// ---- setup ----

const canvas = document.getElementById("canvas") as HTMLCanvasElement;
const ctx = canvas.getContext("2d")!;
const course = courseForSeed(12345, true);
const start = course.distanceFrom; // where Distance counts from
let walkX = 0;
let time = 0;
let paused = false;
let variantIndex = Math.max(0, VARIANTS.findIndex((v) => v.key === new URLSearchParams(location.search).get("variant")));

function resize() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = canvas.clientWidth * dpr;
  canvas.height = canvas.clientHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener("resize", resize);
resize();

const grain = (() => {
  const c = document.createElement("canvas");
  c.width = c.height = 160;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = Math.random() < 0.5 ? "#ffffff" : "#000000";
    g.globalAlpha = Math.random() * 0.06;
    g.fillRect(Math.random() * 160, Math.random() * 160, 1 + Math.random() * 2, 1);
  }
  return ctx.createPattern(c, "repeat")!;
})();

/** Smooth deterministic noise along x. */
function noise(x: number, seed: number): number {
  return Math.sin(x * 0.11 + seed) * 0.5 + Math.sin(x * 0.27 + seed * 2.3) * 0.3 + Math.sin(x * 0.71 + seed * 5.1) * 0.2;
}

// ---- faked Birds ----

function pathY(x: number, ground: PlacedSpan[]): number {
  const solid = ground.filter((g) => g.height >= 0);
  const on = solid.filter((g) => x >= g.from && x <= g.to);
  if (on.length) return Math.max(...on.map((g) => g.height));
  const before = solid.filter((g) => g.to <= x).sort((a, b) => b.to - a.to)[0];
  const after = solid.filter((g) => g.from >= x).sort((a, b) => a.from - b.from)[0];
  if (!before || !after) return 0;
  const t = (x - before.to) / (after.from - before.to);
  return before.height + (after.height - before.height) * t + 4 * (0.8 + 0.3 * (after.from - before.to)) * t * (1 - t);
}

const birdY = { pink: 0, blue: 0 };
const flap = { pink: 0, blue: 0 };

// ---- drawing ----

function frame(now: number) {
  const dt = Math.min(0.05, (now - (last ?? now)) / 1000);
  last = now;
  if (!paused) {
    time += dt;
    walkX += WALK * dt;
  }
  const v = VARIANTS[variantIndex]!;
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const camX = start + walkX;
  const distance = Math.max(0, walkX); // negative walkX is still in the Opening
  const pal = paletteAt(distance);
  (document.getElementById("distance") as HTMLInputElement).value = String(Math.round(walkX));
  document.getElementById("distance-out")!.textContent = `${Math.round(walkX)} m`;

  const left = camX - w / PX_PER_M;
  const right = camX + w / PX_PER_M;
  const layout = layoutAt(course, left, right, time);
  const xs = { pink: camX + 0.8, blue: camX - 0.8 + 0.6 * Math.sin(time * 0.7) };
  for (const b of ["pink", "blue"] as const) {
    const target = pathY(xs[b], layout.ground);
    birdY[b] += (target - birdY[b]) * Math.min(1, dt * 10);
    flap[b] += dt * 14;
  }
  const camY = (birdY.pink + birdY.blue) / 2;

  // Front plane: world (x, y) to screen. Depth z (meters back) shrinks toward the eye point.
  const eye = { x: w / 2, y: h * v.eye };
  const fx = (x: number) => w / 2 + (x - camX) * PX_PER_M;
  const fy = (y: number) => h * 0.62 - (y - camY) * PX_PER_M;
  const at = (x: number, y: number, z: number): [number, number] => {
    const s = v.focal / (v.focal + z);
    return [eye.x + (fx(x) - eye.x) * s, eye.y + (fy(y) - eye.y) * s];
  };

  // Sky.
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, pal.skyTop);
  sky.addColorStop(1, pal.skyBottom);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);
  if (pal.night > 0) {
    ctx.fillStyle = `rgba(255,255,240,${0.8 * pal.night})`;
    for (let i = 0; i < 90; i++) {
      const sx = (((i * 9301 + 49297) % 233280) / 233280) * w;
      const sy = (((i * 4093 + 1234) % 9973) / 9973) * h * 0.5;
      ctx.fillRect(sx, sy, 1.5, 1.5);
    }
    const moon = at(camX + 30, 22, 200);
    ctx.beginPath();
    ctx.arc(moon[0], moon[1], 26, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(255,250,225,${pal.night})`;
    ctx.fill();
  }
  // Clouds, far back.
  ctx.fillStyle = mix(pal.skyBottom, "#ffffff", 0.5);
  ctx.globalAlpha = 0.7 * (1 - pal.night * 0.7);
  for (let i = -2; i < 10; i++) {
    const cx = Math.floor(camX / 40) * 40 + i * 40 + 13 * Math.sin(i * 3.1) + time * 0.4;
    const [px, py] = at(cx, 9 + 3 * Math.sin(i * 1.7), 60);
    const r = 22 + 8 * Math.sin(i);
    ctx.beginPath();
    ctx.ellipse(px, py, r * 1.8, r * 0.7, 0, 0, Math.PI * 2);
    ctx.ellipse(px + r, py - r * 0.4, r, r * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Scenery layers, back to front.
  v.layers.forEach((layer, li) => {
    const t = v.layers.length === 1 ? 0.5 : li / (v.layers.length - 1);
    let color = t < 0.5 ? mix(pal.far, pal.mid, t * 2) : mix(pal.mid, pal.near, (t - 0.5) * 2);
    color = mix(color, pal.skyBottom, v.fog * (1 - t));
    const s = v.focal / (v.focal + layer.z);
    const span = (w / PX_PER_M / s) * 0.75;
    ctx.beginPath();
    const [x0] = at(camX - span, 0, layer.z);
    ctx.moveTo(x0, h);
    for (let x = camX - span; x <= camX + span; x += 0.4 / s) {
      let y = layer.base + layer.amp * (0.5 + 0.5 * noise(x, li * 7.7));
      if (layer.kind === "mountain") y = layer.base + layer.amp * Math.abs(noise(x * 0.6, li * 3.3));
      if (layer.kind === "bush") y += 0.25 * Math.abs(Math.sin(x * 2.1));
      if (v.paper) y += 0.04 * Math.sin(x * 9.7 + li); // deckle edge
      const [px, py] = at(x, y, layer.z);
      ctx.lineTo(px, py);
    }
    const [x1] = at(camX + span, 0, layer.z);
    ctx.lineTo(x1, h);
    ctx.closePath();
    if (v.shadows) {
      ctx.shadowColor = "#0000002a";
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = -3;
    }
    ctx.fillStyle = color;
    ctx.fill();
    ctx.shadowColor = "transparent";
    if (v.paper) {
      ctx.fillStyle = grain;
      ctx.fill();
    }
  });

  // The chasm under the Course: Scenery shows through gaps, then fades to dark below.
  const groundLine = fy(0);
  const chasm = ctx.createLinearGradient(0, at(0, 0, v.depth)[1], 0, fy(-10));
  chasm.addColorStop(0, pal.chasm + "00");
  chasm.addColorStop(0.35, pal.chasm + "88");
  chasm.addColorStop(1, pal.chasm + "ff");
  ctx.fillStyle = chasm;
  ctx.fillRect(0, Math.min(groundLine, at(0, 0, v.depth)[1]), w, h);

  drawCourse(ctx, v, pal, layout, at, w, h);
  drawGusts(ctx, layout, fx, fy, time);

  // Bird shadows on the top strip.
  if (v.shadows) {
    for (const b of ["pink", "blue"] as const) {
      const g = pathY(xs[b], layout.ground);
      const lift = Math.max(0, birdY[b] - g);
      const [px, py] = at(xs[b], g, 0.08);
      ctx.fillStyle = `rgba(0,0,0,${0.22 / (1 + lift)})`;
      ctx.beginPath();
      ctx.ellipse(px, py, 20 / (1 + lift * 0.4), 4 / (1 + lift * 0.4), 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Night glow around the Birds keeps them readable.
  if (pal.night > 0.1) {
    for (const b of ["pink", "blue"] as const) {
      const [px, py] = [fx(xs[b]), fy(birdY[b] + BODY_Y)];
      const glow = ctx.createRadialGradient(px, py, 0, px, py, 110);
      glow.addColorStop(0, `rgba(255,240,200,${0.35 * pal.night})`);
      glow.addColorStop(1, "rgba(255,240,200,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(px - 110, py - 110, 220, 220);
    }
  }

  drawRope(fx, fy, xs.pink, birdY.pink, xs.blue, birdY.blue);
  for (const b of ["pink", "blue"] as const) {
    ctx.save();
    ctx.translate(fx(xs[b]), fy(birdY[b] + BODY_Y));
    ctx.scale(PX_PER_M, PX_PER_M);
    drawBird(b === "pink" ? "#f4a6a6" : "#8ec5f2", flap[b]);
    ctx.restore();
  }

  // Foreground grass: in front of the Course, always below the surface it grows on.
  // A near bank of grass across the bottom of the screen, well below the surface (3.5 m down),
  // so it never hides a Bird, a ledge or the mouth of a gap.
  if (v.foreground) {
    const Z = -2.5;
    const s = v.focal / (v.focal + Z);
    const span = (w / PX_PER_M / s) * 0.75;
    ctx.beginPath();
    ctx.moveTo(at(camX - span, 0, Z)[0], h);
    for (let x = camX - span; x <= camX + span; x += 0.12) {
      const blade = 0.35 * Math.abs(Math.sin(x * 7.3)) + 0.2 * Math.abs(Math.sin(x * 3.1 + 1));
      ctx.lineTo(...at(x + 0.05 * Math.sin(time * 1.5 + x), -3.5 + blade, Z));
    }
    ctx.lineTo(at(camX + span, 0, Z)[0], h);
    ctx.closePath();
    ctx.fillStyle = mix(pal.near, "#000000", 0.35);
    ctx.fill();
    ctx.fillStyle = grain;
    ctx.fill();
  }

  if (v.vignette) {
    const vg = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.4, w / 2, h / 2, Math.max(w, h) * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(20,10,30,0.35)");
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
  }

  // Surface the state.
  ctx.fillStyle = pal.night > 0.5 ? "#fff" : "#3d3a4b";
  ctx.font = "13px system-ui";
  ctx.textAlign = "left";
  const phase = distance < 120 ? "dawn → day" : distance < 450 ? "day → dusk" : distance < 800 ? "dusk → night" : "night";
  ctx.fillText(`Variant ${v.key}: ${v.name} · focal ${v.focal} m · top strip ${v.depth} m · ${v.layers.length} Scenery layers`, 16, 48);
  ctx.fillText(`Distance ${distance.toFixed(0)} m · ${phase}`, 16, 66);

  requestAnimationFrame(frame);
}
let last: number | undefined;

type At = (x: number, y: number, z: number) => [number, number];

function poly(points: [number, number][]) {
  ctx.beginPath();
  ctx.moveTo(...points[0]!);
  for (const p of points.slice(1)) ctx.lineTo(...p);
  ctx.closePath();
}

/** Every span is a box from its surface down out of sight (ground) or up out of sight (ceiling), `depth` deep. */
function drawCourse(ctx: CanvasRenderingContext2D, v: Variant, pal: Palette, layout: Layout, at: At, w: number, h: number) {
  const D = v.depth;
  const BOTTOM = -30;
  const TOPMOST = 30;
  const tint = (g: Span) => (g.crumble ? "#e2c99a" : g.move ? "#c9d8ee" : null);
  const shade = (c: string, k: number) => mix(c, "#000000", k * (1.15 - pal.light));
  const sideColor = (g: Span) => (tint(g) ? mix(tint(g)!, "#000000", 0.25) : pal.side);
  const eyeX = w / 2;

  // Sides first (only the ones facing the eye), then tops, then fronts.
  for (const g of layout.ground) {
    const [lx] = at(g.from, 0, 0);
    const [rx] = at(g.to, 0, 0);
    ctx.fillStyle = shade(sideColor(g), 0.3);
    if (lx > eyeX) { poly([at(g.from, g.height, 0), at(g.from, g.height, D), at(g.from, BOTTOM, D), at(g.from, BOTTOM, 0)]); ctx.fill(); }
    if (rx < eyeX) { poly([at(g.to, g.height, 0), at(g.to, g.height, D), at(g.to, BOTTOM, D), at(g.to, BOTTOM, 0)]); ctx.fill(); }
  }
  for (const c of layout.ceilings) {
    ctx.fillStyle = shade(pal.ceiling, 0.4);
    const [lx] = at(c.from, 0, 0);
    const [rx] = at(c.to, 0, 0);
    if (lx > eyeX) { poly([at(c.from, c.height, 0), at(c.from, c.height, D), at(c.from, TOPMOST, D), at(c.from, TOPMOST, 0)]); ctx.fill(); }
    if (rx < eyeX) { poly([at(c.to, c.height, 0), at(c.to, c.height, D), at(c.to, TOPMOST, D), at(c.to, TOPMOST, 0)]); ctx.fill(); }
  }
  for (const g of layout.ground) {
    const top = tint(g) ? mix(tint(g)!, "#ffffff", 0.25) : pal.top;
    poly([at(g.from, g.height, 0), at(g.to, g.height, 0), at(g.to, g.height, D), at(g.from, g.height, D)]);
    if (v.shadows) {
      const [, y0] = at(0, g.height, 0);
      const [, y1] = at(0, g.height, D);
      const grad = ctx.createLinearGradient(0, y0, 0, y1);
      grad.addColorStop(0, top);
      grad.addColorStop(1, shade(top, 0.25));
      ctx.fillStyle = grad;
    } else ctx.fillStyle = top;
    ctx.fill();
    if (v.paper) { ctx.fillStyle = grain; ctx.fill(); }
  }
  for (const g of layout.ground) {
    const front = tint(g) ?? pal.front;
    const [x0, y0] = at(g.from, g.height, 0);
    const [x1] = at(g.to, g.height, 0);
    if (v.shadows) {
      ctx.shadowColor = "#00000033";
      ctx.shadowBlur = 14;
      ctx.shadowOffsetY = 4;
    }
    if (v.key === "A") {
      // Layer cake: a grass band, then soil stripes.
      ctx.fillStyle = front;
      ctx.fillRect(x0, y0, x1 - x0, h - y0);
      ctx.shadowColor = "transparent";
      ctx.fillStyle = tint(g) ? mix(front, "#000000", 0.15) : mix(pal.top, "#000000", 0.12);
      ctx.fillRect(x0, y0, x1 - x0, 7);
      ctx.fillStyle = mix(front, "#000000", 0.07);
      for (let k = 1; k < 6; k++) ctx.fillRect(x0, y0 + 7 + k * 26, x1 - x0, 9);
    } else {
      const grad = ctx.createLinearGradient(0, y0, 0, y0 + 260);
      grad.addColorStop(0, front);
      grad.addColorStop(1, shade(front, v.key === "C" ? 0.9 : 0.5));
      ctx.fillStyle = grad;
      ctx.fillRect(x0, y0, x1 - x0, h - y0);
      ctx.shadowColor = "transparent";
      if (v.paper) { ctx.fillStyle = grain; ctx.fillRect(x0, y0, x1 - x0, h - y0); }
      // Lip: the front edge of the top strip, exactly the collision line.
      ctx.fillStyle = mix(pal.top, "#ffffff", 0.35);
      ctx.fillRect(x0, y0 - 1, x1 - x0, 3);
    }
  }
  for (const c of layout.ceilings) {
    const [x0, y0] = at(c.from, c.height, 0);
    const [x1] = at(c.to, c.height, 0);
    ctx.fillStyle = pal.ceiling;
    ctx.fillRect(x0, 0, x1 - x0, y0);
    ctx.fillStyle = shade(pal.ceiling, 0.6);
    ctx.fillRect(x0, y0 - 4, x1 - x0, 4);
    if (v.paper) { ctx.fillStyle = grain; ctx.fillRect(x0, 0, x1 - x0, y0); }
  }
}

function drawGusts(ctx: CanvasRenderingContext2D, layout: Layout, fx: (x: number) => number, fy: (y: number) => number, time: number) {
  ctx.strokeStyle = "#ffffffcc";
  ctx.lineCap = "round";
  for (const g of layout.gusts) {
    if (!isBlowing(g, time)) continue;
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const span = g.to - g.from;
      const x = g.from + ((i * 1.7 + time * g.push) % span + span) % span;
      const y = 0.4 + (i % 4) * 0.5;
      ctx.beginPath();
      ctx.moveTo(fx(x), fy(y));
      ctx.lineTo(fx(x + Math.sign(g.push) * 0.6), fy(y));
      ctx.stroke();
    }
  }
}

function drawRope(fx: (x: number) => number, fy: (y: number) => number, ax: number, ayFeet: number, bx: number, byFeet: number) {
  const ay = ayFeet + BODY_Y;
  const by = byFeet + BODY_Y;
  const dist = Math.hypot(bx - ax, by - ay);
  const sag = dist < ROPE_LENGTH ? Math.sqrt(ROPE_LENGTH ** 2 - dist ** 2) / 2 : 0;
  const controlY = Math.max((ay + by) / 2 - sag * 2, 2 * (Math.min(ayFeet, byFeet) + 0.04) - (ay + by) / 2);
  ctx.strokeStyle = "#8a5a32";
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(fx(ax), fy(ay));
  ctx.quadraticCurveTo(fx((ax + bx) / 2), fy(controlY), fx(bx), fy(by));
  ctx.stroke();
}

function drawBird(color: string, phase: number) {
  ctx.fillStyle = color;
  ctx.strokeStyle = "#3d3a4b";
  ctx.lineWidth = 0.04;
  ctx.beginPath();
  ctx.moveTo(-0.1, 0.25);
  ctx.lineTo(-0.12, BODY_Y);
  ctx.moveTo(0.1, 0.25);
  ctx.lineTo(0.12, BODY_Y);
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(0, 0, 0.4, 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#3d3a4b";
  ctx.beginPath();
  ctx.arc(0.2, -0.08, 0.05, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f4d06f";
  ctx.beginPath();
  ctx.moveTo(0.38, -0.05);
  ctx.lineTo(0.58, 0.02);
  ctx.lineTo(0.38, 0.08);
  ctx.fill();
  const lift = Math.sin(phase) * 0.5;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0.05, -0.05);
  ctx.lineTo(-0.55, -0.05 - lift * 0.5);
  ctx.lineTo(0, 0.15);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
}

// ---- prototype switcher ----

function setVariant(i: number) {
  variantIndex = (i + VARIANTS.length) % VARIANTS.length;
  const v = VARIANTS[variantIndex]!;
  const url = new URL(location.href);
  url.searchParams.set("variant", v.key);
  history.replaceState(null, "", url);
  document.getElementById("proto-label")!.textContent = `${v.key} (${v.name})`;
}
document.getElementById("prev")!.onclick = () => setVariant(variantIndex - 1);
document.getElementById("next")!.onclick = () => setVariant(variantIndex + 1);
const pauseButton = document.getElementById("pause") as HTMLButtonElement;
pauseButton.onclick = () => {
  paused = !paused;
  pauseButton.textContent = paused ? "Play" : "Pause";
};
(document.getElementById("distance") as HTMLInputElement).oninput = (e) => {
  walkX = Number((e.target as HTMLInputElement).value);
};
window.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.key === "ArrowLeft") setVariant(variantIndex - 1);
  if (e.key === "ArrowRight") setVariant(variantIndex + 1);
  if (e.key === " ") pauseButton.click();
});
walkX = -start; // the start line, at the beginning of the Opening
setVariant(variantIndex);
requestAnimationFrame(frame);
