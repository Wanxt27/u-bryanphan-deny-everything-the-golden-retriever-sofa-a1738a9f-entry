// Deny Everything: a golden retriever, an exploded sofa cushion, and total innocence.
// Draws one editorial cartoon programmatically (Node stdlib only) to /output/entry.png.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

// ---------- deterministic PRNG ----------
let seed = 20261215 >>> 0;
function rnd(): number {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rr = (a: number, b: number) => a + rnd() * (b - a);

// ---------- supersampled raster ----------
const S = 1024; // final size
const SS = 2; // supersample factor
const W = S * SS;
const buf = new Uint8Array(W * W * 4);

type Col = [number, number, number];
const C = (hex: string): Col => [
  parseInt(hex.slice(1, 3), 16),
  parseInt(hex.slice(3, 5), 16),
  parseInt(hex.slice(5, 7), 16),
];

function blend(x: number, y: number, col: Col, a: number): void {
  if (x < 0 || y < 0 || x >= W || y >= W) return;
  const i = (y * W + x) * 4;
  buf[i] = Math.round(buf[i] * (1 - a) + col[0] * a);
  buf[i + 1] = Math.round(buf[i + 1] * (1 - a) + col[1] * a);
  buf[i + 2] = Math.round(buf[i + 2] * (1 - a) + col[2] * a);
  buf[i + 3] = 255;
}

type Pt = [number, number];

function poly(pts: Pt[], col: Col, a = 1): void {
  const p = pts.map(([x, y]) => [x * SS, y * SS] as Pt);
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of p) { minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const y0 = Math.max(0, Math.floor(minY)), y1 = Math.min(W - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y++) {
    const xs: number[] = [];
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [xi, yi] = p[i], [xj, yj] = p[j];
      if ((yi > y) !== (yj > y)) xs.push(xi + ((y - yi) / (yj - yi)) * (xj - xi));
    }
    xs.sort((m, n) => m - n);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const x0 = Math.max(0, Math.round(xs[k])), x1 = Math.min(W - 1, Math.round(xs[k + 1]));
      for (let x = x0; x <= x1; x++) blend(x, y, col, a);
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, col: Col, a = 1, rot = 0): void {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const ext = Math.sqrt(rx * rx + ry * ry);
  const x0 = Math.max(0, Math.floor((cx - ext) * SS)), x1 = Math.min(W - 1, Math.ceil((cx + ext) * SS));
  const y0 = Math.max(0, Math.floor((cy - ext) * SS)), y1 = Math.min(W - 1, Math.ceil((cy + ext) * SS));
  for (let y = y0; y <= y1; y++) {
    const dy = y / SS - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x / SS - cx;
      const u = (dx * cos + dy * sin) / rx;
      const v = (-dx * sin + dy * cos) / ry;
      if (u * u + v * v <= 1) blend(x, y, col, a);
    }
  }
}
const circ = (cx: number, cy: number, r: number, col: Col, a = 1) => ellipse(cx, cy, r, r, col, a);

function rrect(x: number, y: number, w: number, h: number, r: number, col: Col, a = 1): void {
  poly([[x + r, y], [x + w - r, y], [x + w, y + r], [x + w, y + h - r], [x + w - r, y + h], [x + r, y + h], [x, y + h - r], [x, y + r]], col, a);
  circ(x + r, y + r, r, col, a); circ(x + w - r, y + r, r, col, a);
  circ(x + r, y + h - r, r, col, a); circ(x + w - r, y + h - r, r, col, a);
  poly([[x, y + r], [x + w, y + r], [x + w, y + h - r], [x, y + h - r]], col, a);
  poly([[x + r, y], [x + w - r, y], [x + w - r, y + h], [x + r, y + h]], col, a);
}

function line(x1: number, y1: number, x2: number, y2: number, wdt: number, col: Col, a = 1): void {
  const r = wdt / 2;
  const x0 = Math.max(0, Math.floor((Math.min(x1, x2) - r) * SS)), x1b = Math.min(W - 1, Math.ceil((Math.max(x1, x2) + r) * SS));
  const y0 = Math.max(0, Math.floor((Math.min(y1, y2) - r) * SS)), y1b = Math.min(W - 1, Math.ceil((Math.max(y1, y2) + r) * SS));
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
  for (let y = y0; y <= y1b; y++) {
    for (let x = x0; x <= x1b; x++) {
      const px = x / SS, py = y / SS;
      let t = ((px - x1) * dx + (py - y1) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const ex = px - (x1 + t * dx), ey = py - (y1 + t * dy);
      if (ex * ex + ey * ey <= r * r) blend(x, y, col, a);
    }
  }
}

function stroke(pts: Pt[], wdt: number, col: Col, a = 1, close = false): void {
  const n = close ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length];
    line(x1, y1, x2, y2, wdt, col, a);
  }
}

function bez(p0: Pt, p1: Pt, p2: Pt, p3: Pt, steps = 40): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, u = 1 - t;
    out.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return out;
}

function ellipseOutline(cx: number, cy: number, rx: number, ry: number, wdt: number, col: Col, a = 1, rot = 0, a0 = 0, a1 = Math.PI * 2): void {
  const pts: Pt[] = [];
  const steps = 90;
  for (let i = 0; i <= steps; i++) {
    const t = a0 + ((a1 - a0) * i) / steps;
    const ex = Math.cos(t) * rx, ey = Math.sin(t) * ry;
    pts.push([cx + ex * Math.cos(rot) - ey * Math.sin(rot), cy + ex * Math.sin(rot) + ey * Math.cos(rot)]);
  }
  stroke(pts, wdt, col, a, a1 - a0 >= Math.PI * 2 - 0.01);
}

// ---------- palette ----------
const INK = C("#3a2a20");
const WALL = C("#f6e3c2"), WALL_D = C("#ecd3ab");
const FLOOR = C("#b97f52"), FLOOR_D = C("#9c663d");
const TEAL = C("#2f7f76"), TEAL_D = C("#22655e"), TEAL_XD = C("#174f4a"), TEAL_L = C("#45a195");
const GOLD = C("#e8a94e"), GOLD_D = C("#c9822e"), GOLD_XD = C("#a8661f"), CREAM = C("#fbe8c4");
const FLUFF = C("#ffffff"), FLUFF_S = C("#dfe7ee"), FLUFF_O = C("#b9c6d4");

// a puff of cushion stuffing: clustered lobes, soft shadow, light outline
function puff(cx: number, cy: number, r: number, outline = true): void {
  const lobes: Pt[] = [];
  const n = 7;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2 + rr(-0.2, 0.2);
    lobes.push([cx + Math.cos(t) * r * 0.55, cy + Math.sin(t) * r * 0.42]);
  }
  ellipse(cx, cy + r * 0.28, r * 0.95, r * 0.55, FLUFF_S, 0.85);
  for (const [x, y] of lobes) circ(x, y, r * rr(0.42, 0.58), FLUFF);
  circ(cx, cy, r * 0.62, FLUFF);
  if (outline) {
    for (const [x, y] of lobes) ellipseOutline(x, y, r * 0.5, r * 0.5, 1.8, FLUFF_O, 0.22, 0, Math.PI * 1.05, Math.PI * 1.95);
  }
  // a few fibre strokes
  for (let i = 0; i < 2; i++) {
    const x = cx + rr(-r * 0.5, r * 0.5), y = cy + rr(-r * 0.3, r * 0.3);
    stroke(bez([x, y], [x + r * 0.2, y - r * 0.18], [x + r * 0.4, y + r * 0.1], [x + r * 0.55, y - r * 0.05], 12), 2, FLUFF_O, 0.6);
  }
}

// ---------- room ----------
poly([[0, 0], [S, 0], [S, 652], [0, 652]], WALL);
for (let x = 64; x < S; x += 128) line(x, 0, x, 652, 3, WALL_D, 0.7); // wallpaper stripes
poly([[0, 600], [S, 600], [S, 652], [0, 652]], WALL_D); // wainscot
line(0, 600, S, 600, 5, C("#d9ba8a"));
poly([[0, 652], [S, 652], [S, S], [0, S]], FLOOR);
for (let i = 0; i < 6; i++) line(0, 700 + i * 58, S, 700 + i * 58, 4, FLOOR_D, 0.8);
for (let i = -4; i < 9; i++) line(512 + i * 90, 652, 512 + i * 190, S, 4, FLOOR_D, 0.55);
// rug
ellipse(512, 905, 430, 105, C("#c8553f"));
ellipse(512, 905, 392, 88, C("#e07a52"));
ellipse(512, 905, 330, 66, C("#c8553f"), 0.65);
ellipseOutline(512, 905, 430, 105, 6, C("#9c3d2c"));

// crooked picture frame (collateral damage), tilted, hanging by one corner
{
  const cx = 205, cy = 185, rot = -0.14;
  const rotPt = (x: number, y: number): Pt => [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)];
  line(cx - 95, cy - 128, cx + 30, cy - 118, 3, INK, 0.7); // slipped wire
  poly([rotPt(-118, -88), rotPt(118, -88), rotPt(118, 88), rotPt(-118, 88)], C("#8a5a33"));
  poly([rotPt(-100, -70), rotPt(100, -70), rotPt(100, 70), rotPt(-100, 70)], C("#bfe0ea"));
  const sun = rotPt(52, -34); circ(sun[0], sun[1], 24, C("#f7c948"));
  poly([rotPt(-100, 70), rotPt(-30, -6), rotPt(28, 70)], C("#7fb069"));
  poly([rotPt(-6, 70), rotPt(58, 2), rotPt(100, 70)], C("#5d9153"));
  stroke([rotPt(-118, -88), rotPt(118, -88), rotPt(118, 88), rotPt(-118, 88)], 6, INK, 0.85, true);
}

// floor lamp, shade knocked askew
{
  line(908, 640, 908, 352, 10, C("#6b4a2f"));
  ellipse(908, 648, 52, 14, C("#6b4a2f"));
  // shade knocked sideways: a trapezoid tipped toward the sofa
  const shade: Pt[] = [[862, 268], [946, 246], [978, 344], [884, 362]];
  poly(shade, C("#f2b950"));
  poly([[884, 362], [978, 344], [966, 362], [896, 378]], C("#d99a35"));
  stroke(shade, 5, INK, 0.8, true);
  line(884, 362, 978, 344, 5, INK, 0.8);
  circ(930, 356, 14, C("#fff3c4"));
}

// ---------- sofa ----------
ellipse(512, 838, 455, 46, C("#000000"), 0.18); // ground shadow
// backrest
rrect(128, 348, 768, 330, 64, TEAL);
rrect(128, 348, 768, 330, 64, TEAL); // (solid base; shading below)
poly([[128, 560], [896, 560], [896, 678], [128, 678]], TEAL_D, 0.55);
for (const x of [384, 640]) line(x, 372, x, 640, 6, TEAL_XD, 0.8); // back cushion seams
for (const bx of [256, 512, 768]) for (const by of [440, 545]) circ(bx, by, 9, TEAL_XD, 0.9); // buttons
rrect(128, 348, 768, 330, 64, C("#ffffff"), 0); // no-op keep shape order clear
ellipseOutline(512, 348 + 40, 384, 40, 5, TEAL_L, 0.7, 0, Math.PI, Math.PI * 2);
// arms
for (const ax of [62, 786]) {
  rrect(ax, 470, 176, 300, 58, TEAL);
  ellipse(ax + 88, 512, 76, 34, TEAL_L, 0.5);
  poly([[ax, 700], [ax + 176, 700], [ax + 176, 770], [ax, 770]], TEAL_D, 0.6);
  stroke([[ax + 6, 528], [ax + 6, 760]], 5, TEAL_XD, 0.7);
}
// seat base front
poly([[150, 648], [874, 648], [874, 798], [150, 798]], TEAL_D);
line(150, 648, 874, 648, 6, TEAL_XD);
for (const lx of [196, 800]) poly([[lx, 798], [lx + 34, 798], [lx + 28, 842], [lx + 6, 842]], C("#6b4a2f"));
// intact side seat cushions
for (const cx0 of [168, 662]) {
  rrect(cx0, 600, 194, 74, 30, TEAL_L);
  rrect(cx0, 600, 194, 74, 30, TEAL, 0.35);
  line(cx0 + 14, 662, cx0 + 180, 662, 5, TEAL_XD, 0.8);
}
// the exploded centre cushion: dark torn hole + jagged fabric flaps
{
  const hole: Pt[] = [];
  for (let i = 0; i <= 26; i++) {
    const t = (i / 26) * Math.PI * 2;
    const jag = i % 2 === 0 ? 1 : 0.8;
    hole.push([512 + Math.cos(t) * 205 * jag, 648 + Math.sin(t) * 62 * jag]);
  }
  poly(hole, C("#123b37"));
  // flaps of torn teal fabric pointing outward
  const flaps: Pt[][] = [
    [[336, 606], [212, 540], [322, 662]],
    [[688, 606], [814, 536], [702, 662]],
    [[386, 700], [300, 786], [458, 716]],
    [[638, 700], [726, 784], [566, 716]],
    [[306, 640], [188, 626], [300, 700]],
    [[718, 640], [838, 622], [724, 700]],
  ];
  for (const f of flaps) { poly(f, TEAL); stroke(f, 5, TEAL_XD, 0.9, true); }
  // burst seam stitching, ripped open
  for (let i = 0; i < 9; i++) {
    const x = 340 + i * 43;
    line(x, 700 + (i % 2) * 10, x + 20, 692 + (i % 2) * 10, 5, C("#f6e3c2"), 0.95);
  }
}

// ---------- the dog (dead centre, sitting IN the evidence) ----------
// tail thumping happily against the right cushion, cream plume tip up
stroke(bez([648, 648], [772, 676], [842, 612], [826, 520], 40), 54, GOLD_D);
stroke(bez([648, 648], [772, 676], [842, 612], [826, 520], 40), 42, GOLD);
stroke(bez([742, 660], [828, 624], [842, 566], [826, 520], 30), 18, CREAM, 0.95);
for (const t of [0.25, 0.45, 0.65]) {
  const x = 700 + t * 150, y = 664 - t * 120;
  stroke(bez([x, y], [x + 16, y - 8], [x + 26, y + 4], [x + 38, y - 4], 10), 4, GOLD_XD, 0.55);
}
// body: proud upright pear
ellipse(512, 572, 178, 196, GOLD);
ellipse(512, 572, 178, 196, GOLD_D, 0.0);
ellipse(600, 600, 105, 165, GOLD_D, 0.45); // side shading
ellipse(512, 592, 118, 168, CREAM); // chest
// fluffy chest edge (zigzag)
{
  const pts: Pt[] = [];
  for (let i = 0; i <= 20; i++) {
    const t = Math.PI * 0.15 + (i / 20) * Math.PI * 0.7;
    const jag = i % 2 === 0 ? 1 : 0.9;
    pts.push([512 + Math.cos(t) * 118 * jag, 592 + Math.sin(t) * 168 * jag]);
  }
  stroke(pts, 5, GOLD_D, 0.55);
}
// hind legs splayed, paws up in the fluff
for (const s of [-1, 1]) {
  ellipse(512 + s * 172, 692, 88, 64, GOLD, 1, s * 0.5);
  ellipseOutline(512 + s * 172, 692, 88, 64, 5, INK, 0.4, s * 0.5, s > 0 ? -0.6 : Math.PI - 0.9, s > 0 ? 1.1 : Math.PI + 0.8);
}
// front legs planted straight down, paws on the burst seam
for (const s of [-1, 1]) {
  const legL = bez([512 + s * 62 - 27, 548], [512 + s * 64 - 31, 620], [512 + s * 64 - 29, 682], [512 + s * 64 - 27, 722], 20);
  const legR = bez([512 + s * 64 + 27, 722], [512 + s * 64 + 29, 660], [512 + s * 64 + 31, 600], [512 + s * 62 + 27, 548], 20);
  poly([...legL, ...legR], GOLD);
  stroke(legL, 5, INK, 0.45);
  stroke(legR, 5, INK, 0.45);
}
// fur strokes on body
for (let i = 0; i < 26; i++) {
  const x = rr(370, 654), y = rr(470, 700);
  if (Math.abs(x - 512) < 105 && y > 500) continue;
  stroke(bez([x, y], [x + 8, y + 16], [x + 2, y + 30], [x + 10, y + 42], 10), 4, GOLD_D, 0.5);
}

// head
for (const s of [-1, 1]) { // long floppy ears
  ellipse(512 + s * 148, 356, 58, 128, GOLD_D, 1, s * 0.22);
  ellipse(512 + s * 150, 372, 38, 102, GOLD_XD, 0.55, s * 0.22);
  ellipseOutline(512 + s * 148, 356, 58, 128, 6, INK, 0.6, s * 0.22);
  for (let i = 0; i < 5; i++) {
    const x = 512 + s * rr(122, 168), y = rr(280, 420);
    stroke(bez([x, y], [x + s * 6, y + 26], [x - s * 4, y + 48], [x + s * 4, y + 66], 10), 4, GOLD_XD, 0.6);
  }
}
ellipse(512, 336, 156, 138, GOLD);
ellipse(580, 360, 92, 112, GOLD_D, 0.35); // cheek shading
ellipseOutline(512, 336, 156, 138, 6, INK, 0.65, 0, Math.PI * 0.05, Math.PI * 0.95);
// forehead tuft lines
for (let i = -2; i <= 2; i++) stroke(bez([512 + i * 26, 216], [512 + i * 30, 240], [512 + i * 24, 258], [512 + i * 28, 274], 10), 4, GOLD_D, 0.6);

// muzzle
ellipse(512, 414, 98, 68, CREAM);
ellipseOutline(512, 414, 98, 68, 5, INK, 0.5, 0, Math.PI * 0.08, Math.PI * 0.92);
// nose
poly([[472, 372], [552, 372], [540, 404], [512, 416], [484, 404]], C("#33302e"));
ellipse(512, 384, 40, 20, C("#454140"));
ellipse(496, 378, 13, 7, C("#ffffff"), 0.75, -0.4);
line(512, 414, 512, 434, 6, INK, 0.8);
// smug asymmetric mouth: tiny calm smile, one corner lifted
stroke(bez([512, 434], [486, 452], [458, 450], [444, 436], 20), 6, INK, 0.9);
stroke(bez([512, 434], [540, 454], [570, 448], [584, 428], 20), 6, INK, 0.9);
circ(586, 426, 5, INK, 0.9);
// incriminating tuft caught in the mouth corner
puff(596, 440, 26);
stroke(bez([584, 432], [606, 452], [620, 446], [632, 462], 12), 4, FLUFF_O, 0.9);

// eyes: half-lidded, side-eye away from the crime scene (to viewer's left)
for (const s of [-1, 1]) {
  const ex = 512 + s * 66, ey = 330;
  ellipse(ex, ey, 30, 26, C("#ffffff"));
  circ(ex - 14, ey + 3, 14, C("#4a2f1d")); // iris shifted left, away from the evidence
  circ(ex - 14, ey + 3, 7, C("#191410"));
  circ(ex - 18, ey - 2, 4, C("#ffffff"));
  // heavy upper lid = unbothered
  poly([[ex - 32, ey - 26], [ex + 32, ey - 26], [ex + 30, ey - 4], [ex - 30, ey - 10]], GOLD);
  stroke(bez([ex - 31, ey - 9], [ex - 10, ey - 2], [ex + 14, ey - 2], [ex + 31, ey - 5], 20), 7, INK, 0.95);
  stroke(bez([ex - 26, ey + 20], [ex, ey + 27], [ex + 26, ey + 20], [ex + 28, ey + 14], 16), 4, INK, 0.5);
  // raised innocent brows, high, flat and unbothered
  stroke(bez([ex - 38, ey - 64], [ex - 14, ey - 78], [ex + 18, ey - 78], [ex + 40, ey - 66], 24), 8, GOLD_XD, 0.95);
}
// cheek blush of pure innocence
ellipse(408, 398, 26, 15, C("#f2a65a"), 0.55);
ellipse(616, 398, 26, 15, C("#f2a65a"), 0.55);

// red collar with a round tag: a good boy, allegedly
stroke(bez([404, 452], [452, 496], [572, 496], [620, 452], 36), 26, C("#c0392b"));
stroke(bez([404, 452], [452, 496], [572, 496], [620, 452], 36), 26, INK, 0.18);
circ(512, 502, 19, C("#f7c948"));
ellipseOutline(512, 502, 19, 19, 4, C("#b8860b"), 0.9);
circ(512, 502, 6, C("#b8860b"), 0.8);

// fluff wig perched on top of the head, slightly askew
puff(560, 196, 54);
puff(492, 208, 40);
puff(622, 224, 34);

// ---------- fluff: the drift, the evidence, everywhere ----------
// mound the dog sits in (drawn over legs' bases, under front paws visually via placement)
puff(356, 700, 74); puff(668, 700, 74);
puff(430, 742, 66); puff(594, 742, 66);
puff(512, 762, 72);
puff(300, 752, 52); puff(724, 752, 52);
// torn cushion cover draped over the sofa front, burst seam and all
{
  const cover: Pt[] = [[252, 716], [330, 700], [356, 792], [322, 838], [286, 800], [258, 842], [238, 786]];
  poly(cover, TEAL);
  poly([[252, 716], [330, 700], [340, 748], [258, 760]], TEAL_L, 0.7);
  stroke(cover, 5, TEAL_XD, 0.95, true);
  for (let i = 0; i < 5; i++) line(262 + i * 4, 736 + i * 20, 282 + i * 4, 730 + i * 20, 5, C("#f6e3c2"), 0.95);
  puff(300, 716, 30, false);
}
// hind paws poking out of the drift, toes up
for (const s of [-1, 1]) {
  ellipse(512 + s * 226, 750, 48, 31, CREAM, 1, s * 0.3);
  for (let i = -1; i <= 1; i++) line(512 + s * 226 + i * 21, 731, 512 + s * 226 + i * 24, 754, 5, GOLD_XD, 0.85);
  ellipseOutline(512 + s * 226, 750, 48, 31, 5, INK, 0.55, s * 0.3);
}
// re-plant front paws on top of the mound, right on the burst seam
for (const s of [-1, 1]) {
  ellipse(512 + s * 64, 722, 43, 28, CREAM);
  for (let i = -1; i <= 1; i++) circ(512 + s * 64 + i * 24, 700, 13, CREAM);
  for (let i = -1; i <= 1; i++) line(512 + s * 64 + i * 22, 704, 512 + s * 64 + i * 24, 728, 5, GOLD_XD, 0.85);
  ellipseOutline(512 + s * 64, 722, 43, 28, 5, INK, 0.55, 0, Math.PI * 0.05, Math.PI * 0.95);
}
// ripped seam stitches peeking between the front paws
for (let i = 0; i < 4; i++) line(478 + i * 22, 764 + (i % 2) * 8, 494 + i * 22, 756 + (i % 2) * 8, 5, TEAL_XD, 0.8);
// drifts on the intact cushions and arms
puff(238, 612, 44); puff(792, 606, 48); puff(150, 486, 40); puff(872, 480, 42);
puff(196, 668, 36); puff(836, 664, 36);
// drifts spilling to the floor
puff(210, 838, 66); puff(330, 878, 54); puff(812, 842, 68); puff(692, 884, 52);
puff(512, 872, 58); puff(120, 916, 48); puff(908, 920, 50);
puff(428, 928, 44); puff(612, 934, 42);
// paw prints trailing away through the floor drift (someone walked off, allegedly)
for (const [px, py, rot] of [[300, 952, 0.4], [372, 976, 0.2], [700, 958, -0.3], [640, 982, -0.15]] as [number, number, number][]) {
  ellipse(px, py, 20, 15, FLUFF_S, 0.9, rot);
  for (let i = -1; i <= 1; i++) circ(px + i * 16, py - 20, 7, FLUFF_S, 0.9);
}
// airborne fluff still settling
for (let i = 0; i < 34; i++) {
  const x = rr(60, 964), y = rr(90, 620);
  if (Math.abs(x - 512) < 190 && y > 180 && y < 560) continue; // keep the face clear
  puff(x, y, rr(13, 30), false);
}
puff(330, 300, 34); puff(700, 286, 38); puff(262, 430, 30); puff(762, 430, 32);
// one heroic feather-like tuft drifting past the lamp
stroke(bez([806, 210], [838, 178], [872, 196], [884, 164], 24), 5, FLUFF_O, 0.9);
puff(842, 192, 24, false);
// fluff stuck to the dog: shoulder, ear, chest
puff(392, 512, 30, false); puff(648, 470, 26, false); puff(372, 330, 24, false);

// soft vignette corners
for (const [vx, vy] of [[0, 0], [S, 0], [0, S], [S, S]] as Pt[]) {
  for (let r = 340; r > 0; r -= 34) circ(vx, vy, r, C("#5a3a22"), 0.012);
}

// ---------- downsample + PNG encode ----------
const raw = Buffer.alloc(S * (S * 4 + 1));
for (let y = 0; y < S; y++) {
  const row = y * (S * 4 + 1);
  raw[row] = 0;
  for (let x = 0; x < S; x++) {
    let r = 0, g = 0, b = 0;
    for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) {
      const i = ((y * SS + dy) * W + x * SS + dx) * 4;
      r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
    }
    const o = row + 1 + x * 4, n = SS * SS;
    raw[o] = Math.round(r / n); raw[o + 1] = Math.round(g / n); raw[o + 2] = Math.round(b / n); raw[o + 3] = 255;
  }
}
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  let crc = 0xffffffff;
  for (const byte of body) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  const crcBuf = Buffer.alloc(4); crcBuf.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([len, body, crcBuf]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4);
ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

let outDir = "/output";
try { mkdirSync(outDir, { recursive: true }); } catch { outDir = "output"; mkdirSync(outDir, { recursive: true }); }
writeFileSync(`${outDir}/entry.png`, png);
console.log(`wrote ${outDir}/entry.png ${png.length} bytes ${S}x${S}`);
